create type public.app_role as enum ('admin','coordinator','activity_creator','staff');

create or replace function public.norm_name(x text) returns text
language sql immutable set search_path = public as $$
  select nullif(trim(regexp_replace(regexp_replace(upper(coalesce(x,'')), '^\s*(BG|TB)\s*[\.\s]\s*', ''), '[^A-Z0-9]+', ' ', 'g')), '')
$$;

-- ---------- users
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null default '',
  full_name text not null default '',
  created_at timestamptz not null default now()
);
create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null,
  created_at timestamptz not null default now(),
  unique (user_id, role)
);
grant select, update on public.profiles to authenticated;
grant all on public.profiles to service_role;
grant select, insert, delete on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;

create or replace function public.has_role(_user_id uuid, _role public.app_role) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;
create or replace function public.has_any_role(_user_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id)
$$;
create or replace function public.is_operator(_user_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role in ('admin','coordinator','activity_creator'))
$$;
create or replace function public.is_reviewer(_user_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role in ('admin','coordinator'))
$$;
revoke execute on function public.has_role(uuid, public.app_role) from public, anon;
revoke execute on function public.has_any_role(uuid) from public, anon;
revoke execute on function public.is_operator(uuid) from public, anon;
revoke execute on function public.is_reviewer(uuid) from public, anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated, service_role;
grant execute on function public.has_any_role(uuid) to authenticated, service_role;
grant execute on function public.is_operator(uuid) to authenticated, service_role;
grant execute on function public.is_reviewer(uuid) to authenticated, service_role;

create policy "profiles read" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.has_any_role((select auth.uid()))));
create policy "profiles update own" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy "roles read" on public.user_roles for select to authenticated
  using (user_id = (select auth.uid()) or (select public.has_role((select auth.uid()), 'admin')));
create policy "roles admin insert" on public.user_roles for insert to authenticated
  with check ((select public.has_role((select auth.uid()), 'admin')));
create policy "roles admin delete" on public.user_roles for delete to authenticated
  using ((select public.has_role((select auth.uid()), 'admin')));

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, coalesce(new.email, ''), coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;
  perform pg_advisory_xact_lock(471100);
  if not exists (select 1 from public.user_roles where role = 'admin') then
    insert into public.user_roles (user_id, role) values (new.id, 'admin') on conflict do nothing;
  end if;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.protect_last_admin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.role = 'admin' and not exists (select 1 from public.user_roles where role = 'admin' and id <> old.id) then
    raise exception 'LAST_ADMIN';
  end if;
  return old;
end $$;
create trigger protect_last_admin before delete on public.user_roles
  for each row execute function public.protect_last_admin();

-- ---------- master data
create table public.buyers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.jetties (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  number integer not null unique,
  name text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.app_settings (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
grant select, insert, update on public.buyers, public.jetties to authenticated;
grant select, update on public.app_settings to authenticated;
grant all on public.buyers, public.jetties, public.app_settings to service_role;
alter table public.buyers enable row level security;
alter table public.jetties enable row level security;
alter table public.app_settings enable row level security;
create policy "buyers read" on public.buyers for select to authenticated using ((select public.has_any_role((select auth.uid()))));
create policy "buyers admin insert" on public.buyers for insert to authenticated with check ((select public.has_role((select auth.uid()), 'admin')));
create policy "buyers admin update" on public.buyers for update to authenticated using ((select public.has_role((select auth.uid()), 'admin'))) with check ((select public.has_role((select auth.uid()), 'admin')));
create policy "jetties read" on public.jetties for select to authenticated using ((select public.has_any_role((select auth.uid()))));
create policy "jetties admin insert" on public.jetties for insert to authenticated with check ((select public.has_role((select auth.uid()), 'admin')));
create policy "jetties admin update" on public.jetties for update to authenticated using ((select public.has_role((select auth.uid()), 'admin'))) with check ((select public.has_role((select auth.uid()), 'admin')));
create policy "settings read" on public.app_settings for select to authenticated using ((select public.has_any_role((select auth.uid()))));
create policy "settings admin update" on public.app_settings for update to authenticated using ((select public.has_role((select auth.uid()), 'admin'))) with check ((select public.has_role((select auth.uid()), 'admin')));
insert into public.app_settings (key, value) values ('eta_validity_hours', '48'::jsonb);

-- ---------- messages
create table public.incoming_messages (
  id uuid primary key default gen_random_uuid(),
  source_type text not null check (source_type in ('GROUP','OPERATOR','MASTER_LOADING','SURVEYOR','OTHER')),
  channel text not null default 'PASTE' check (channel in ('PASTE','WHATSAPP')),
  raw_text text not null,
  content_hash text not null unique,
  whatsapp_message_id text unique,
  received_at timestamptz not null default now(),
  submitted_by uuid,
  processing_status text not null default 'RECEIVED' check (processing_status in ('RECEIVED','PROCESSED','PENDING','NEEDS_REVIEW','FAILED')),
  processing_error text,
  processed_at timestamptz
);
create index incoming_messages_received_idx on public.incoming_messages (received_at desc);
create table public.ai_extractions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.incoming_messages(id),
  model text not null,
  payload jsonb not null,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index ai_extractions_message_idx on public.ai_extractions (message_id, created_at desc);
grant select, insert on public.incoming_messages, public.ai_extractions to authenticated;
grant update (processing_status, processing_error, processed_at) on public.incoming_messages to authenticated;
grant all on public.incoming_messages, public.ai_extractions to service_role;
alter table public.incoming_messages enable row level security;
alter table public.ai_extractions enable row level security;
create policy "messages read" on public.incoming_messages for select to authenticated using ((select public.has_any_role((select auth.uid()))));
create policy "messages insert" on public.incoming_messages for insert to authenticated with check ((select public.is_operator((select auth.uid()))) and submitted_by = (select auth.uid()));
create policy "messages update status" on public.incoming_messages for update to authenticated using ((select public.is_operator((select auth.uid())))) with check ((select public.is_operator((select auth.uid()))));
create policy "extractions read" on public.ai_extractions for select to authenticated using ((select public.has_any_role((select auth.uid()))));
create policy "extractions insert" on public.ai_extractions for insert to authenticated with check ((select public.is_operator((select auth.uid()))));

-- ---------- activities
create table public.activities (
  id uuid primary key default gen_random_uuid(),
  reference_code text not null unique,
  nomination_number text not null unique,
  buyer_id uuid not null references public.buyers(id),
  bg_name text not null,
  bg_norm text generated always as (public.norm_name(bg_name)) stored,
  tb_name text,
  tb_norm text generated always as (public.norm_name(tb_name)) stored,
  arrival_at timestamptz not null,
  arrival_jetty_id uuid references public.jetties(id),
  current_jetty_id uuid references public.jetties(id),
  status text not null default 'ACTIVE' check (status in ('ACTIVE','COMPLETED','CANCELLED')),
  data_status text not null default 'INCOMPLETE' check (data_status in ('INCOMPLETE','COMPLETE')),
  berthing_code text,
  berthing_month integer,
  berthing_sequence integer,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index activities_one_active_per_bg on public.activities (bg_norm) where status = 'ACTIVE';
create index activities_buyer_idx on public.activities (buyer_id);
create index activities_arrival_idx on public.activities (arrival_at desc);
create index activities_bg_idx on public.activities (bg_norm);
create index activities_current_jetty_idx on public.activities (current_jetty_id);
create index activities_arrival_jetty_idx on public.activities (arrival_jetty_id);

create table public.planned_arrivals (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid references public.buyers(id),
  buyer_text text,
  bg_name text not null,
  bg_norm text generated always as (public.norm_name(bg_name)) stored,
  tb_name text,
  tb_norm text generated always as (public.norm_name(tb_name)) stored,
  barge_length text,
  eta_at timestamptz,
  jetty_id uuid references public.jetties(id),
  status text not null default 'WAITING' check (status in ('WAITING','MATCHED','EXPIRED','CANCELLED','NEEDS_REVIEW')),
  matched_activity_id uuid references public.activities(id),
  message_id uuid references public.incoming_messages(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index planned_arrivals_bg_idx on public.planned_arrivals (bg_norm, status);
create index planned_arrivals_buyer_idx on public.planned_arrivals (buyer_id);
create index planned_arrivals_jetty_idx on public.planned_arrivals (jetty_id);
create index planned_arrivals_activity_idx on public.planned_arrivals (matched_activity_id);
create index planned_arrivals_message_idx on public.planned_arrivals (message_id);
create table public.planned_arrival_history (
  id uuid primary key default gen_random_uuid(),
  planned_arrival_id uuid not null references public.planned_arrivals(id),
  eta_at timestamptz,
  message_id uuid references public.incoming_messages(id),
  changed_by uuid,
  changed_at timestamptz not null default now()
);
create index planned_arrival_history_pa_idx on public.planned_arrival_history (planned_arrival_id, changed_at desc);
create index planned_arrival_history_message_idx on public.planned_arrival_history (message_id);

create table public.pending_barge_data (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null unique references public.incoming_messages(id),
  bg_norm text,
  tb_norm text,
  status text not null default 'OPEN' check (status in ('OPEN','APPLIED','DISMISSED')),
  applied_activity_id uuid references public.activities(id),
  created_at timestamptz not null default now()
);
create index pending_barge_bg_idx on public.pending_barge_data (bg_norm, status);
create index pending_barge_activity_idx on public.pending_barge_data (applied_activity_id);

create table public.activity_events (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.activities(id),
  event_type text not null check (event_type in ('ARV','AS','COMM','STOP_LOADING','CONTINUE_LOADING','COMP','FINAL_DRAFT','CSOF','CAST_OFF')),
  occurred_at timestamptz not null,
  source_text text,
  message_id uuid references public.incoming_messages(id),
  source text not null default 'MANUAL' check (source in ('AI','MANUAL')),
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (activity_id, event_type, occurred_at)
);
create index activity_events_message_idx on public.activity_events (message_id);

create table public.activity_remarks (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.activities(id),
  occurred_at timestamptz,
  line_text text not null,
  line_norm text generated always as (public.norm_name(line_text)) stored,
  message_id uuid references public.incoming_messages(id),
  line_order integer not null default 0,
  created_by uuid,
  created_at timestamptz not null default now()
);
create unique index activity_remarks_dedupe on public.activity_remarks (activity_id, coalesce(occurred_at, 'epoch'::timestamptz), line_norm);
create index activity_remarks_message_idx on public.activity_remarks (message_id);

create table public.activity_jetty_history (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.activities(id),
  jetty_id uuid not null references public.jetties(id),
  moved_at timestamptz not null,
  message_id uuid references public.incoming_messages(id),
  created_by uuid,
  created_at timestamptz not null default now()
);
create index activity_jetty_history_activity_idx on public.activity_jetty_history (activity_id, moved_at);
create index activity_jetty_history_jetty_idx on public.activity_jetty_history (jetty_id);
create index activity_jetty_history_message_idx on public.activity_jetty_history (message_id);

create table public.activity_cargo_data (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.activities(id),
  cob_raw text not null,
  version integer not null,
  is_current boolean not null default true,
  message_id uuid references public.incoming_messages(id),
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (activity_id, version)
);
create unique index activity_cargo_current on public.activity_cargo_data (activity_id) where is_current;
create index activity_cargo_message_idx on public.activity_cargo_data (message_id);

create table public.activity_draft_surveys (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.activities(id),
  fwd_raw text,
  md_raw text,
  aft_raw text,
  version integer not null,
  is_current boolean not null default true,
  message_id uuid references public.incoming_messages(id),
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (activity_id, version)
);
create unique index activity_draft_current on public.activity_draft_surveys (activity_id) where is_current;
create index activity_draft_message_idx on public.activity_draft_surveys (message_id);

create table public.activity_temperatures (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.activities(id),
  label text not null,
  label_norm text generated always as (public.norm_name(label)) stored,
  value_raw text not null,
  message_id uuid references public.incoming_messages(id),
  created_at timestamptz not null default now(),
  unique (activity_id, label_norm)
);
create index activity_temperatures_message_idx on public.activity_temperatures (message_id);

create table public.activity_message_links (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.activities(id),
  message_id uuid not null references public.incoming_messages(id),
  created_at timestamptz not null default now(),
  unique (activity_id, message_id)
);
create index activity_message_links_message_idx on public.activity_message_links (message_id);

create table public.review_tasks (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.incoming_messages(id),
  activity_id uuid references public.activities(id),
  reasons jsonb not null default '[]'::jsonb,
  candidate_activity_ids uuid[] not null default '{}',
  status text not null default 'OPEN' check (status in ('OPEN','RESOLVED','REJECTED','UNLINKABLE')),
  resolution_note text,
  resolved_by uuid,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create index review_tasks_status_idx on public.review_tasks (status, created_at desc);
create index review_tasks_message_idx on public.review_tasks (message_id);
create index review_tasks_activity_idx on public.review_tasks (activity_id);

create table public.nomination_sequences (
  buyer_id uuid not null references public.buyers(id),
  year integer not null,
  month integer not null,
  last_number integer not null default 0,
  primary key (buyer_id, year, month)
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  table_name text not null,
  row_id text,
  action text not null,
  old_data jsonb,
  new_data jsonb,
  actor_id uuid,
  created_at timestamptz not null default now()
);
create index audit_logs_created_idx on public.audit_logs (created_at desc);
create index audit_logs_row_idx on public.audit_logs (table_name, row_id);

grant select on public.activities, public.audit_logs to authenticated;
grant update (bg_name, tb_name, status, data_status, berthing_code, berthing_month, berthing_sequence, updated_at) on public.activities to authenticated;
grant select, insert, update on public.planned_arrivals, public.pending_barge_data, public.review_tasks to authenticated;
grant select, insert on public.planned_arrival_history, public.activity_remarks, public.activity_temperatures, public.activity_message_links to authenticated;
grant select, insert, update, delete on public.activity_events to authenticated;
grant select on public.activity_jetty_history, public.activity_cargo_data, public.activity_draft_surveys to authenticated;
grant all on public.activities, public.planned_arrivals, public.planned_arrival_history, public.pending_barge_data, public.activity_events, public.activity_remarks, public.activity_jetty_history, public.activity_cargo_data, public.activity_draft_surveys, public.activity_temperatures, public.activity_message_links, public.review_tasks, public.nomination_sequences, public.audit_logs to service_role;

alter table public.activities enable row level security;
alter table public.planned_arrivals enable row level security;
alter table public.planned_arrival_history enable row level security;
alter table public.pending_barge_data enable row level security;
alter table public.activity_events enable row level security;
alter table public.activity_remarks enable row level security;
alter table public.activity_jetty_history enable row level security;
alter table public.activity_cargo_data enable row level security;
alter table public.activity_draft_surveys enable row level security;
alter table public.activity_temperatures enable row level security;
alter table public.activity_message_links enable row level security;
alter table public.review_tasks enable row level security;
alter table public.nomination_sequences enable row level security;
alter table public.audit_logs enable row level security;

create or replace function public.can_edit_activity(_activity_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.activities a where a.id = _activity_id
    and (a.created_by = auth.uid() or public.has_role(auth.uid(), 'coordinator')))
$$;
revoke execute on function public.can_edit_activity(uuid) from public, anon;
grant execute on function public.can_edit_activity(uuid) to authenticated, service_role;

create policy "activities read" on public.activities for select to authenticated using ((select public.has_any_role((select auth.uid()))));
create policy "activities edit" on public.activities for update to authenticated
  using (created_by = (select auth.uid()) or (select public.has_role((select auth.uid()), 'coordinator')))
  with check (created_by = (select auth.uid()) or (select public.has_role((select auth.uid()), 'coordinator')));

create policy "pa read" on public.planned_arrivals for select to authenticated using ((select public.has_any_role((select auth.uid()))));
create policy "pa insert" on public.planned_arrivals for insert to authenticated with check ((select public.is_operator((select auth.uid()))));
create policy "pa update" on public.planned_arrivals for update to authenticated using ((select public.is_operator((select auth.uid())))) with check ((select public.is_operator((select auth.uid()))));
create policy "pah read" on public.planned_arrival_history for select to authenticated using ((select public.has_any_role((select auth.uid()))));
create policy "pah insert" on public.planned_arrival_history for insert to authenticated with check ((select public.is_operator((select auth.uid()))));
create policy "pending read" on public.pending_barge_data for select to authenticated using ((select public.has_any_role((select auth.uid()))));
create policy "pending insert" on public.pending_barge_data for insert to authenticated with check ((select public.is_operator((select auth.uid()))));
create policy "pending update" on public.pending_barge_data for update to authenticated using ((select public.is_operator((select auth.uid())))) with check ((select public.is_operator((select auth.uid()))));

create policy "events read" on public.activity_events for select to authenticated using ((select public.has_any_role((select auth.uid()))));
create policy "events insert" on public.activity_events for insert to authenticated with check ((select public.is_operator((select auth.uid()))));
create policy "events update" on public.activity_events for update to authenticated using (public.can_edit_activity(activity_id)) with check (public.can_edit_activity(activity_id));
create policy "events delete" on public.activity_events for delete to authenticated using (public.can_edit_activity(activity_id));

create policy "remarks read" on public.activity_remarks for select to authenticated using ((select public.has_any_role((select auth.uid()))));
create policy "remarks insert" on public.activity_remarks for insert to authenticated with check ((select public.is_operator((select auth.uid()))));
create policy "temps read" on public.activity_temperatures for select to authenticated using ((select public.has_any_role((select auth.uid()))));
create policy "temps insert" on public.activity_temperatures for insert to authenticated with check ((select public.is_operator((select auth.uid()))));
create policy "links read" on public.activity_message_links for select to authenticated using ((select public.has_any_role((select auth.uid()))));
create policy "links insert" on public.activity_message_links for insert to authenticated with check ((select public.is_operator((select auth.uid()))));
create policy "jetty history read" on public.activity_jetty_history for select to authenticated using ((select public.has_any_role((select auth.uid()))));
create policy "cargo read" on public.activity_cargo_data for select to authenticated using ((select public.has_any_role((select auth.uid()))));
create policy "draft read" on public.activity_draft_surveys for select to authenticated using ((select public.has_any_role((select auth.uid()))));
create policy "review read" on public.review_tasks for select to authenticated using ((select public.has_any_role((select auth.uid()))));
create policy "review insert" on public.review_tasks for insert to authenticated with check ((select public.is_operator((select auth.uid()))));
create policy "review update" on public.review_tasks for update to authenticated using ((select public.is_reviewer((select auth.uid())))) with check ((select public.is_reviewer((select auth.uid()))));
create policy "audit read" on public.audit_logs for select to authenticated using ((select public.has_any_role((select auth.uid()))));

-- ---------- business functions
create or replace function public.create_activity(
  p_buyer_id uuid, p_bg_name text, p_tb_name text, p_arrival_at timestamptz,
  p_jetty_id uuid, p_berthing_code text, p_message_id uuid, p_source text, p_source_text text
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_buyer public.buyers%rowtype;
  v_jetty_code text;
  v_local timestamp;
  v_n integer;
  v_id uuid;
  v_m text[];
begin
  if v_uid is null or not public.is_operator(v_uid) then raise exception 'FORBIDDEN'; end if;
  if public.norm_name(p_bg_name) is null then raise exception 'BG_REQUIRED'; end if;
  if p_arrival_at is null then raise exception 'ARRIVAL_REQUIRED'; end if;
  select * into v_buyer from public.buyers where id = p_buyer_id and is_active;
  if not found then raise exception 'BUYER_INVALID'; end if;
  if exists (select 1 from public.activities where bg_norm = public.norm_name(p_bg_name) and status = 'ACTIVE') then
    raise exception 'ACTIVE_ACTIVITY_EXISTS';
  end if;
  if p_jetty_id is not null then
    select code into v_jetty_code from public.jetties where id = p_jetty_id;
    if not found then raise exception 'JETTY_INVALID'; end if;
  end if;
  v_local := p_arrival_at at time zone 'Asia/Makassar';
  insert into public.nomination_sequences (buyer_id, year, month, last_number)
  values (p_buyer_id, extract(year from v_local)::int, extract(month from v_local)::int, 1)
  on conflict (buyer_id, year, month) do update set last_number = public.nomination_sequences.last_number + 1
  returning last_number into v_n;
  v_m := regexp_match(coalesce(p_berthing_code, ''), '^\s*[A-Za-z]+\s*-\s*(\d{1,2})\s*-\s*(\d+)');
  insert into public.activities (reference_code, nomination_number, buyer_id, bg_name, tb_name, arrival_at,
    arrival_jetty_id, current_jetty_id, berthing_code, berthing_month, berthing_sequence, created_by)
  values (
    'JF-' || v_buyer.code || '-' || coalesce(v_jetty_code, 'JX') || '-' || to_char(v_local, 'YYYYMMDD') || '-' || lpad(v_n::text, 4, '0'),
    'NOM-' || v_buyer.code || '-' || to_char(v_local, 'YYYYMM') || '-' || lpad(v_n::text, 3, '0'),
    p_buyer_id, trim(p_bg_name), nullif(trim(coalesce(p_tb_name, '')), ''), p_arrival_at,
    p_jetty_id, p_jetty_id, nullif(trim(coalesce(p_berthing_code, '')), ''),
    case when v_m is not null then v_m[1]::int end, case when v_m is not null then v_m[2]::int end, v_uid)
  returning id into v_id;
  insert into public.activity_events (activity_id, event_type, occurred_at, source_text, message_id, source, created_by)
  values (v_id, 'ARV', p_arrival_at, p_source_text, p_message_id, case when p_source = 'AI' then 'AI' else 'MANUAL' end, v_uid);
  if p_jetty_id is not null then
    insert into public.activity_jetty_history (activity_id, jetty_id, moved_at, message_id, created_by)
    values (v_id, p_jetty_id, p_arrival_at, p_message_id, v_uid);
  end if;
  if p_message_id is not null then
    insert into public.activity_message_links (activity_id, message_id) values (v_id, p_message_id) on conflict do nothing;
  end if;
  return v_id;
end $$;

create or replace function public.fill_activity_gaps(p_activity_id uuid, p_tb_name text, p_berthing_code text)
returns void language plpgsql security definer set search_path = public as $$
declare v_m text[];
begin
  if auth.uid() is null or not public.is_operator(auth.uid()) then raise exception 'FORBIDDEN'; end if;
  v_m := regexp_match(coalesce(p_berthing_code, ''), '^\s*[A-Za-z]+\s*-\s*(\d{1,2})\s*-\s*(\d+)');
  update public.activities set
    tb_name = coalesce(tb_name, nullif(trim(coalesce(p_tb_name, '')), '')),
    berthing_month = case when berthing_code is null and v_m is not null then v_m[1]::int else berthing_month end,
    berthing_sequence = case when berthing_code is null and v_m is not null then v_m[2]::int else berthing_sequence end,
    berthing_code = coalesce(berthing_code, nullif(trim(coalesce(p_berthing_code, '')), '')),
    updated_at = now()
  where id = p_activity_id
    and ((tb_name is null and nullif(trim(coalesce(p_tb_name, '')), '') is not null)
      or (berthing_code is null and nullif(trim(coalesce(p_berthing_code, '')), '') is not null));
end $$;

create or replace function public.record_jetty_move(p_activity_id uuid, p_jetty_id uuid, p_moved_at timestamptz, p_message_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_current uuid;
begin
  if auth.uid() is null or not public.is_operator(auth.uid()) then raise exception 'FORBIDDEN'; end if;
  select current_jetty_id into v_current from public.activities where id = p_activity_id for update;
  if not found then raise exception 'ACTIVITY_NOT_FOUND'; end if;
  if v_current is not distinct from p_jetty_id then return false; end if;
  insert into public.activity_jetty_history (activity_id, jetty_id, moved_at, message_id, created_by)
  values (p_activity_id, p_jetty_id, coalesce(p_moved_at, now()), p_message_id, auth.uid());
  update public.activities set current_jetty_id = p_jetty_id,
    arrival_jetty_id = coalesce(arrival_jetty_id, p_jetty_id), updated_at = now() where id = p_activity_id;
  return true;
end $$;

create or replace function public.save_cargo(p_activity_id uuid, p_cob_raw text, p_message_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_version integer;
begin
  if auth.uid() is null or not public.is_operator(auth.uid()) then raise exception 'FORBIDDEN'; end if;
  perform 1 from public.activities where id = p_activity_id for update;
  if not found then raise exception 'ACTIVITY_NOT_FOUND'; end if;
  select coalesce(max(version), 0) + 1 into v_version from public.activity_cargo_data where activity_id = p_activity_id;
  update public.activity_cargo_data set is_current = false where activity_id = p_activity_id and is_current;
  insert into public.activity_cargo_data (activity_id, cob_raw, version, message_id, created_by)
  values (p_activity_id, p_cob_raw, v_version, p_message_id, auth.uid());
end $$;

create or replace function public.save_draft_survey(p_activity_id uuid, p_fwd text, p_md text, p_aft text, p_message_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_version integer;
begin
  if auth.uid() is null or not public.is_operator(auth.uid()) then raise exception 'FORBIDDEN'; end if;
  perform 1 from public.activities where id = p_activity_id for update;
  if not found then raise exception 'ACTIVITY_NOT_FOUND'; end if;
  select coalesce(max(version), 0) + 1 into v_version from public.activity_draft_surveys where activity_id = p_activity_id;
  update public.activity_draft_surveys set is_current = false where activity_id = p_activity_id and is_current;
  insert into public.activity_draft_surveys (activity_id, fwd_raw, md_raw, aft_raw, version, message_id, created_by)
  values (p_activity_id, p_fwd, p_md, p_aft, v_version, p_message_id, auth.uid());
end $$;

revoke execute on function public.create_activity(uuid, text, text, timestamptz, uuid, text, uuid, text, text) from public, anon;
revoke execute on function public.fill_activity_gaps(uuid, text, text) from public, anon;
revoke execute on function public.record_jetty_move(uuid, uuid, timestamptz, uuid) from public, anon;
revoke execute on function public.save_cargo(uuid, text, uuid) from public, anon;
revoke execute on function public.save_draft_survey(uuid, text, text, text, uuid) from public, anon;
grant execute on function public.create_activity(uuid, text, text, timestamptz, uuid, text, uuid, text, text) to authenticated, service_role;
grant execute on function public.fill_activity_gaps(uuid, text, text) to authenticated, service_role;
grant execute on function public.record_jetty_move(uuid, uuid, timestamptz, uuid) to authenticated, service_role;
grant execute on function public.save_cargo(uuid, text, uuid) to authenticated, service_role;
grant execute on function public.save_draft_survey(uuid, text, text, text, uuid) to authenticated, service_role;

-- ---------- audit
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.audit_logs (table_name, row_id, action, new_data, actor_id) values (tg_table_name, new.id::text, tg_op, to_jsonb(new), auth.uid());
    return new;
  elsif tg_op = 'UPDATE' then
    if to_jsonb(old) is distinct from to_jsonb(new) then
      insert into public.audit_logs (table_name, row_id, action, old_data, new_data, actor_id) values (tg_table_name, new.id::text, tg_op, to_jsonb(old), to_jsonb(new), auth.uid());
    end if;
    return new;
  else
    insert into public.audit_logs (table_name, row_id, action, old_data, actor_id) values (tg_table_name, old.id::text, tg_op, to_jsonb(old), auth.uid());
    return old;
  end if;
end $$;
revoke execute on function public.audit_row() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.protect_last_admin() from public, anon, authenticated;

create trigger audit_activities after insert or update or delete on public.activities for each row execute function public.audit_row();
create trigger audit_activity_events after insert or update or delete on public.activity_events for each row execute function public.audit_row();
create trigger audit_activity_jetty_history after insert or update or delete on public.activity_jetty_history for each row execute function public.audit_row();
create trigger audit_activity_cargo_data after insert or update or delete on public.activity_cargo_data for each row execute function public.audit_row();
create trigger audit_activity_draft_surveys after insert or update or delete on public.activity_draft_surveys for each row execute function public.audit_row();
create trigger audit_planned_arrivals after insert or update or delete on public.planned_arrivals for each row execute function public.audit_row();
create trigger audit_review_tasks after insert or update or delete on public.review_tasks for each row execute function public.audit_row();
create trigger audit_buyers after insert or update or delete on public.buyers for each row execute function public.audit_row();
create trigger audit_jetties after insert or update or delete on public.jetties for each row execute function public.audit_row();
create trigger audit_user_roles after insert or update or delete on public.user_roles for each row execute function public.audit_row();
create trigger audit_app_settings after insert or update or delete on public.app_settings for each row execute function public.audit_row();