-- JETTYFLOW 0007 — Android receiver devices, Stage 0 (PROPOSED, TEST ONLY).
-- A small Android app on a spare phone reads WhatsApp Business notifications of ALLOWED TEST GROUPS
-- and sends them here through the Cloudflare Worker. Messages go through the SAME intake as paste:
-- stored unchanged as evidence, de-duplicated, read by the rule reader, applied by the existing rules
-- (apply_message_extraction), doubtful items to review_tasks.
--
-- Privacy rules enforced HERE (the app enforces them too, before anything leaves the phone):
--   * only items marked as group conversations are accepted; anything else is rejected and NOT stored;
--   * only groups on the device's allow-list are accepted; a rejected item's text and title are never
--     stored or logged, only a counter;
--   * Stage 0: every device is a TEST device (is_test is forced true) and may only allow groups whose
--     name starts with "[UJI]", so a real operational group cannot be connected by mistake;
--   * heartbeats keep only whitelisted counters, never message content.
-- Security: each device signs every request with its own secret (HMAC-SHA256 over device id, time,
-- one-time nonce and body). Requests older than 5 minutes or with a used nonce are refused. An admin can
-- revoke a device at once (its secret is deleted) and then delete all its test data.
-- The device records on behalf of the admin who registered it (acting_user_id); the stored message
-- carries the device id and channel ANDROID so every record can be traced to the device.
-- Applied to the production backend only with the owner's explicit approval (AGENTS.md).
-- Safe to run more than once. Additive only for existing data.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
create table if not exists public.ingest_devices (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  is_test boolean not null default true check (is_test), -- Stage 0: test devices only
  status text not null default 'PENDING' check (status in ('PENDING', 'ACTIVE', 'REVOKED')),
  apply_mode text not null default 'AUTO' check (apply_mode in ('AUTO', 'REVIEW_ONLY')),
  acting_user_id uuid not null references auth.users(id),
  created_by uuid,
  created_at timestamptz not null default now(),
  paired_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid,
  last_seen_at timestamptz,
  last_heartbeat_at timestamptz,
  last_heartbeat jsonb,
  device_model text,
  app_version text,
  test_data_deleted_at timestamptz
);

-- Secrets, pairing codes, nonces and pairing attempts: no role but the owner of the functions reads them.
create table if not exists public.ingest_device_secrets (
  device_id uuid primary key references public.ingest_devices(id) on delete cascade,
  secret bytea not null,
  created_at timestamptz not null default now()
);
create table if not exists public.ingest_pairing_codes (
  code_hash text primary key,
  device_id uuid not null references public.ingest_devices(id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.ingest_nonces (
  device_id uuid not null references public.ingest_devices(id) on delete cascade,
  nonce text not null,
  created_at timestamptz not null default now(),
  primary key (device_id, nonce)
);
create table if not exists public.ingest_pair_attempts (
  id bigserial primary key,
  ok boolean not null,
  created_at timestamptz not null default now()
);

create table if not exists public.ingest_device_groups (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.ingest_devices(id) on delete cascade,
  title text not null,
  title_norm text not null,
  group_key text, -- pinned the first time the phone reports a key for this title
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (device_id, title_norm)
);

create table if not exists public.ingest_device_events (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.ingest_devices(id) on delete cascade,
  kind text not null check (kind in ('PAIRED', 'HEARTBEAT', 'GAP', 'REJECTED', 'REVOKED', 'MODE', 'GROUP', 'DATA_DELETED')),
  detail jsonb not null default '{}'::jsonb,
  actor_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists ingest_device_events_device_idx on public.ingest_device_events (device_id, created_at desc);

alter table public.incoming_messages add column if not exists device_id uuid references public.ingest_devices(id);
create index if not exists incoming_messages_device_idx on public.incoming_messages (device_id, received_at desc);

alter table public.incoming_messages drop constraint if exists incoming_messages_channel_check;
alter table public.incoming_messages add constraint incoming_messages_channel_check
  check (channel in ('PASTE', 'WHATSAPP', 'SHARE', 'EXPORT', 'ANDROID'));

-- Who may read what. Everything is changed through the functions below only.
revoke all on public.ingest_devices, public.ingest_device_secrets, public.ingest_pairing_codes, public.ingest_nonces,
  public.ingest_pair_attempts, public.ingest_device_groups, public.ingest_device_events from anon, authenticated;
revoke all on sequence public.ingest_pair_attempts_id_seq from anon, authenticated;
grant select on public.ingest_devices, public.ingest_device_groups, public.ingest_device_events to authenticated;
grant all on public.ingest_devices, public.ingest_device_secrets, public.ingest_pairing_codes, public.ingest_nonces,
  public.ingest_pair_attempts, public.ingest_device_groups, public.ingest_device_events to service_role;
alter table public.ingest_devices enable row level security;
alter table public.ingest_device_secrets enable row level security;
alter table public.ingest_pairing_codes enable row level security;
alter table public.ingest_nonces enable row level security;
alter table public.ingest_pair_attempts enable row level security;
alter table public.ingest_device_groups enable row level security;
alter table public.ingest_device_events enable row level security;
drop policy if exists "devices admin read" on public.ingest_devices;
create policy "devices admin read" on public.ingest_devices for select to authenticated
  using ((select public.has_role((select auth.uid()), 'admin')));
drop policy if exists "device groups admin read" on public.ingest_device_groups;
create policy "device groups admin read" on public.ingest_device_groups for select to authenticated
  using ((select public.has_role((select auth.uid()), 'admin')));
drop policy if exists "device events admin read" on public.ingest_device_events;
create policy "device events admin read" on public.ingest_device_events for select to authenticated
  using ((select public.has_role((select auth.uid()), 'admin')));

-- The device a message came from can never change either.
create or replace function public.protect_message_original() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.id is distinct from old.id
    or new.raw_text is distinct from old.raw_text
    or new.source_type is distinct from old.source_type
    or new.received_at is distinct from old.received_at
    or new.submitted_by is distinct from old.submitted_by
    or new.channel is distinct from old.channel
    or new.content_hash is distinct from old.content_hash
    or new.whatsapp_message_id is distinct from old.whatsapp_message_id
    or new.sent_at is distinct from old.sent_at
    or new.chat_label is distinct from old.chat_label
    or new.sender_label is distinct from old.sender_label
    or new.is_test is distinct from old.is_test
    or new.device_id is distinct from old.device_id then
    raise exception 'MESSAGE_IMMUTABLE' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.protect_message_original() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. One store for every channel (submit_incoming_message keeps its behaviour)
-- ---------------------------------------------------------------------------
create or replace function public._store_incoming_message(
  p_uid uuid, p_device_id uuid, p_raw_text text, p_channel text, p_source_type text, p_sent_at timestamptz,
  p_chat_label text, p_sender_label text, p_is_test boolean, p_external_id text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_hash text;
  v_id uuid;
  v_status text;
begin
  if nullif(trim(coalesce(p_raw_text, '')), '') is null then raise exception 'MESSAGE_EMPTY'; end if;
  if length(p_raw_text) > 8000 then raise exception 'MESSAGE_TOO_LONG'; end if;
  if coalesce(p_source_type, '') not in ('GROUP', 'OPERATOR', 'MASTER_LOADING', 'SURVEYOR', 'OTHER') then
    raise exception 'SOURCE_TYPE_INVALID';
  end if;
  if p_sent_at is not null and p_sent_at > now() + interval '5 minutes' then raise exception 'SENT_AT_IN_FUTURE'; end if;

  if p_external_id is not null then
    select id, processing_status into v_id, v_status from public.incoming_messages where whatsapp_message_id = p_external_id;
    if found then return jsonb_build_object('id', v_id, 'duplicate', true, 'status', v_status); end if;
  end if;
  -- Same text, same chat, same minute sent: the same message.
  v_hash := encode(sha256(convert_to(
    p_channel || '|' || coalesce(lower(trim(p_chat_label)), '') || '|'
    || coalesce(to_char(p_sent_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI'), '') || '|'
    || regexp_replace(trim(p_raw_text), '\s+', ' ', 'g'), 'UTF8')), 'hex');
  select id, processing_status into v_id, v_status from public.incoming_messages where content_hash = v_hash;
  if found then return jsonb_build_object('id', v_id, 'duplicate', true, 'status', v_status); end if;

  insert into public.incoming_messages (source_type, channel, raw_text, content_hash, whatsapp_message_id,
    submitted_by, sent_at, chat_label, sender_label, is_test, device_id)
  values (p_source_type, p_channel, p_raw_text, v_hash, p_external_id, p_uid, p_sent_at,
    nullif(trim(coalesce(p_chat_label, '')), ''), nullif(trim(coalesce(p_sender_label, '')), ''), coalesce(p_is_test, false),
    p_device_id)
  on conflict do nothing
  returning id into v_id;
  if v_id is null then
    -- Stored by a parallel call a moment ago.
    select id, processing_status into v_id, v_status from public.incoming_messages
    where content_hash = v_hash or (p_external_id is not null and whatsapp_message_id = p_external_id) limit 1;
    return jsonb_build_object('id', v_id, 'duplicate', true, 'status', v_status);
  end if;
  return jsonb_build_object('id', v_id, 'duplicate', false, 'status', 'RECEIVED');
end $$;

create or replace function public.submit_incoming_message(
  p_raw_text text,
  p_channel text default 'PASTE',
  p_source_type text default 'OTHER',
  p_sent_at timestamptz default null,
  p_chat_label text default null,
  p_sender_label text default null,
  p_is_test boolean default false,
  p_external_id text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not public.is_operator(v_uid) then raise exception 'FORBIDDEN'; end if;
  -- ANDROID is accepted only from a signed device (ingest_device_push), never from a browser.
  if coalesce(p_channel, '') not in ('PASTE', 'WHATSAPP', 'SHARE', 'EXPORT') then raise exception 'CHANNEL_INVALID'; end if;
  return public._store_incoming_message(v_uid, null, p_raw_text, p_channel, p_source_type, p_sent_at,
    p_chat_label, p_sender_label, p_is_test, p_external_id);
end $$;

-- Send every item of a message to review with one reason (shadow mode, or a possibly cut message).
create or replace function public._ingest_review_only(p_message_id uuid, p_reader text, p_items jsonb, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_msg public.incoming_messages%rowtype;
  v_item jsonb;
  v_index integer := 0;
  v_results jsonb := '[]'::jsonb;
  v_review_id uuid;
  v_reasons jsonb := jsonb_build_array(public._intake_reason(p_reason));
  v_summary jsonb;
begin
  select * into v_msg from public.incoming_messages where id = p_message_id for update;
  if not found then raise exception 'MESSAGE_NOT_FOUND'; end if;
  if v_msg.processing_result is not null then
    return v_msg.processing_result || jsonb_build_object('already_processed', true);
  end if;
  insert into public.ai_extractions (message_id, model, payload, created_by)
  values (p_message_id, p_reader, jsonb_build_object('items', coalesce(p_items, '[]'::jsonb)), auth.uid());
  for v_item in select value from jsonb_array_elements(case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end) loop
    insert into public.review_tasks (message_id, reasons, item_index, proposed_item)
    values (p_message_id, v_reasons, v_index, case when jsonb_typeof(v_item) = 'object' then v_item end)
    returning id into v_review_id;
    v_results := v_results || jsonb_build_array(jsonb_build_object('index', v_index, 'status', 'REVIEW',
      'event_type', v_item ->> 'event_type', 'review_task_id', v_review_id, 'reasons', v_reasons));
    v_index := v_index + 1;
  end loop;
  if v_index = 0 then
    insert into public.review_tasks (message_id, reasons, item_index)
    values (p_message_id, v_reasons || jsonb_build_array(public._intake_reason('TIDAK_ADA_KEJADIAN_TERBACA')), null)
    returning id into v_review_id;
    v_results := jsonb_build_array(jsonb_build_object('index', null, 'status', 'REVIEW', 'review_task_id', v_review_id,
      'reasons', v_reasons || jsonb_build_array(public._intake_reason('TIDAK_ADA_KEJADIAN_TERBACA'))));
  end if;
  v_summary := jsonb_build_object('message_id', p_message_id, 'reader', p_reader, 'status', 'NEEDS_REVIEW',
    'items', v_results, 'applied', 0, 'duplicates', 0, 'reviews', jsonb_array_length(v_results));
  update public.incoming_messages
  set processing_status = 'NEEDS_REVIEW', processed_at = now(), processing_error = null, reader = p_reader,
      processing_result = v_summary
  where id = p_message_id;
  return v_summary;
end $$;

-- A group message in which the reader found no time at all (chat, "ok", a photo caption): kept as
-- evidence and visible on the intake page, but not sent to review, so group chatter cannot flood the queue.
create or replace function public._ingest_no_event(p_message_id uuid, p_reader text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_msg public.incoming_messages%rowtype;
  v_summary jsonb;
begin
  select * into v_msg from public.incoming_messages where id = p_message_id for update;
  if not found then raise exception 'MESSAGE_NOT_FOUND'; end if;
  if v_msg.processing_result is not null then
    return v_msg.processing_result || jsonb_build_object('already_processed', true);
  end if;
  v_summary := jsonb_build_object('message_id', p_message_id, 'reader', p_reader, 'status', 'PROCESSED',
    'items', '[]'::jsonb, 'applied', 0, 'duplicates', 0, 'reviews', 0, 'no_event', true);
  update public.incoming_messages
  set processing_status = 'PROCESSED', processed_at = now(), processing_error = null, reader = p_reader,
      processing_result = v_summary
  where id = p_message_id;
  return v_summary;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Helpers
-- ---------------------------------------------------------------------------
create or replace function public._ingest_title_norm(p_title text) returns text
language sql immutable set search_path = public as $$
  select nullif(lower(regexp_replace(trim(coalesce(p_title, '')), '\s+', ' ', 'g')), '')
$$;

create or replace function public._ingest_pairing_code() returns text
language plpgsql volatile set search_path = public as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_bytes bytea := extensions.gen_random_bytes(10);
  v_code text := '';
begin
  for i in 0..9 loop
    v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % length(v_alphabet)) + 1, 1);
  end loop;
  return v_code;
end $$;

create or replace function public._ingest_code_hash(p_code text) returns text
language sql immutable set search_path = public as $$
  select encode(sha256(convert_to(upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')), 'UTF8')), 'hex')
$$;

create or replace function public._ingest_require_admin() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or not public.has_role(v_uid, 'admin') then raise exception 'FORBIDDEN'; end if;
  return v_uid;
end $$;

-- Check a signed request. Returns the device; raises UNAUTHORIZED (no detail, no oracle) otherwise.
create or replace function public._ingest_verify(p_device_id uuid, p_ts bigint, p_nonce text, p_body text, p_signature text)
returns public.ingest_devices language plpgsql security definer set search_path = public as $$
declare
  v_dev public.ingest_devices%rowtype;
  v_secret bytea;
  v_expected text;
begin
  if p_device_id is null or p_ts is null or p_body is null or p_signature is null
    or p_nonce is null or p_nonce !~ '^[A-Za-z0-9_-]{16,64}$' or length(p_body) > 131072 then
    raise exception 'UNAUTHORIZED';
  end if;
  select d.* into v_dev from public.ingest_devices d where d.id = p_device_id;
  select s.secret into v_secret from public.ingest_device_secrets s where s.device_id = p_device_id;
  if v_dev.id is null or v_secret is null or v_dev.status <> 'ACTIVE' then raise exception 'UNAUTHORIZED'; end if;
  v_expected := encode(extensions.hmac(convert_to(p_device_id::text || E'\n' || p_ts::text || E'\n' || p_nonce || E'\n' || p_body, 'UTF8'),
    v_secret, 'sha256'), 'hex');
  if lower(p_signature) <> v_expected then raise exception 'UNAUTHORIZED'; end if;
  -- Within 5 minutes of the server clock, and each nonce only once.
  if abs(extract(epoch from now()) * 1000 - p_ts) > 300000 then raise exception 'STALE_REQUEST'; end if;
  delete from public.ingest_nonces where device_id = p_device_id and created_at < now() - interval '1 day';
  insert into public.ingest_nonces (device_id, nonce) values (p_device_id, p_nonce) on conflict do nothing;
  if not found then raise exception 'REPLAYED_REQUEST'; end if;
  update public.ingest_devices set last_seen_at = now() where id = p_device_id;
  return v_dev;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Admin: register, allow groups, mode, revoke, delete test data
-- ---------------------------------------------------------------------------
create or replace function public.ingest_device_create(p_name text, p_apply_mode text default 'AUTO')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := public._ingest_require_admin();
  v_id uuid;
  v_code text := public._ingest_pairing_code();
  v_expires timestamptz := now() + interval '10 minutes';
begin
  if length(trim(coalesce(p_name, ''))) not between 1 and 80 then raise exception 'NAME_REQUIRED'; end if;
  if coalesce(p_apply_mode, '') not in ('AUTO', 'REVIEW_ONLY') then raise exception 'MODE_INVALID'; end if;
  insert into public.ingest_devices (name, is_test, apply_mode, acting_user_id, created_by)
  values (trim(p_name), true, p_apply_mode, v_uid, v_uid) returning id into v_id;
  insert into public.ingest_pairing_codes (code_hash, device_id, expires_at) values (public._ingest_code_hash(v_code), v_id, v_expires);
  -- The code is shown once; only its hash is kept.
  return jsonb_build_object('device_id', v_id, 'pairing_code', substr(v_code, 1, 5) || '-' || substr(v_code, 6, 5), 'expires_at', v_expires);
end $$;

create or replace function public.ingest_device_new_code(p_device_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := public._ingest_require_admin();
  v_status text;
  v_code text := public._ingest_pairing_code();
  v_expires timestamptz := now() + interval '10 minutes';
begin
  select status into v_status from public.ingest_devices where id = p_device_id for update;
  if not found then raise exception 'DEVICE_NOT_FOUND'; end if;
  if v_status <> 'PENDING' then raise exception 'DEVICE_NOT_PENDING'; end if;
  delete from public.ingest_pairing_codes where device_id = p_device_id;
  insert into public.ingest_pairing_codes (code_hash, device_id, expires_at) values (public._ingest_code_hash(v_code), p_device_id, v_expires);
  return jsonb_build_object('device_id', p_device_id, 'pairing_code', substr(v_code, 1, 5) || '-' || substr(v_code, 6, 5), 'expires_at', v_expires);
end $$;

create or replace function public.ingest_device_add_group(p_device_id uuid, p_title text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := public._ingest_require_admin();
  v_dev public.ingest_devices%rowtype;
  v_title text := regexp_replace(trim(coalesce(p_title, '')), '\s+', ' ', 'g');
  v_id uuid;
begin
  select * into v_dev from public.ingest_devices where id = p_device_id;
  if not found then raise exception 'DEVICE_NOT_FOUND'; end if;
  if v_dev.status = 'REVOKED' then raise exception 'DEVICE_REVOKED'; end if;
  if length(v_title) not between 1 and 200 then raise exception 'GROUP_TITLE_REQUIRED'; end if;
  -- Stage 0: a test device may only receive from test groups.
  if v_dev.is_test and upper(v_title) not like '[UJI]%' then raise exception 'TEST_GROUP_REQUIRED'; end if;
  insert into public.ingest_device_groups (device_id, title, title_norm, created_by)
  values (p_device_id, v_title, public._ingest_title_norm(v_title), v_uid)
  on conflict (device_id, title_norm) do nothing returning id into v_id;
  if v_id is null then raise exception 'GROUP_EXISTS'; end if;
  insert into public.ingest_device_events (device_id, kind, detail, actor_id)
  values (p_device_id, 'GROUP', jsonb_build_object('action', 'ADD', 'title', v_title), v_uid);
  return v_id;
end $$;

create or replace function public.ingest_device_remove_group(p_group_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := public._ingest_require_admin();
  v_group public.ingest_device_groups%rowtype;
begin
  delete from public.ingest_device_groups where id = p_group_id returning * into v_group;
  if v_group.id is null then raise exception 'GROUP_NOT_FOUND'; end if;
  insert into public.ingest_device_events (device_id, kind, detail, actor_id)
  values (v_group.device_id, 'GROUP', jsonb_build_object('action', 'REMOVE', 'title', v_group.title), v_uid);
end $$;

create or replace function public.ingest_device_set_mode(p_device_id uuid, p_apply_mode text)
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public._ingest_require_admin();
begin
  if coalesce(p_apply_mode, '') not in ('AUTO', 'REVIEW_ONLY') then raise exception 'MODE_INVALID'; end if;
  update public.ingest_devices set apply_mode = p_apply_mode where id = p_device_id and status <> 'REVOKED';
  if not found then raise exception 'DEVICE_NOT_FOUND'; end if;
  insert into public.ingest_device_events (device_id, kind, detail, actor_id)
  values (p_device_id, 'MODE', jsonb_build_object('apply_mode', p_apply_mode), v_uid);
end $$;

-- Takes effect at once: the secret is deleted, so no later request can be verified.
create or replace function public.ingest_device_revoke(p_device_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public._ingest_require_admin();
begin
  update public.ingest_devices set status = 'REVOKED', revoked_at = now(), revoked_by = v_uid
  where id = p_device_id and status <> 'REVOKED';
  if not found then
    if not exists (select 1 from public.ingest_devices where id = p_device_id) then raise exception 'DEVICE_NOT_FOUND'; end if;
    return; -- already revoked
  end if;
  delete from public.ingest_device_secrets where device_id = p_device_id;
  delete from public.ingest_pairing_codes where device_id = p_device_id;
  delete from public.ingest_nonces where device_id = p_device_id;
  insert into public.ingest_device_events (device_id, kind, detail, actor_id) values (p_device_id, 'REVOKED', '{}'::jsonb, v_uid);
end $$;

-- Delete everything a revoked TEST device produced: its messages, what was recorded from them, and the
-- test activities those messages created. Deletions of recorded data still appear in audit_logs.
create or replace function public.ingest_device_delete_test_data(p_device_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := public._ingest_require_admin();
  v_dev public.ingest_devices%rowtype;
  v_msgs uuid[];
  v_acts uuid[];
  v_other_as uuid[];
  v_counts jsonb := '{}'::jsonb;
  v_n integer;
begin
  select * into v_dev from public.ingest_devices where id = p_device_id for update;
  if not found then raise exception 'DEVICE_NOT_FOUND'; end if;
  if not v_dev.is_test then raise exception 'NOT_A_TEST_DEVICE'; end if;
  if v_dev.status <> 'REVOKED' then raise exception 'REVOKE_FIRST'; end if;

  select coalesce(array_agg(id), '{}') into v_msgs from public.incoming_messages where device_id = p_device_id;
  if exists (select 1 from public.incoming_messages where id = any(v_msgs) and not is_test) then raise exception 'NOT_TEST_DATA'; end if;
  -- Activities whose arrival came from this device's messages are test activities: removed entirely.
  select coalesce(array_agg(distinct activity_id), '{}') into v_acts
  from public.activity_events where event_type = 'ARV' and message_id = any(v_msgs);
  -- Alongside recorded from these messages on OTHER activities: their automatic HCI & IDS / COMM go too.
  select coalesce(array_agg(distinct activity_id), '{}') into v_other_as
  from public.activity_events where event_type = 'AS' and message_id = any(v_msgs) and not (activity_id = any(v_acts));

  delete from public.activity_events where activity_id = any(v_other_as) and source = 'AUTO' and event_type in ('HCI_IDS', 'COMM');
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('auto_events_other', v_n);
  delete from public.activity_events where message_id = any(v_msgs) or activity_id = any(v_acts);
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('events', v_n);
  delete from public.review_tasks where message_id = any(v_msgs) or activity_id = any(v_acts) or resolved_activity_id = any(v_acts);
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('review_tasks', v_n);
  delete from public.activity_message_links where message_id = any(v_msgs) or activity_id = any(v_acts);
  delete from public.activity_remarks where message_id = any(v_msgs) or activity_id = any(v_acts);
  delete from public.activity_jetty_history where message_id = any(v_msgs) or activity_id = any(v_acts);
  delete from public.activity_cargo_data where message_id = any(v_msgs) or activity_id = any(v_acts);
  delete from public.activity_draft_surveys where message_id = any(v_msgs) or activity_id = any(v_acts);
  delete from public.activity_temperatures where message_id = any(v_msgs) or activity_id = any(v_acts);
  update public.planned_arrivals set matched_activity_id = null where matched_activity_id = any(v_acts);
  update public.planned_arrivals set message_id = null where message_id = any(v_msgs);
  update public.planned_arrival_history set message_id = null where message_id = any(v_msgs);
  update public.pending_barge_data set applied_activity_id = null where applied_activity_id = any(v_acts);
  delete from public.pending_barge_data where message_id = any(v_msgs);
  delete from public.activities where id = any(v_acts);
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('activities', v_n);
  delete from public.ai_extractions where message_id = any(v_msgs);
  delete from public.incoming_messages where id = any(v_msgs);
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('messages', v_n);
  delete from public.ingest_device_events where device_id = p_device_id and kind in ('HEARTBEAT', 'GAP', 'REJECTED');
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('device_events', v_n);
  delete from public.ingest_device_groups where device_id = p_device_id;
  update public.ingest_devices set test_data_deleted_at = now(), last_heartbeat = null where id = p_device_id;
  insert into public.ingest_device_events (device_id, kind, detail, actor_id) values (p_device_id, 'DATA_DELETED', v_counts, v_uid);
  return v_counts;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Device calls (through the Worker; anonymous at the database, authenticated by signature)
-- ---------------------------------------------------------------------------
create or replace function public.ingest_device_pair(p_code text, p_info jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_row public.ingest_pairing_codes%rowtype;
  v_dev public.ingest_devices%rowtype;
  v_secret bytea := extensions.gen_random_bytes(32);
begin
  delete from public.ingest_pair_attempts where created_at < now() - interval '1 day';
  -- Brute-force guard: many wrong codes in 10 minutes lock pairing for everyone for a while.
  if (select count(*) from public.ingest_pair_attempts where not ok and created_at > now() - interval '10 minutes') >= 30 then
    return jsonb_build_object('ok', false, 'error', 'PAIRING_LOCKED');
  end if;
  select * into v_row from public.ingest_pairing_codes
  where code_hash = public._ingest_code_hash(p_code) and used_at is null and expires_at > now() for update;
  if found then select * into v_dev from public.ingest_devices where id = v_row.device_id for update; end if;
  if v_row.code_hash is null or v_dev.id is null or v_dev.status <> 'PENDING' then
    insert into public.ingest_pair_attempts (ok) values (false);
    return jsonb_build_object('ok', false, 'error', 'CODE_INVALID');
  end if;
  insert into public.ingest_pair_attempts (ok) values (true);
  update public.ingest_pairing_codes set used_at = now() where code_hash = v_row.code_hash;
  insert into public.ingest_device_secrets (device_id, secret) values (v_dev.id, v_secret)
  on conflict (device_id) do update set secret = excluded.secret, created_at = now();
  update public.ingest_devices
  set status = 'ACTIVE', paired_at = now(), last_seen_at = now(),
      device_model = left(p_info ->> 'device_model', 80), app_version = left(p_info ->> 'app_version', 40)
  where id = v_dev.id;
  insert into public.ingest_device_events (device_id, kind, detail)
  values (v_dev.id, 'PAIRED', jsonb_build_object('device_model', left(p_info ->> 'device_model', 80),
    'app_version', left(p_info ->> 'app_version', 40), 'android_sdk', left(p_info ->> 'android_sdk', 8)));
  -- Shown to the phone once over HTTPS; never logged.
  return jsonb_build_object('ok', true, 'device_id', v_dev.id, 'secret', encode(v_secret, 'base64'),
    'server_time', (extract(epoch from now()) * 1000)::bigint);
end $$;

create or replace function public.ingest_device_config(p_device_id uuid, p_ts bigint, p_nonce text, p_body text, p_signature text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_dev public.ingest_devices%rowtype := public._ingest_verify(p_device_id, p_ts, p_nonce, p_body, p_signature);
begin
  return jsonb_build_object('status', v_dev.status, 'apply_mode', v_dev.apply_mode, 'is_test', v_dev.is_test,
    'heartbeat_minutes', 5, 'name', v_dev.name,
    'groups', coalesce((select jsonb_agg(jsonb_build_object('title', g.title, 'group_key', g.group_key) order by g.title)
                        from public.ingest_device_groups g where g.device_id = v_dev.id), '[]'::jsonb));
end $$;

-- p_body is the exact JSON text the phone signed: {"v":1,"items":[...]} (max 25 items).
-- p_readings maps a message item id to what the rule reader (run by the Worker) found in its text.
create or replace function public.ingest_device_push(
  p_device_id uuid, p_ts bigint, p_nonce text, p_body text, p_signature text,
  p_reader text default 'rules-v1', p_readings jsonb default '{}'::jsonb
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_dev public.ingest_devices%rowtype := public._ingest_verify(p_device_id, p_ts, p_nonce, p_body, p_signature);
  v_body jsonb;
  v_item jsonb;
  v_kind text;
  v_id text;
  v_title text;
  v_norm text;
  v_key text;
  v_text text;
  v_sender text;
  v_posted bigint;
  v_group public.ingest_device_groups%rowtype;
  v_stored jsonb;
  v_msg_id uuid;
  v_items jsonb;
  v_result jsonb;
  v_results jsonb := '[]'::jsonb;
  v_rejected_group integer := 0;
  v_rejected_private integer := 0;
  v_rejected_invalid integer := 0;
  v_stats jsonb;
  v_allowed_stats constant text[] := array['app_version', 'android_sdk', 'device_model', 'listener_connected',
    'notification_access', 'battery_optimization_ignored', 'wa_business_installed', 'queue_size', 'posted_total',
    'dropped_other_app', 'dropped_not_group', 'dropped_not_allowed', 'dropped_summary', 'captured', 'sent_total',
    'send_failures', 'last_error_code', 'uptime_minutes', 'gaps_reported'];
begin
  if coalesce(length(p_reader), 0) not between 1 and 40 then raise exception 'READER_INVALID'; end if;
  begin
    v_body := p_body::jsonb;
  exception when others then raise exception 'BODY_INVALID';
  end;
  if jsonb_typeof(v_body -> 'items') <> 'array' or jsonb_array_length(v_body -> 'items') > 25 then raise exception 'BODY_INVALID'; end if;
  if jsonb_typeof(coalesce(p_readings, '{}'::jsonb)) <> 'object' then raise exception 'READINGS_INVALID'; end if;
  -- The device records on behalf of the admin who registered it, who must still be an operator.
  if not public.is_operator(v_dev.acting_user_id) then raise exception 'FORBIDDEN'; end if;
  if (select count(*) from public.incoming_messages where device_id = v_dev.id and received_at > now() - interval '1 hour') >= 300 then
    raise exception 'RATE_LIMITED';
  end if;
  perform set_config('request.jwt.claim.sub', v_dev.acting_user_id::text, true);

  for v_item in select value from jsonb_array_elements(v_body -> 'items') loop
    v_kind := v_item ->> 'kind';
    v_id := left(coalesce(v_item ->> 'id', ''), 64);

    if v_kind = 'message' then
      v_title := regexp_replace(trim(coalesce(v_item ->> 'group_title', '')), '\s+', ' ', 'g');
      v_norm := public._ingest_title_norm(v_title);
      v_key := nullif(left(trim(coalesce(v_item ->> 'group_key', '')), 200), '');
      v_text := v_item ->> 'text';
      v_sender := nullif(left(trim(coalesce(v_item ->> 'sender', '')), 120), '');
      v_posted := case when jsonb_typeof(v_item -> 'posted_at') = 'number' and abs((v_item ->> 'posted_at')::numeric) < 1e15
        then (v_item ->> 'posted_at')::numeric::bigint end;

      -- Never a private chat: the phone must say it is a group, or the item is dropped unstored.
      if (v_item -> 'group') is distinct from 'true'::jsonb then
        v_rejected_private := v_rejected_private + 1;
        v_results := v_results || jsonb_build_array(jsonb_build_object('id', v_id, 'status', 'REJECTED_NOT_GROUP'));
        continue;
      end if;
      select * into v_group from public.ingest_device_groups g
      where g.device_id = v_dev.id and g.title_norm = v_norm and (g.group_key is null or v_key is null or g.group_key = v_key);
      if v_group.id is null then
        v_rejected_group := v_rejected_group + 1;
        v_results := v_results || jsonb_build_array(jsonb_build_object('id', v_id, 'status', 'REJECTED_GROUP'));
        continue;
      end if;
      if nullif(trim(coalesce(v_text, '')), '') is null or length(v_text) > 8000 or v_posted is null
        or v_posted > (extract(epoch from now()) * 1000)::bigint + 300000
        or v_posted < (extract(epoch from now() - interval '7 days') * 1000)::bigint then
        v_rejected_invalid := v_rejected_invalid + 1;
        v_results := v_results || jsonb_build_array(jsonb_build_object('id', v_id, 'status', 'REJECTED_INVALID'));
        continue;
      end if;
      -- First key seen for an allowed title is pinned: a different group later renamed to the same title is refused.
      if v_group.group_key is null and v_key is not null then
        update public.ingest_device_groups set group_key = v_key where id = v_group.id;
      end if;

      v_stored := public._store_incoming_message(v_dev.acting_user_id, v_dev.id, v_text, 'ANDROID', 'GROUP',
        to_timestamp(v_posted / 1000.0), v_group.title, v_sender, v_dev.is_test,
        'android:' || encode(sha256(convert_to(v_dev.id::text || '|' || v_norm || '|' || coalesce(v_sender, '') || '|'
          || v_posted::text || '|' || v_text, 'UTF8')), 'hex'));
      v_msg_id := (v_stored ->> 'id')::uuid;
      if (v_stored ->> 'duplicate')::boolean and v_stored ->> 'status' not in ('RECEIVED', 'FAILED') then
        v_results := v_results || jsonb_build_array(jsonb_build_object('id', v_id, 'status', 'DUPLICATE', 'message_id', v_msg_id));
        continue;
      end if;

      v_items := coalesce(p_readings -> v_id, '[]'::jsonb);
      if jsonb_typeof(v_items) <> 'array' then v_items := '[]'::jsonb; end if;
      begin
        if (v_item -> 'truncated') = 'true'::jsonb then
          v_result := public._ingest_review_only(v_msg_id, p_reader, v_items, 'PESAN_MUNGKIN_TERPOTONG');
        elsif jsonb_array_length(v_items) = 0 then
          v_result := public._ingest_no_event(v_msg_id, p_reader);
        elsif v_dev.apply_mode = 'REVIEW_ONLY' then
          v_result := public._ingest_review_only(v_msg_id, p_reader, v_items, 'MODE_BAYANGAN');
        else
          v_result := public.apply_message_extraction(v_msg_id, p_reader, v_items);
        end if;
        v_results := v_results || jsonb_build_array(jsonb_build_object('id', v_id, 'status', v_result ->> 'status',
          'message_id', v_msg_id, 'applied', v_result -> 'applied', 'reviews', v_result -> 'reviews'));
      exception when others then
        -- The original stays stored; it can be read again from the intake page.
        update public.incoming_messages set processing_status = 'FAILED', processing_error = left(sqlerrm, 500) where id = v_msg_id;
        v_results := v_results || jsonb_build_array(jsonb_build_object('id', v_id, 'status', 'FAILED', 'message_id', v_msg_id));
      end;

    elsif v_kind = 'gap' then
      -- A group title is kept only when it is one of this device's allowed groups.
      v_norm := public._ingest_title_norm(v_item ->> 'group_title');
      select g.title into v_title from public.ingest_device_groups g where g.device_id = v_dev.id and g.title_norm = v_norm;
      insert into public.ingest_device_events (device_id, kind, detail)
      values (v_dev.id, 'GAP', jsonb_strip_nulls(jsonb_build_object(
        'reason', case when v_item ->> 'reason' in ('SUMMARY', 'TRUNCATED', 'LISTENER_DISCONNECTED', 'QUEUE_OVERFLOW',
                         'FORMAT_UNKNOWN', 'APP_RESTARTED') then v_item ->> 'reason' else 'OTHER' end,
        'group_title', v_title,
        'count', case when jsonb_typeof(v_item -> 'count') = 'number' then least(greatest((v_item ->> 'count')::numeric, 0), 100000)::integer end,
        'at', case when jsonb_typeof(v_item -> 'at') = 'number' and abs((v_item ->> 'at')::numeric) < 1e15
               then to_jsonb(to_timestamp((v_item ->> 'at')::numeric / 1000.0)) end)));
      v_title := null;
      v_results := v_results || jsonb_build_array(jsonb_build_object('id', v_id, 'status', 'OK'));

    elsif v_kind = 'heartbeat' then
      -- Only whitelisted counters and flags; strings are cut short. Never message content.
      select coalesce(jsonb_object_agg(key, case when jsonb_typeof(value) = 'string' then to_jsonb(left(value #>> '{}', 40)) else value end), '{}'::jsonb)
      into v_stats
      from jsonb_each(case when jsonb_typeof(v_item -> 'stats') = 'object' then v_item -> 'stats' else '{}'::jsonb end)
      where key = any(v_allowed_stats) and jsonb_typeof(value) in ('number', 'boolean', 'string');
      update public.ingest_devices set last_heartbeat_at = now(), last_heartbeat = v_stats,
        app_version = coalesce(left(v_stats ->> 'app_version', 40), app_version)
      where id = v_dev.id;
      if not exists (select 1 from public.ingest_device_events where device_id = v_dev.id and kind = 'HEARTBEAT'
                     and created_at > now() - interval '30 minutes') then
        insert into public.ingest_device_events (device_id, kind, detail) values (v_dev.id, 'HEARTBEAT', v_stats);
      end if;
      v_results := v_results || jsonb_build_array(jsonb_build_object('id', v_id, 'status', 'OK'));

    else
      v_rejected_invalid := v_rejected_invalid + 1;
      v_results := v_results || jsonb_build_array(jsonb_build_object('id', v_id, 'status', 'REJECTED_INVALID'));
    end if;
  end loop;

  if v_rejected_group + v_rejected_private + v_rejected_invalid > 0 then
    -- Counters only: the text and title of a rejected item are never stored.
    insert into public.ingest_device_events (device_id, kind, detail)
    values (v_dev.id, 'REJECTED', jsonb_build_object('not_allowed_group', v_rejected_group, 'not_group', v_rejected_private,
      'invalid', v_rejected_invalid));
  end if;
  return jsonb_build_object('results', v_results, 'apply_mode', v_dev.apply_mode);
end $$;

-- ---------------------------------------------------------------------------
-- 6. Who may call what
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    '_store_incoming_message(uuid, uuid, text, text, text, timestamptz, text, text, boolean, text)',
    '_ingest_review_only(uuid, text, jsonb, text)',
    '_ingest_no_event(uuid, text)',
    '_ingest_title_norm(text)',
    '_ingest_pairing_code()',
    '_ingest_code_hash(text)',
    '_ingest_require_admin()',
    '_ingest_verify(uuid, bigint, text, text, text)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'ingest_device_create(text, text)',
    'ingest_device_new_code(uuid)',
    'ingest_device_add_group(uuid, text)',
    'ingest_device_remove_group(uuid)',
    'ingest_device_set_mode(uuid, text)',
    'ingest_device_revoke(uuid)',
    'ingest_device_delete_test_data(uuid)',
    'submit_incoming_message(text, text, text, timestamptz, text, text, boolean, text)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
  foreach f in array array[
    'ingest_device_pair(text, jsonb)',
    'ingest_device_config(uuid, bigint, text, text, text)',
    'ingest_device_push(uuid, bigint, text, text, text, text, jsonb)'
  ] loop
    execute format('revoke execute on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated, service_role', f);
  end loop;
end $$;
