-- JETTYFLOW 0005 — message intake (PROPOSED).
-- Stores every incoming operational message as unchangeable evidence, then applies what a reader
-- (the rule reader today, the AI reader once approved) found in it through the EXISTING rules:
-- create_activity and add_activity_event. Nothing here computes berthing numbers, HCI & IDS, COMM or
-- loading cycles itself. Anything doubtful goes to review_tasks; stored data is never overwritten.
-- Applied to the production backend only with the owner's explicit approval (AGENTS.md).
-- Safe to run more than once. Additive only: no table, column or row is removed.

-- ---------------------------------------------------------------------------
-- 1. Columns
-- ---------------------------------------------------------------------------
alter table public.incoming_messages add column if not exists sent_at timestamptz;
alter table public.incoming_messages add column if not exists chat_label text;
alter table public.incoming_messages add column if not exists sender_label text;
alter table public.incoming_messages add column if not exists is_test boolean not null default false;
alter table public.incoming_messages add column if not exists reader text;
alter table public.incoming_messages add column if not exists processing_result jsonb;

alter table public.incoming_messages drop constraint if exists incoming_messages_channel_check;
alter table public.incoming_messages add constraint incoming_messages_channel_check
  check (channel in ('PASTE', 'WHATSAPP', 'SHARE', 'EXPORT'));

alter table public.review_tasks add column if not exists item_index integer;
alter table public.review_tasks add column if not exists proposed_item jsonb;

-- The original message and where it came from can never change after it is stored.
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
    or new.is_test is distinct from old.is_test then
    raise exception 'MESSAGE_IMMUTABLE' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.protect_message_original() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. AI usage limits (the AI reader stays off until the owner approves it)
-- ---------------------------------------------------------------------------
insert into public.app_settings (key, value)
values ('ai_reader', '{"enabled": false, "daily_call_limit": 0}'::jsonb)
on conflict (key) do nothing;

create table if not exists public.ai_usage_daily (
  day date primary key,
  calls integer not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.ai_usage_daily enable row level security;
grant select on public.ai_usage_daily to authenticated;
grant all on public.ai_usage_daily to service_role;
drop policy if exists "ai usage read" on public.ai_usage_daily;
create policy "ai usage read" on public.ai_usage_daily for select to authenticated
  using ((select public.is_reviewer((select auth.uid()))));

-- Reserves one AI reading for today (Berau date). False when the reader is off or today's limit is used.
create or replace function public.reserve_ai_reading() returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_setting jsonb;
  v_day date := (now() at time zone 'Asia/Makassar')::date;
  v_limit integer;
  v_calls integer;
begin
  if auth.uid() is null or not public.is_operator(auth.uid()) then raise exception 'FORBIDDEN'; end if;
  select value into v_setting from public.app_settings where key = 'ai_reader';
  if v_setting is null or coalesce((v_setting ->> 'enabled')::boolean, false) is not true then return false; end if;
  v_limit := greatest(coalesce((v_setting ->> 'daily_call_limit')::integer, 0), 0);
  perform pg_advisory_xact_lock(hashtextextended('ai_usage:' || v_day::text, 0));
  insert into public.ai_usage_daily (day) values (v_day) on conflict (day) do nothing;
  select calls into v_calls from public.ai_usage_daily where day = v_day for update;
  if v_calls >= v_limit then return false; end if;
  update public.ai_usage_daily set calls = calls + 1, updated_at = now() where day = v_day;
  return true;
end $$;

create or replace function public.record_ai_usage(p_input_tokens integer, p_output_tokens integer) returns void
language plpgsql security definer set search_path = public as $$
declare v_day date := (now() at time zone 'Asia/Makassar')::date;
begin
  if auth.uid() is null or not public.is_operator(auth.uid()) then raise exception 'FORBIDDEN'; end if;
  insert into public.ai_usage_daily (day, input_tokens, output_tokens)
  values (v_day, greatest(coalesce(p_input_tokens, 0), 0), greatest(coalesce(p_output_tokens, 0), 0))
  on conflict (day) do update set
    input_tokens = public.ai_usage_daily.input_tokens + excluded.input_tokens,
    output_tokens = public.ai_usage_daily.output_tokens + excluded.output_tokens,
    updated_at = now();
end $$;

-- ---------------------------------------------------------------------------
-- 3. Store a message (idempotent)
-- ---------------------------------------------------------------------------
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
  v_hash text;
  v_id uuid;
  v_status text;
begin
  if v_uid is null or not public.is_operator(v_uid) then raise exception 'FORBIDDEN'; end if;
  if nullif(trim(coalesce(p_raw_text, '')), '') is null then raise exception 'MESSAGE_EMPTY'; end if;
  if length(p_raw_text) > 8000 then raise exception 'MESSAGE_TOO_LONG'; end if;
  if coalesce(p_channel, '') not in ('PASTE', 'WHATSAPP', 'SHARE', 'EXPORT') then raise exception 'CHANNEL_INVALID'; end if;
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
    submitted_by, sent_at, chat_label, sender_label, is_test)
  values (p_source_type, p_channel, p_raw_text, v_hash, p_external_id, v_uid, p_sent_at,
    nullif(trim(coalesce(p_chat_label, '')), ''), nullif(trim(coalesce(p_sender_label, '')), ''), coalesce(p_is_test, false))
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

-- ---------------------------------------------------------------------------
-- 4. Apply a reading
-- ---------------------------------------------------------------------------
-- A value the reader returned must be found in the message itself (letters and digits compared).
create or replace function public._found_in_message(p_value text, p_raw text) returns boolean
language sql immutable set search_path = public as $$
  select p_value is null or public.norm_name(p_value) is null
    or position(' ' || public.norm_name(p_value) || ' ' in ' ' || coalesce(public.norm_name(p_raw), '') || ' ') > 0
$$;

create or replace function public._intake_reason(p_code text, p_detail text default null) returns jsonb
language sql immutable as $$
  select jsonb_strip_nulls(jsonb_build_object('code', p_code, 'detail', p_detail))
$$;

create or replace function public._apply_extraction_item(
  p_msg public.incoming_messages, p_ref timestamptz, p_index integer, p_item jsonb
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_type text := upper(trim(coalesce(p_item ->> 'event_type', '')));
  v_evidence text := nullif(trim(coalesce(p_item ->> 'evidence', '')), '');
  v_time text := nullif(trim(coalesce(p_item ->> 'time', '')), '');
  v_date_text text := nullif(trim(coalesce(p_item ->> 'date', '')), '');
  v_bg text := nullif(trim(coalesce(p_item ->> 'bg', '')), '');
  v_tb text := nullif(trim(coalesce(p_item ->> 'tb', '')), '');
  v_buyer_text text := nullif(trim(coalesce(p_item ->> 'buyer', '')), '');
  v_jetty_text text := nullif(trim(coalesce(p_item ->> 'jetty', '')), '');
  v_code text := nullif(trim(coalesce(p_item ->> 'berthing_code', '')), '');
  v_reason text := nullif(trim(coalesce(p_item ->> 'reason', '')), '');
  v_gunung integer;
  v_reasons jsonb := '[]'::jsonb;
  v_cands uuid[] := '{}';
  v_date date;
  v_occ timestamptz;
  v_buyer_id uuid;
  v_jetty_id uuid;
  v_n integer;
  v_act public.activities%rowtype;
  v_has_act boolean := false;
  v_event_id uuid;
  v_activity_id uuid;
  v_err text;
  v_existing public.activity_events%rowtype;
  v_review_id uuid;
begin
  if v_type = 'CAST_OFF' then v_type := 'CSOF'; end if;
  begin
    v_gunung := nullif(trim(coalesce(p_item ->> 'gunung', '')), '')::integer;
  exception when others then
    v_reasons := v_reasons || public._intake_reason('GUNUNG_TIDAK_VALID', p_item ->> 'gunung');
  end;

  -- Evidence and values must come from the message, never from elsewhere.
  if v_evidence is null or position(v_evidence in p_msg.raw_text) = 0 then
    v_reasons := v_reasons || public._intake_reason('BUKTI_TIDAK_ADA_DI_PESAN', v_evidence);
  end if;
  if not public._found_in_message(v_bg, p_msg.raw_text) then v_reasons := v_reasons || public._intake_reason('NILAI_TIDAK_ADA_DI_PESAN', 'BG ' || v_bg); end if;
  if not public._found_in_message(v_tb, p_msg.raw_text) then v_reasons := v_reasons || public._intake_reason('NILAI_TIDAK_ADA_DI_PESAN', 'TB ' || v_tb); end if;
  if not public._found_in_message(v_buyer_text, p_msg.raw_text) then v_reasons := v_reasons || public._intake_reason('NILAI_TIDAK_ADA_DI_PESAN', 'Perusahaan ' || v_buyer_text); end if;
  if not public._found_in_message(v_code, p_msg.raw_text) then v_reasons := v_reasons || public._intake_reason('NILAI_TIDAK_ADA_DI_PESAN', 'Nomor sandar ' || v_code); end if;
  if not public._found_in_message(v_reason, p_msg.raw_text) then v_reasons := v_reasons || public._intake_reason('NILAI_TIDAK_ADA_DI_PESAN', 'Alasan ' || v_reason); end if;
  if v_gunung is not null and not public._found_in_message(v_gunung::text, p_msg.raw_text) then
    v_reasons := v_reasons || public._intake_reason('NILAI_TIDAK_ADA_DI_PESAN', 'Gunung ' || v_gunung);
  end if;

  if v_type not in ('ARV', 'AS', 'HCI_IDS', 'COMM', 'STOP_LOADING', 'CONTINUE_LOADING', 'COMP', 'FINAL_DRAFT', 'CSOF') then
    v_reasons := v_reasons || public._intake_reason('JENIS_KEJADIAN_TIDAK_DIKENAL', p_item ->> 'event_type');
  end if;
  if coalesce(p_item ->> 'confidence', '') <> 'high' then
    v_reasons := v_reasons || public._intake_reason('KEYAKINAN_RENDAH', p_item ->> 'note');
  end if;

  -- Time: Berau time (WITA). A date that is not written is never guessed backwards.
  if v_time is null or v_time !~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]$' then
    v_reasons := v_reasons || public._intake_reason('JAM_TIDAK_ADA', v_time);
  else
    if v_date_text is not null then
      if v_date_text ~ '^\d{4}-\d{2}-\d{2}$' then
        begin
          v_date := to_date(v_date_text, 'YYYY-MM-DD');
          if to_char(v_date, 'YYYY-MM-DD') <> v_date_text then raise exception 'bad date'; end if;
        exception when others then
          v_date := null;
        end;
      end if;
      if v_date is null then v_reasons := v_reasons || public._intake_reason('TANGGAL_TIDAK_VALID', v_date_text); end if;
    elsif p_msg.sent_at is null then
      -- Shared or forwarded text carries no send time: without a written date the day is unknown.
      v_reasons := v_reasons || public._intake_reason('TANGGAL_TIDAK_PASTI',
        'Tanggal tidak tertulis dan waktu kirim pesan tidak diketahui');
    else
      v_date := (p_ref at time zone 'Asia/Makassar')::date;
    end if;
    if v_date is not null then
      v_occ := (v_date + v_time::time) at time zone 'Asia/Makassar';
      if v_date_text is null and v_occ > p_ref + interval '5 minutes' then
        v_reasons := v_reasons || public._intake_reason('TANGGAL_TIDAK_PASTI',
          'Jam ' || v_time || ' lebih lambat dari waktu pesan; tanggal tidak tertulis');
        v_occ := null;
      elsif v_occ > now() + interval '5 minutes' then
        v_reasons := v_reasons || public._intake_reason('WAKTU_DI_MASA_DEPAN', to_char(v_occ at time zone 'Asia/Makassar', 'DD-MM-YYYY HH24:MI'));
        v_occ := null;
      end if;
    end if;
  end if;

  -- Company and jetty.
  if v_buyer_text is not null then
    select count(*) into v_n from public.buyers where is_active and (upper(code) = public.norm_name(v_buyer_text) or public.norm_name(name) = public.norm_name(v_buyer_text));
    if v_n = 0 then
      select count(*) into v_n from public.buyers where is_active and position(public.norm_name(v_buyer_text) in public.norm_name(name)) > 0;
      if v_n = 1 then select id into v_buyer_id from public.buyers where is_active and position(public.norm_name(v_buyer_text) in public.norm_name(name)) > 0; end if;
    elsif v_n = 1 then
      select id into v_buyer_id from public.buyers where is_active and (upper(code) = public.norm_name(v_buyer_text) or public.norm_name(name) = public.norm_name(v_buyer_text));
    end if;
    if v_buyer_id is null then
      v_reasons := v_reasons || public._intake_reason(case when v_n > 1 then 'PERUSAHAAN_AMBIGU' else 'PERUSAHAAN_TIDAK_DIKENAL' end, v_buyer_text);
    end if;
  end if;
  if v_jetty_text is not null then
    if v_jetty_text ~ '^\D*(\d{1,3})\D*$' then
      select id into v_jetty_id from public.jetties where is_active and number = substring(v_jetty_text from '(\d{1,3})')::integer;
    end if;
    if v_jetty_id is null then
      select id into v_jetty_id from public.jetties where is_active and upper(code) = public.norm_name(v_jetty_text);
    end if;
    if v_jetty_id is null then v_reasons := v_reasons || public._intake_reason('JETTY_TIDAK_DIKENAL', v_jetty_text); end if;
  end if;

  -- Which activity. Only an exact match is used; anything else is a review.
  if v_bg is not null then
    select * into v_act from public.activities where bg_norm = public.norm_name(v_bg) and status = 'ACTIVE';
    v_has_act := found;
    if not v_has_act and v_type <> 'ARV' then
      select coalesce(array_agg(id), '{}') into v_cands from public.activities where bg_norm = public.norm_name(v_bg);
      v_reasons := v_reasons || public._intake_reason(
        case when cardinality(v_cands) > 0 then 'AKTIVITAS_SUDAH_DITUTUP' else 'AKTIVITAS_TIDAK_DITEMUKAN' end, v_bg);
    end if;
  elsif v_code is not null then
    select * into v_act from public.activities where upper(berthing_code) = upper(v_code) and status = 'ACTIVE';
    v_has_act := found;
    if not v_has_act then v_reasons := v_reasons || public._intake_reason('AKTIVITAS_TIDAK_DITEMUKAN', v_code); end if;
  else
    select coalesce(array_agg(id order by arrival_at), '{}') into v_cands from public.activities
    where status = 'ACTIVE' and (v_jetty_id is null or current_jetty_id = v_jetty_id);
    v_reasons := v_reasons || public._intake_reason('TONGKANG_TIDAK_DISEBUT', 'Jetty ' || v_jetty_text);
  end if;

  if v_has_act then
    v_cands := array[v_act.id];
    if v_tb is not null and v_act.tb_name is not null and public.norm_name(v_tb) <> public.norm_name(v_act.tb_name) then
      v_reasons := v_reasons || public._intake_reason('TB_BERBEDA', v_tb || ' / tersimpan: ' || v_act.tb_name);
    end if;
    if v_jetty_id is not null and v_act.current_jetty_id is distinct from v_jetty_id then
      v_reasons := v_reasons || public._intake_reason('JETTY_BERBEDA', v_jetty_text);
    end if;
    if v_buyer_id is not null and v_act.buyer_id <> v_buyer_id then
      v_reasons := v_reasons || public._intake_reason('PERUSAHAAN_BERBEDA', v_buyer_text);
    end if;
    if v_code is not null and v_act.berthing_code is not null and upper(v_code) <> upper(v_act.berthing_code) then
      v_reasons := v_reasons || public._intake_reason('NOMOR_SANDAR_BERBEDA', v_code || ' / tersimpan: ' || v_act.berthing_code);
    end if;
    if v_occ is not null and v_type <> 'ARV' and v_occ < v_act.arrival_at then
      v_reasons := v_reasons || public._intake_reason('WAKTU_SEBELUM_ARV', to_char(v_occ at time zone 'Asia/Makassar', 'DD-MM-YYYY HH24:MI'));
    end if;
  elsif v_type = 'ARV' and v_buyer_id is null and v_buyer_text is null then
    v_reasons := v_reasons || public._intake_reason('PERUSAHAAN_TIDAK_DISEBUT');
  end if;

  if jsonb_array_length(v_reasons) = 0 then
    if v_type = 'ARV' and v_has_act then
      if v_act.arrival_at = v_occ then
        insert into public.activity_message_links (activity_id, message_id) values (v_act.id, p_msg.id) on conflict do nothing;
        return jsonb_build_object('index', p_index, 'status', 'DUPLICATE', 'event_type', v_type, 'occurred_at', v_occ, 'activity_id', v_act.id);
      end if;
      v_reasons := v_reasons || public._intake_reason('KONFLIK_DENGAN_DATA_TERSIMPAN',
        'ARV tersimpan ' || to_char(v_act.arrival_at at time zone 'Asia/Makassar', 'DD-MM-YYYY HH24:MI'));
    elsif v_type = 'ARV' then
      begin
        v_activity_id := public.create_activity(v_buyer_id, v_bg, v_tb, v_occ, v_jetty_id, null, p_msg.id, 'AI', v_evidence);
        return jsonb_build_object('index', p_index, 'status', 'APPLIED', 'event_type', v_type, 'occurred_at', v_occ, 'activity_id', v_activity_id);
      exception when others then
        v_reasons := v_reasons || public._intake_reason('ATURAN_MENOLAK', sqlerrm);
      end;
    else
      begin
        v_event_id := public.add_activity_event(v_act.id, v_type, v_occ, v_reason, v_gunung, v_evidence);
        update public.activity_events set source = 'AI', message_id = p_msg.id where id = v_event_id;
        insert into public.activity_message_links (activity_id, message_id) values (v_act.id, p_msg.id) on conflict do nothing;
        return jsonb_build_object('index', p_index, 'status', 'APPLIED', 'event_type', v_type, 'occurred_at', v_occ, 'activity_id', v_act.id, 'event_id', v_event_id);
      exception when others then
        v_err := sqlerrm;
        select * into v_existing from public.activity_events
        where activity_id = v_act.id and (event_type = v_type or (v_type = 'CSOF' and event_type = 'CAST_OFF'))
        order by (occurred_at = v_occ) desc, occurred_at limit 1;
        if found and v_existing.occurred_at = v_occ
          and v_existing.reason is not distinct from (case when v_type = 'STOP_LOADING' then v_reason end)
          and v_existing.gunung is not distinct from (case when v_type = 'CONTINUE_LOADING' then v_gunung end) then
          -- Already recorded with the same time: keep it, add this message as more evidence.
          insert into public.activity_message_links (activity_id, message_id) values (v_act.id, p_msg.id) on conflict do nothing;
          return jsonb_build_object('index', p_index, 'status', 'DUPLICATE', 'event_type', v_type, 'occurred_at', v_occ, 'activity_id', v_act.id, 'event_id', v_existing.id);
        elsif found and (v_err like '%EVENT_EXISTS%' or v_existing.occurred_at = v_occ) then
          v_reasons := v_reasons || public._intake_reason('KONFLIK_DENGAN_DATA_TERSIMPAN',
            'tersimpan ' || to_char(v_existing.occurred_at at time zone 'Asia/Makassar', 'DD-MM-YYYY HH24:MI'));
        else
          v_reasons := v_reasons || public._intake_reason(case
            when v_err like '%REASON_REQUIRED%' then 'ALASAN_STOP_TIDAK_ADA'
            when v_err like '%GUNUNG_REQUIRED%' then 'GUNUNG_TIDAK_ADA'
            when v_err like '%ACTIVITY_CLOSED%' then 'AKTIVITAS_SUDAH_DITUTUP'
            when v_err like '%FORBIDDEN%' then 'TIDAK_BERWENANG'
            else 'ATURAN_MENOLAK' end, v_err);
        end if;
      end;
    end if;
  end if;

  insert into public.review_tasks (message_id, activity_id, reasons, candidate_activity_ids, item_index, proposed_item)
  values (p_msg.id, case when cardinality(v_cands) = 1 then v_cands[1] end, v_reasons, v_cands, p_index, p_item)
  returning id into v_review_id;
  return jsonb_build_object('index', p_index, 'status', 'REVIEW', 'event_type', nullif(v_type, ''), 'occurred_at', v_occ, 'reasons', v_reasons,
    'review_task_id', v_review_id, 'activity_id', case when cardinality(v_cands) = 1 then v_cands[1] end);
end $$;

create or replace function public.apply_message_extraction(p_message_id uuid, p_reader text, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_msg public.incoming_messages%rowtype;
  v_ref timestamptz;
  v_item jsonb;
  v_index integer := 0;
  v_results jsonb := '[]'::jsonb;
  v_result jsonb;
  v_status text;
  v_summary jsonb;
  v_review_id uuid;
begin
  if v_uid is null or not public.is_operator(v_uid) then raise exception 'FORBIDDEN'; end if;
  if nullif(trim(coalesce(p_reader, '')), '') is null then raise exception 'READER_REQUIRED'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'ITEMS_INVALID'; end if;
  if jsonb_array_length(p_items) > 50 then raise exception 'TOO_MANY_ITEMS'; end if;
  select * into v_msg from public.incoming_messages where id = p_message_id for update;
  if not found then raise exception 'MESSAGE_NOT_FOUND'; end if;
  -- A message is applied once; asking again returns the first result.
  if v_msg.processing_result is not null then
    return v_msg.processing_result || jsonb_build_object('already_processed', true);
  end if;

  insert into public.ai_extractions (message_id, model, payload, created_by)
  values (p_message_id, p_reader, jsonb_build_object('items', p_items), v_uid);
  v_ref := coalesce(v_msg.sent_at, v_msg.received_at);

  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) = 'object' then
      v_result := public._apply_extraction_item(v_msg, v_ref, v_index, v_item);
    else
      insert into public.review_tasks (message_id, reasons, item_index, proposed_item)
      values (p_message_id, jsonb_build_array(public._intake_reason('ITEM_TIDAK_VALID')), v_index, v_item)
      returning id into v_review_id;
      v_result := jsonb_build_object('index', v_index, 'status', 'REVIEW', 'review_task_id', v_review_id,
        'reasons', jsonb_build_array(public._intake_reason('ITEM_TIDAK_VALID')));
    end if;
    v_results := v_results || jsonb_build_array(v_result);
    v_index := v_index + 1;
  end loop;

  if v_index = 0 then
    insert into public.review_tasks (message_id, reasons, item_index)
    values (p_message_id, jsonb_build_array(public._intake_reason('TIDAK_ADA_KEJADIAN_TERBACA')), null)
    returning id into v_review_id;
    v_results := jsonb_build_array(jsonb_build_object('index', null, 'status', 'REVIEW', 'review_task_id', v_review_id,
      'reasons', jsonb_build_array(public._intake_reason('TIDAK_ADA_KEJADIAN_TERBACA'))));
  end if;

  v_status := case when exists (select 1 from jsonb_array_elements(v_results) r where r ->> 'status' = 'REVIEW')
    then 'NEEDS_REVIEW' else 'PROCESSED' end;
  v_summary := jsonb_build_object(
    'message_id', p_message_id, 'reader', p_reader, 'status', v_status, 'items', v_results,
    'applied', (select count(*) from jsonb_array_elements(v_results) r where r ->> 'status' = 'APPLIED'),
    'duplicates', (select count(*) from jsonb_array_elements(v_results) r where r ->> 'status' = 'DUPLICATE'),
    'reviews', (select count(*) from jsonb_array_elements(v_results) r where r ->> 'status' = 'REVIEW'));
  update public.incoming_messages
  set processing_status = v_status, processed_at = now(), processing_error = null, reader = p_reader, processing_result = v_summary
  where id = p_message_id;
  return v_summary;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Who may call what
-- ---------------------------------------------------------------------------
revoke execute on function public._found_in_message(text, text) from public, anon;
revoke execute on function public._intake_reason(text, text) from public, anon;
revoke execute on function public._apply_extraction_item(public.incoming_messages, timestamptz, integer, jsonb) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array[
    'submit_incoming_message(text, text, text, timestamptz, text, text, boolean, text)',
    'apply_message_extraction(uuid, text, jsonb)',
    'reserve_ai_reading()',
    'record_ai_usage(integer, integer)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;
