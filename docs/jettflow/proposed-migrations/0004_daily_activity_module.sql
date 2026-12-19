-- JETTYFLOW 0004 — Daily Activity module (PROPOSED, additive, non-destructive)
-- Applied to the production backend only with the owner's explicit approval (AGENTS.md).
-- Does not drop tables or columns, does not delete or rewrite existing rows, never touches nomination_sequences.
-- Safe to run more than once: every object is created with "if not exists", "or replace", or dropped first.

-- ---------------------------------------------------------------------------
-- 1. activity_events: new columns, new event type HCI_IDS, new source AUTO
-- ---------------------------------------------------------------------------
alter table public.activity_events add column if not exists reason text;
alter table public.activity_events add column if not exists gunung integer;

do $$
declare r record;
begin
  for r in
    select conname from pg_constraint
    where conrelid = 'public.activity_events'::regclass and contype = 'c'
      and (pg_get_constraintdef(oid) like '%event_type%' or pg_get_constraintdef(oid) like '%source%')
  loop
    execute format('alter table public.activity_events drop constraint %I', r.conname);
  end loop;
end $$;
-- Named explicitly as well, so a second run never meets a constraint it is about to add.
alter table public.activity_events drop constraint if exists activity_events_event_type_check;
alter table public.activity_events drop constraint if exists activity_events_source_check;
alter table public.activity_events drop constraint if exists activity_events_reason_gunung_check;

-- CAST_OFF stays allowed only so rows that already exist remain valid; new rows are stored as CSOF.
alter table public.activity_events add constraint activity_events_event_type_check
  check (event_type in ('ARV','AS','HCI_IDS','COMM','STOP_LOADING','CONTINUE_LOADING','COMP','FINAL_DRAFT','CSOF','CAST_OFF'));
alter table public.activity_events add constraint activity_events_source_check
  check (source in ('AI','MANUAL','AUTO'));
alter table public.activity_events add constraint activity_events_reason_gunung_check
  check ((reason is null or event_type = 'STOP_LOADING')
     and (gunung is null or (event_type = 'CONTINUE_LOADING' and gunung between 1 and 99)));

create or replace function public.normalize_event_type() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.event_type = 'CAST_OFF' then new.event_type := 'CSOF'; end if;  -- CSOF and Cast Off are one event
  return new;
end $$;
revoke execute on function public.normalize_event_type() from public, anon, authenticated;
drop trigger if exists normalize_event_type on public.activity_events;
create trigger normalize_event_type before insert on public.activity_events
  for each row execute function public.normalize_event_type();

-- ---------------------------------------------------------------------------
-- 2. Berthing sequence (own counter; per company, year and month; shared by both jetties)
-- ---------------------------------------------------------------------------
create table if not exists public.berthing_sequences (
  buyer_id uuid not null references public.buyers(id),
  year integer not null,
  month integer not null check (month between 1 and 12),
  last_number integer not null default 0 check (last_number >= 0),
  primary key (buyer_id, year, month)
);
alter table public.berthing_sequences enable row level security;
grant select on public.berthing_sequences to authenticated;
grant all on public.berthing_sequences to service_role;
drop policy if exists "berthing read" on public.berthing_sequences;
create policy "berthing read" on public.berthing_sequences for select to authenticated
  using ((select public.has_any_role((select auth.uid()))));

alter table public.activities add column if not exists berthing_year integer;
-- Existing rows keep berthing_year null, so legacy data can never block this index.
create unique index if not exists activities_berthing_unique
  on public.activities (buyer_id, berthing_year, berthing_month, berthing_sequence)
  where berthing_year is not null and berthing_month is not null and berthing_sequence is not null;

-- ---------------------------------------------------------------------------
-- 3. Tighter permissions
-- ---------------------------------------------------------------------------
-- Status, BG name and berthing fields change only through the functions below.
revoke update (bg_name, status, berthing_code, berthing_month, berthing_sequence) on public.activities from authenticated;
-- Events are written only through the functions below (they apply the role rules and the automatic times).
revoke insert, update, delete on public.activity_events from authenticated;

-- Remarks and temperatures: adding follows the activity edit rule; correcting is Administrator/Coordinator only.
drop policy if exists "remarks insert" on public.activity_remarks;
create policy "remarks insert" on public.activity_remarks for insert to authenticated
  with check (public.can_edit_activity(activity_id));
drop policy if exists "temps insert" on public.activity_temperatures;
create policy "temps insert" on public.activity_temperatures for insert to authenticated
  with check (public.can_edit_activity(activity_id));

grant update (occurred_at, line_text, line_order), delete on public.activity_remarks to authenticated;
grant update (label, value_raw), delete on public.activity_temperatures to authenticated;
drop policy if exists "remarks correct" on public.activity_remarks;
create policy "remarks correct" on public.activity_remarks for update to authenticated
  using ((select public.is_reviewer((select auth.uid())))) with check ((select public.is_reviewer((select auth.uid()))));
drop policy if exists "remarks remove" on public.activity_remarks;
create policy "remarks remove" on public.activity_remarks for delete to authenticated
  using ((select public.is_reviewer((select auth.uid()))));
drop policy if exists "temps correct" on public.activity_temperatures;
create policy "temps correct" on public.activity_temperatures for update to authenticated
  using ((select public.is_reviewer((select auth.uid())))) with check ((select public.is_reviewer((select auth.uid()))));
drop policy if exists "temps remove" on public.activity_temperatures;
create policy "temps remove" on public.activity_temperatures for delete to authenticated
  using ((select public.is_reviewer((select auth.uid()))));

drop trigger if exists audit_activity_remarks on public.activity_remarks;
create trigger audit_activity_remarks after insert or update or delete on public.activity_remarks
  for each row execute function public.audit_row();
drop trigger if exists audit_activity_temperatures on public.activity_temperatures;
create trigger audit_activity_temperatures after insert or update or delete on public.activity_temperatures
  for each row execute function public.audit_row();

-- ---------------------------------------------------------------------------
-- 4. Functions
-- ---------------------------------------------------------------------------
-- Shared checks for event writes: caller, activity lock, edit right, closed activity.
create or replace function public._lock_activity_for_event(p_activity_id uuid) returns public.activities
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_act public.activities%rowtype;
begin
  if v_uid is null or not public.is_operator(v_uid) then raise exception 'FORBIDDEN'; end if;
  select * into v_act from public.activities where id = p_activity_id for update;
  if not found then raise exception 'ACTIVITY_NOT_FOUND'; end if;
  if not public.can_edit_activity(p_activity_id) then raise exception 'FORBIDDEN'; end if;
  if v_act.status <> 'ACTIVE' and not public.is_reviewer(v_uid) then raise exception 'ACTIVITY_CLOSED'; end if;
  return v_act;
end $$;
revoke execute on function public._lock_activity_for_event(uuid) from public, anon, authenticated;

create or replace function public.add_activity_event(
  p_activity_id uuid, p_event_type text, p_occurred_at timestamptz,
  p_reason text default null, p_gunung integer default null, p_source_text text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_act public.activities%rowtype;
  v_type text := upper(trim(coalesce(p_event_type, '')));
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_gunung integer := p_gunung;
  v_id uuid;
  v_local timestamp; v_year integer; v_month integer; v_n integer; v_existing integer; v_code text;
begin
  v_act := public._lock_activity_for_event(p_activity_id);
  if v_type = 'CAST_OFF' then v_type := 'CSOF'; end if;
  if v_type not in ('AS','HCI_IDS','COMM','STOP_LOADING','CONTINUE_LOADING','COMP','FINAL_DRAFT','CSOF') then
    raise exception 'EVENT_TYPE_INVALID';
  end if;
  if p_occurred_at is null then raise exception 'TIME_REQUIRED'; end if;
  if v_type = 'STOP_LOADING' and v_reason is null then raise exception 'REASON_REQUIRED'; end if;
  if v_type <> 'STOP_LOADING' then v_reason := null; end if;
  if v_type = 'CONTINUE_LOADING' and (v_gunung is null or v_gunung < 1 or v_gunung > 99) then raise exception 'GUNUNG_REQUIRED'; end if;
  if v_type <> 'CONTINUE_LOADING' then v_gunung := null; end if;
  if v_type in ('AS','HCI_IDS','COMM','COMP','FINAL_DRAFT','CSOF') and exists (
    select 1 from public.activity_events
    where activity_id = p_activity_id and (event_type = v_type or (v_type = 'CSOF' and event_type = 'CAST_OFF'))
  ) then raise exception 'EVENT_EXISTS'; end if;

  if v_type = 'AS' and v_act.berthing_code is null then
    -- First Alongside: allocate the berthing number inside this transaction.
    v_local := p_occurred_at at time zone 'Asia/Makassar';
    v_year := extract(year from v_local)::int;
    v_month := extract(month from v_local)::int;
    select code into v_code from public.buyers where id = v_act.buyer_id;
    perform pg_advisory_xact_lock(hashtextextended('berthing:' || v_act.buyer_id::text || ':' || v_year || ':' || v_month, 0));
    -- Verify existing records first: never hand out a number at or below one already in use.
    select coalesce(max(berthing_sequence), 0) into v_existing from public.activities
    where buyer_id = v_act.buyer_id and berthing_month = v_month
      and coalesce(berthing_year, extract(year from arrival_at at time zone 'Asia/Makassar')::int) = v_year;
    insert into public.berthing_sequences (buyer_id, year, month, last_number)
    values (v_act.buyer_id, v_year, v_month, v_existing + 1)
    on conflict (buyer_id, year, month) do update
      set last_number = greatest(public.berthing_sequences.last_number, v_existing) + 1
    returning last_number into v_n;
    update public.activities set
      berthing_code = v_code || '-' || lpad(v_month::text, 2, '0') || '-' || lpad(v_n::text, 2, '0'),
      berthing_year = v_year, berthing_month = v_month, berthing_sequence = v_n, updated_at = now()
    where id = p_activity_id;
  end if;

  insert into public.activity_events (activity_id, event_type, occurred_at, source_text, source, reason, gunung, created_by)
  values (p_activity_id, v_type, p_occurred_at, nullif(trim(coalesce(p_source_text, '')), ''), 'MANUAL', v_reason, v_gunung, v_uid)
  returning id into v_id;

  if v_type = 'AS' then
    -- HCI & IDS = A/S + 5 minutes; Commenced Loading = A/S + 10 minutes (only when not already recorded).
    insert into public.activity_events (activity_id, event_type, occurred_at, source, created_by)
    select p_activity_id, 'HCI_IDS', p_occurred_at + interval '5 minutes', 'AUTO', v_uid
    where not exists (select 1 from public.activity_events where activity_id = p_activity_id and event_type = 'HCI_IDS');
    insert into public.activity_events (activity_id, event_type, occurred_at, source, created_by)
    select p_activity_id, 'COMM', p_occurred_at + interval '10 minutes', 'AUTO', v_uid
    where not exists (select 1 from public.activity_events where activity_id = p_activity_id and event_type = 'COMM');
  end if;
  update public.activities set updated_at = now() where id = p_activity_id;
  return v_id;
end $$;

create or replace function public.update_activity_event(
  p_event_id uuid, p_occurred_at timestamptz,
  p_reason text default null, p_gunung integer default null, p_source_text text default null
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_ev public.activity_events%rowtype;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_delta interval;
begin
  select * into v_ev from public.activity_events where id = p_event_id;
  if not found then raise exception 'EVENT_NOT_FOUND'; end if;
  perform public._lock_activity_for_event(v_ev.activity_id);
  select * into v_ev from public.activity_events where id = p_event_id;
  if v_ev.event_type = 'ARV' then raise exception 'USE_CORRECTION'; end if;
  if p_occurred_at is null then raise exception 'TIME_REQUIRED'; end if;
  if v_ev.event_type = 'STOP_LOADING' and v_reason is null then raise exception 'REASON_REQUIRED'; end if;
  if v_ev.event_type = 'CONTINUE_LOADING' and (p_gunung is null or p_gunung < 1 or p_gunung > 99) then raise exception 'GUNUNG_REQUIRED'; end if;
  v_delta := p_occurred_at - v_ev.occurred_at;
  update public.activity_events set
    occurred_at = p_occurred_at,
    reason = case when v_ev.event_type = 'STOP_LOADING' then v_reason end,
    gunung = case when v_ev.event_type = 'CONTINUE_LOADING' then p_gunung end,
    source_text = nullif(trim(coalesce(p_source_text, '')), ''),
    source = case when v_ev.source = 'AUTO' and v_delta <> interval '0' then 'MANUAL' else v_ev.source end
  where id = p_event_id;
  if v_ev.event_type = 'AS' and v_delta <> interval '0' then
    -- Automatic HCI & IDS / Commenced Loading follow the corrected Alongside time; hand-edited ones stay as they are.
    update public.activity_events set occurred_at = occurred_at + v_delta
    where activity_id = v_ev.activity_id and event_type in ('HCI_IDS','COMM') and source = 'AUTO';
  end if;
  update public.activities set updated_at = now() where id = v_ev.activity_id;
end $$;

create or replace function public.delete_activity_event(p_event_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_ev public.activity_events%rowtype;
begin
  select * into v_ev from public.activity_events where id = p_event_id;
  if not found then raise exception 'EVENT_NOT_FOUND'; end if;
  perform public._lock_activity_for_event(v_ev.activity_id);
  -- ARV is the start of the record and A/S owns the allocated berthing number: neither can be deleted.
  if v_ev.event_type in ('ARV','AS') then raise exception 'EVENT_PROTECTED'; end if;
  delete from public.activity_events where id = p_event_id;
  update public.activities set updated_at = now() where id = v_ev.activity_id;
end $$;

create or replace function public.set_activity_status(p_activity_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_old text;
begin
  if v_uid is null or not public.is_reviewer(v_uid) then raise exception 'FORBIDDEN'; end if;
  if p_status not in ('ACTIVE','COMPLETED','CANCELLED') then raise exception 'STATUS_INVALID'; end if;
  select status into v_old from public.activities where id = p_activity_id for update;
  if not found then raise exception 'ACTIVITY_NOT_FOUND'; end if;
  if v_old = p_status then raise exception 'STATUS_UNCHANGED'; end if;
  if p_status = 'ACTIVE' then
    if not public.has_role(v_uid, 'admin') then raise exception 'FORBIDDEN'; end if;  -- only the Administrator reopens
    if exists (select 1 from public.activities a join public.activities b on b.bg_norm = a.bg_norm and b.status = 'ACTIVE' and b.id <> a.id
               where a.id = p_activity_id) then raise exception 'ACTIVE_ACTIVITY_EXISTS'; end if;
  elsif v_old <> 'ACTIVE' then
    raise exception 'STATUS_TRANSITION_INVALID';
  end if;
  update public.activities set status = p_status, updated_at = now() where id = p_activity_id;
end $$;

create or replace function public.correct_activity(p_activity_id uuid, p_bg_name text, p_arrival_at timestamptz, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_act public.activities%rowtype; v_bg text := trim(coalesce(p_bg_name, ''));
begin
  if v_uid is null or not public.is_reviewer(v_uid) then raise exception 'FORBIDDEN'; end if;
  if nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'CORRECTION_REASON_REQUIRED'; end if;
  if public.norm_name(v_bg) is null then raise exception 'BG_REQUIRED'; end if;
  if p_arrival_at is null then raise exception 'ARRIVAL_REQUIRED'; end if;
  select * into v_act from public.activities where id = p_activity_id for update;
  if not found then raise exception 'ACTIVITY_NOT_FOUND'; end if;
  if v_act.bg_name = v_bg and v_act.arrival_at = p_arrival_at then raise exception 'NOTHING_TO_CORRECT'; end if;
  if v_act.status = 'ACTIVE' and public.norm_name(v_bg) is distinct from v_act.bg_norm and exists (
    select 1 from public.activities where bg_norm = public.norm_name(v_bg) and status = 'ACTIVE' and id <> p_activity_id
  ) then raise exception 'ACTIVE_ACTIVITY_EXISTS'; end if;
  -- Activity fields and the ARV event change together, in one transaction.
  update public.activities set bg_name = v_bg, arrival_at = p_arrival_at, updated_at = now() where id = p_activity_id;
  update public.activity_events set occurred_at = p_arrival_at where activity_id = p_activity_id and event_type = 'ARV';
  insert into public.audit_logs (table_name, row_id, action, old_data, new_data, actor_id)
  values ('activities', p_activity_id::text, 'CORRECTION',
          jsonb_build_object('bg_name', v_act.bg_name, 'arrival_at', v_act.arrival_at),
          jsonb_build_object('bg_name', v_bg, 'arrival_at', p_arrival_at, 'reason', trim(p_reason)), v_uid);
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'add_activity_event(uuid, text, timestamptz, text, integer, text)',
    'update_activity_event(uuid, timestamptz, text, integer, text)',
    'delete_activity_event(uuid)',
    'set_activity_status(uuid, text)',
    'correct_activity(uuid, text, timestamptz, text)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;
