-- JETTYFLOW proposed migration 0013: event time rules + HCI & IDS chronology + AUTO events (P4-4, P4-4a).
-- Applies after 0010 (0009-0010 and 0012 as on Preview; works with or without 0011).
--
-- Owner decisions (23/24-12-2026):
--   P4-4  HCI & IDS is ONE combined event (HCI_IDS) with ONE time; order A/S -> HCI & IDS -> COMM.
--   Time rule (all events ARV..CSOF, Berau time WITA): A/S is always rounded UP to a multiple of 5 minutes
--         (21:54 -> 21:55, 21:56 -> 22:00); every other event is rounded to the NEAREST multiple of 5 minutes
--         (21:52 -> 21:50, 21:53 -> 21:55). Seconds are dropped first. The time as reported is kept separately
--         (activity_events.source_occurred_at); the message itself and its receive time are never changed.
--   AUTO  A recorded A/S creates HCI & IDS = A/S + 5 and COMM = A/S + 10 (source AUTO). When a WhatsApp message
--         later reports the actual time, that same row takes the actual time (source AI, message linked; no
--         second row). An actual time equal to the AUTO time changes nothing.
--   P4-4a Correcting A/S re-rounds it and recalculates HCI & IDS / COMM that are still AUTO. Events entered by
--         hand or replaced by a message are never moved. The correction is allowed as long as the resulting
--         chronology is valid; otherwise it is refused as a whole (AS_KOREKSI_KONFLIK) and nothing changes.
--
-- Changes:
--   1. activity_events.source_occurred_at (new, nullable): the time as reported or typed, before rounding.
--   2. _jf_round_time(type, time): the rounding rule. A BEFORE trigger applies it to every new or changed event
--      time (last guard); a time that is not changed (older data) is left as stored.
--   3. _check_hci_chronology(activity): HCI & IDS needs a recorded A/S, a later time than A/S and an earlier time
--      than COMM; at most one; AUTO HCI & IDS / COMM must equal A/S + 5 / + 10. Run by add/update_activity_event
--      and _record_reported_event, and again at commit by a deferred constraint trigger for any other writer.
--   4. add_activity_event, update_activity_event, create_activity, correct_activity: round the time and keep the
--      reported one; A/S correction as above.
--   5. _record_reported_event: a time read from a message (intake and Review Queue approval) replaces an AUTO
--      HCI & IDS / COMM, or is recorded through add_activity_event.
--   6. Message intake (_apply_extraction_item_unguarded, _apply_extraction_item, _apply_message_extraction_core)
--      and resolve_review_task: compare rounded times, use _record_reported_event, give chronology refusals their
--      own Review reason, record ARV and A/S before the other readings of one message.
-- Function bodies are copied from the definitions in place on Preview before this migration (identical to the
-- 0000/0004/0005/0006/0008/0010 files); only the parts marked "0013" are new. No RLS policy, role or grant changes.
-- Rollback: 0013_hci_ids_chronology_down.sql. Re-runnable.
begin;

-- ---------------------------------------------------------------------------
-- 0. Preconditions
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public._apply_extraction_item_unguarded(public.incoming_messages, timestamptz, integer, jsonb)') is null then
    raise exception '0013 needs migration 0008 (reading guard)';
  end if;
  if to_regprocedure('public._apply_message_extraction_core(uuid, text, jsonb)') is null then
    raise exception '0013 needs migration 0010 (message result privacy)';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Reported time and the rounding rule
-- ---------------------------------------------------------------------------
alter table public.activity_events add column if not exists source_occurred_at timestamptz;
comment on column public.activity_events.source_occurred_at is
  'Time as reported in the message or typed, before the 5-minute rounding (0013). Null for AUTO events and older rows.';

-- A/S: up to the next multiple of 5 minutes. Other events: nearest multiple of 5 minutes (x:x3 and x:x4 up,
-- x:x1 and x:x2 down). Seconds are dropped first. Berau time is UTC+8, so the 5-minute steps are the same in UTC.
create or replace function public._jf_round_time(p_event_type text, p_at timestamptz) returns timestamptz
language sql immutable parallel safe set search_path = public as $$
  select case
    when p_at is null then null
    when upper(trim(coalesce(p_event_type, ''))) = 'AS'
      then to_timestamp(ceil(floor(extract(epoch from p_at) / 60) / 5) * 300)
    else to_timestamp(floor((floor(extract(epoch from p_at) / 60) + 2) / 5) * 300)
  end
$$;

create or replace function public._trg_round_event_time() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.occurred_at is not distinct from old.occurred_at
     and new.event_type is not distinct from old.event_type then
    return new;  -- an unchanged time stays as stored, also an older one that is not on a 5-minute step
  end if;
  new.occurred_at := public._jf_round_time(new.event_type, new.occurred_at);
  return new;
end $$;
drop trigger if exists activity_events_round_time on public.activity_events;
create trigger activity_events_round_time
  before insert or update of occurred_at, event_type on public.activity_events
  for each row execute function public._trg_round_event_time();

-- ---------------------------------------------------------------------------
-- 2. The chronology check
-- ---------------------------------------------------------------------------
create or replace function public._hci_chronology_note(p_activity_id uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when p_activity_id is null then null
    when not exists (select 1 from public.activity_events where activity_id = p_activity_id and event_type = 'AS')
      then 'A/S belum tercatat untuk aktivitas ini'
    else 'Tersimpan: ' || (
      select string_agg(case event_type when 'AS' then 'A/S' when 'HCI_IDS' then 'HCI & IDS' else 'COMM' end || ' '
               || to_char(occurred_at at time zone 'Asia/Makassar', 'DD-MM-YYYY HH24:MI')
               || case source when 'AUTO' then ' (otomatis)' when 'AI' then ' (dari pesan)' else ' (manual)' end,
               ', ' order by occurred_at, event_type)
      from public.activity_events where activity_id = p_activity_id and event_type in ('AS', 'HCI_IDS', 'COMM'))
  end
$$;

create or replace function public._check_hci_chronology(p_activity_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_as timestamptz;
  v_hci public.activity_events%rowtype;
  v_comm public.activity_events%rowtype;
  v_n integer;
  f text := 'DD-MM-YYYY HH24:MI';
begin
  select count(*) into v_n from public.activity_events where activity_id = p_activity_id and event_type = 'HCI_IDS';
  if v_n > 1 then raise exception 'EVENT_EXISTS' using detail = 'HCI & IDS lebih dari satu dalam satu aktivitas'; end if;
  select occurred_at into v_as from public.activity_events
  where activity_id = p_activity_id and event_type = 'AS' order by occurred_at limit 1;
  select * into v_hci from public.activity_events where activity_id = p_activity_id and event_type = 'HCI_IDS';
  select * into v_comm from public.activity_events
  where activity_id = p_activity_id and event_type = 'COMM' order by occurred_at limit 1;

  if v_hci.id is not null then
    if v_as is null then
      raise exception 'HCI_IDS_SEBELUM_AS' using detail = 'A/S belum tercatat';
    end if;
    if v_hci.occurred_at <= v_as then
      raise exception 'HCI_IDS_SEBELUM_AS' using detail = format('HCI & IDS %s (%s), A/S %s',
        to_char(v_hci.occurred_at at time zone 'Asia/Makassar', f), public._jf_source_word(v_hci.source),
        to_char(v_as at time zone 'Asia/Makassar', f));
    end if;
    if v_comm.id is not null and v_comm.occurred_at <= v_hci.occurred_at then
      raise exception 'HCI_IDS_SESUDAH_COMM' using detail = format('HCI & IDS %s (%s), COMM %s (%s)',
        to_char(v_hci.occurred_at at time zone 'Asia/Makassar', f), public._jf_source_word(v_hci.source),
        to_char(v_comm.occurred_at at time zone 'Asia/Makassar', f), public._jf_source_word(v_comm.source));
    end if;
    if v_hci.source = 'AUTO' and v_hci.occurred_at <> v_as + interval '5 minutes' then
      raise exception 'AUTO_TIDAK_SESUAI_AS' using detail = 'HCI & IDS otomatis harus A/S + 5 menit';
    end if;
  end if;
  if v_comm.id is not null and v_comm.source = 'AUTO'
     and (v_as is null or v_comm.occurred_at <> v_as + interval '10 minutes') then
    raise exception 'AUTO_TIDAK_SESUAI_AS' using detail = 'COMM otomatis harus A/S + 10 menit';
  end if;
end $$;

create or replace function public._jf_source_word(p_source text) returns text
language sql immutable set search_path = public as $$
  select case p_source when 'AUTO' then 'otomatis' when 'AI' then 'dari pesan' else 'manual' end
$$;

-- Last guard for any other writer: checked again when the transaction commits.
create or replace function public._trg_hci_chronology() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public._check_hci_chronology(new.activity_id);
  return null;
end $$;
drop trigger if exists activity_events_hci_chronology on public.activity_events;
create constraint trigger activity_events_hci_chronology
  after insert or update of occurred_at, event_type, activity_id on public.activity_events
  deferrable initially deferred
  for each row when (new.event_type in ('AS', 'HCI_IDS', 'COMM'))
  execute function public._trg_hci_chronology();

-- ---------------------------------------------------------------------------
-- 3. Recording and correcting events (0004 / 0000 bodies + the 0013 parts)
-- ---------------------------------------------------------------------------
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
  v_reported timestamptz := p_occurred_at;  -- 0013
begin
  v_act := public._lock_activity_for_event(p_activity_id);
  if v_type = 'CAST_OFF' then v_type := 'CSOF'; end if;
  if v_type not in ('AS','HCI_IDS','COMM','STOP_LOADING','CONTINUE_LOADING','COMP','FINAL_DRAFT','CSOF') then
    raise exception 'EVENT_TYPE_INVALID';
  end if;
  if p_occurred_at is null then raise exception 'TIME_REQUIRED'; end if;
  -- 0013: A/S is rounded up, every other event to the nearest 5 minutes; the berthing number and the AUTO
  -- HCI & IDS / COMM below use the rounded time. The reported time is kept in source_occurred_at.
  p_occurred_at := public._jf_round_time(v_type, p_occurred_at);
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

  insert into public.activity_events (activity_id, event_type, occurred_at, source_text, source, reason, gunung, created_by, source_occurred_at)
  values (p_activity_id, v_type, p_occurred_at, nullif(trim(coalesce(p_source_text, '')), ''), 'MANUAL', v_reason, v_gunung, v_uid, v_reported)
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
  -- 0013 (P4-4, BR-T-11): HCI & IDS only after A/S and before COMM. A refusal undoes this whole call,
  -- including a berthing number handed out above.
  perform public._check_hci_chronology(p_activity_id);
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
  v_reported timestamptz;  -- 0013
  v_err text; v_detail text;  -- 0013
begin
  select * into v_ev from public.activity_events where id = p_event_id;
  if not found then raise exception 'EVENT_NOT_FOUND'; end if;
  perform public._lock_activity_for_event(v_ev.activity_id);
  select * into v_ev from public.activity_events where id = p_event_id;
  if v_ev.event_type = 'ARV' then raise exception 'USE_CORRECTION'; end if;
  if p_occurred_at is null then raise exception 'TIME_REQUIRED'; end if;
  if v_ev.event_type = 'STOP_LOADING' and v_reason is null then raise exception 'REASON_REQUIRED'; end if;
  if v_ev.event_type = 'CONTINUE_LOADING' and (p_gunung is null or p_gunung < 1 or p_gunung > 99) then raise exception 'GUNUNG_REQUIRED'; end if;
  -- 0013: a changed time is rounded (A/S up, others to the nearest 5 minutes) and the typed time is kept.
  -- A time that is not changed stays as stored.
  if p_occurred_at is distinct from v_ev.occurred_at then
    v_reported := p_occurred_at;
    p_occurred_at := public._jf_round_time(v_ev.event_type, p_occurred_at);
  end if;
  v_delta := p_occurred_at - v_ev.occurred_at;
  update public.activity_events set
    occurred_at = p_occurred_at,
    reason = case when v_ev.event_type = 'STOP_LOADING' then v_reason end,
    gunung = case when v_ev.event_type = 'CONTINUE_LOADING' then p_gunung end,
    source_text = nullif(trim(coalesce(p_source_text, '')), ''),
    source = case when v_ev.source = 'AUTO' and v_delta <> interval '0' then 'MANUAL' else v_ev.source end,
    source_occurred_at = case when v_delta <> interval '0' then v_reported else v_ev.source_occurred_at end
  where id = p_event_id;
  if v_ev.event_type = 'AS' and v_delta <> interval '0' then
    -- 0013 (P4-4a): HCI & IDS / COMM that are still AUTO are recalculated from the corrected A/S (same rows,
    -- same ids, source stays AUTO). Hand-entered or message-reported ones stay as they are. The correction
    -- is allowed when the resulting chronology is valid; otherwise the whole call is refused.
    update public.activity_events
    set occurred_at = p_occurred_at + case event_type when 'HCI_IDS' then interval '5 minutes' else interval '10 minutes' end
    where activity_id = v_ev.activity_id and event_type in ('HCI_IDS','COMM') and source = 'AUTO';
    begin
      perform public._check_hci_chronology(v_ev.activity_id);
    exception when others then
      get stacked diagnostics v_err = message_text, v_detail = pg_exception_detail;
      raise exception 'AS_KOREKSI_KONFLIK'
        using detail = coalesce(nullif(v_detail, ''), v_err) || '; ' || public._hci_chronology_note(v_ev.activity_id),
              hint = 'Urutan A/S, HCI & IDS, COMM menjadi salah. Periksa jam A/S, atau ubah kejadian manual/dari pesan itu lebih dulu.';
    end;
  else
    perform public._check_hci_chronology(v_ev.activity_id);
  end if;
  update public.activities set updated_at = now() where id = v_ev.activity_id;
end $$;

CREATE OR REPLACE FUNCTION public.create_activity(p_buyer_id uuid, p_bg_name text, p_tb_name text, p_arrival_at timestamp with time zone, p_jetty_id uuid, p_berthing_code text, p_message_id uuid, p_source text, p_source_text text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_buyer public.buyers%rowtype;
  v_jetty_code text;
  v_local timestamp;
  v_n integer;
  v_id uuid;
  v_m text[];
  v_reported timestamptz := p_arrival_at;  -- 0013
begin
  -- 0013: the arrival time is rounded to the nearest 5 minutes before anything uses it (reference date,
  -- nomination month, ARV event, jetty history); the reported time is kept on the ARV event.
  p_arrival_at := public._jf_round_time('ARV', p_arrival_at);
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
  insert into public.activity_events (activity_id, event_type, occurred_at, source_text, message_id, source, created_by, source_occurred_at)
  values (v_id, 'ARV', p_arrival_at, p_source_text, p_message_id, case when p_source = 'AI' then 'AI' else 'MANUAL' end, v_uid, v_reported);
  if p_jetty_id is not null then
    insert into public.activity_jetty_history (activity_id, jetty_id, moved_at, message_id, created_by)
    values (v_id, p_jetty_id, p_arrival_at, p_message_id, v_uid);
  end if;
  if p_message_id is not null then
    insert into public.activity_message_links (activity_id, message_id) values (v_id, p_message_id) on conflict do nothing;
  end if;
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.correct_activity(p_activity_id uuid, p_bg_name text, p_arrival_at timestamp with time zone, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_uid uuid := auth.uid(); v_act public.activities%rowtype; v_bg text := trim(coalesce(p_bg_name, ''));
  v_reported timestamptz := p_arrival_at;  -- 0013
begin
  p_arrival_at := public._jf_round_time('ARV', p_arrival_at);  -- 0013: nearest 5 minutes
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
  update public.activity_events set occurred_at = p_arrival_at,
    source_occurred_at = case when occurred_at is distinct from p_arrival_at then v_reported else source_occurred_at end  -- 0013
  where activity_id = p_activity_id and event_type = 'ARV';
  insert into public.audit_logs (table_name, row_id, action, old_data, new_data, actor_id)
  values ('activities', p_activity_id::text, 'CORRECTION',
          jsonb_build_object('bg_name', v_act.bg_name, 'arrival_at', v_act.arrival_at),
          jsonb_build_object('bg_name', v_bg, 'arrival_at', p_arrival_at, 'reported_arrival_at', v_reported, 'reason', trim(p_reason)), v_uid);
end $function$;

-- ---------------------------------------------------------------------------
-- 4. A time read from a message (intake and Review Queue approval)
-- ---------------------------------------------------------------------------
-- An AUTO HCI & IDS / COMM is replaced in place by the reported time (same row and id; source AI; message
-- linked; reported time kept; the audit trail records the change). The same time as the AUTO one changes neither
-- time nor source; a different time after such a confirmation is a conflict (EVENT_EXISTS -> Review). Anything
-- else is recorded through add_activity_event, which raises EVENT_EXISTS and the other errors.
create or replace function public._record_reported_event(
  p_activity_id uuid, p_event_type text, p_occurred_at timestamptz,
  p_reason text, p_gunung integer, p_source_text text, p_message_id uuid
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_type text := upper(trim(coalesce(p_event_type, '')));
  v_at timestamptz;
  v_auto public.activity_events%rowtype;
  v_id uuid;
begin
  if v_type = 'CAST_OFF' then v_type := 'CSOF'; end if;
  if v_type in ('HCI_IDS', 'COMM') and p_occurred_at is not null then
    perform public._lock_activity_for_event(p_activity_id);
    select * into v_auto from public.activity_events
    where activity_id = p_activity_id and event_type = v_type and source = 'AUTO' order by occurred_at limit 1;
    if found then
      v_at := public._jf_round_time(v_type, p_occurred_at);
      if v_auto.occurred_at = v_at then
        -- The same time: time, source and rows stay as they are. Only the report is noted on the row (reported
        -- time and message), so a later report with another time is a conflict for a person, not a silent change.
        if v_auto.message_id is null then
          update public.activity_events set message_id = p_message_id, source_occurred_at = p_occurred_at where id = v_auto.id;
        end if;
        return jsonb_build_object('event_id', v_auto.id, 'outcome', 'SAME_AS_AUTO', 'occurred_at', v_at);
      end if;
      if v_auto.message_id is not null then
        raise exception 'EVENT_EXISTS' using detail = 'Waktu otomatis ini sudah dikonfirmasi oleh pesan lain';
      end if;
      update public.activity_events set
        occurred_at = v_at, source = 'AI', message_id = p_message_id,
        source_text = nullif(trim(coalesce(p_source_text, '')), ''), source_occurred_at = p_occurred_at
      where id = v_auto.id;
      perform public._check_hci_chronology(p_activity_id);
      update public.activities set updated_at = now() where id = p_activity_id;
      return jsonb_build_object('event_id', v_auto.id, 'outcome', 'REPLACED_AUTO', 'occurred_at', v_at,
        'auto_at', v_auto.occurred_at);
    end if;
  end if;
  v_id := public.add_activity_event(p_activity_id, v_type, p_occurred_at, p_reason, p_gunung, p_source_text);
  update public.activity_events set source = 'AI', message_id = p_message_id where id = v_id;
  return jsonb_build_object('event_id', v_id, 'outcome', 'ADDED',
    'occurred_at', (select occurred_at from public.activity_events where id = v_id));
end $$;
revoke execute on function public._record_reported_event(uuid, text, timestamptz, text, integer, text, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Message intake and the Review Queue (0005/0008/0010/0006 bodies + the 0013 parts)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._apply_extraction_item_unguarded(p_msg incoming_messages, p_ref timestamp with time zone, p_index integer, p_item jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  v_occ_n timestamptz;  -- 0013: the time as it will be recorded (rounded)
  v_rec jsonb;  -- 0013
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

  -- 0013: what is compared with stored data is the rounded time; v_occ stays the time as reported.
  v_occ_n := public._jf_round_time(v_type, v_occ);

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
    if v_occ is not null and v_type <> 'ARV' and v_occ_n < v_act.arrival_at then
      v_reasons := v_reasons || public._intake_reason('WAKTU_SEBELUM_ARV', to_char(v_occ at time zone 'Asia/Makassar', 'DD-MM-YYYY HH24:MI'));
    end if;
  elsif v_type = 'ARV' and v_buyer_id is null and v_buyer_text is null then
    v_reasons := v_reasons || public._intake_reason('PERUSAHAAN_TIDAK_DISEBUT');
  end if;

  if jsonb_array_length(v_reasons) = 0 then
    if v_type = 'ARV' and v_has_act then
      if v_act.arrival_at in (v_occ, v_occ_n) then
        insert into public.activity_message_links (activity_id, message_id) values (v_act.id, p_msg.id) on conflict do nothing;
        return jsonb_build_object('index', p_index, 'status', 'DUPLICATE', 'event_type', v_type, 'occurred_at', v_act.arrival_at, 'reported_at', v_occ, 'activity_id', v_act.id);
      end if;
      v_reasons := v_reasons || public._intake_reason('KONFLIK_DENGAN_DATA_TERSIMPAN',
        'ARV tersimpan ' || to_char(v_act.arrival_at at time zone 'Asia/Makassar', 'DD-MM-YYYY HH24:MI'));
    elsif v_type = 'ARV' then
      begin
        v_activity_id := public.create_activity(v_buyer_id, v_bg, v_tb, v_occ, v_jetty_id, null, p_msg.id, 'AI', v_evidence);
        return jsonb_build_object('index', p_index, 'status', 'APPLIED', 'event_type', v_type, 'occurred_at', v_occ_n, 'reported_at', v_occ, 'activity_id', v_activity_id);
      exception when others then
        v_reasons := v_reasons || public._intake_reason('ATURAN_MENOLAK', sqlerrm);
      end;
    else
      begin
        -- 0013: an AUTO HCI & IDS / COMM takes the reported time (same row); the same time changes nothing.
        v_rec := public._record_reported_event(v_act.id, v_type, v_occ, v_reason, v_gunung, v_evidence, p_msg.id);
        v_event_id := (v_rec ->> 'event_id')::uuid;
        insert into public.activity_message_links (activity_id, message_id) values (v_act.id, p_msg.id) on conflict do nothing;
        return jsonb_build_object('index', p_index,
          'status', case when v_rec ->> 'outcome' = 'SAME_AS_AUTO' then 'DUPLICATE' else 'APPLIED' end,
          'event_type', v_type, 'occurred_at', v_occ_n, 'reported_at', v_occ, 'activity_id', v_act.id, 'event_id', v_event_id)
          || case when v_rec ->> 'outcome' = 'REPLACED_AUTO' then jsonb_build_object('replaced_auto_at', v_rec -> 'auto_at') else '{}'::jsonb end;
      exception when others then
        v_err := sqlerrm;
        select * into v_existing from public.activity_events
        where activity_id = v_act.id and (event_type = v_type or (v_type = 'CSOF' and event_type = 'CAST_OFF'))
        order by (occurred_at in (v_occ, v_occ_n)) desc, occurred_at limit 1;
        if found and v_existing.occurred_at in (v_occ, v_occ_n)
          and v_existing.reason is not distinct from (case when v_type = 'STOP_LOADING' then v_reason end)
          and v_existing.gunung is not distinct from (case when v_type = 'CONTINUE_LOADING' then v_gunung end) then
          -- Already recorded with the same time: keep it, add this message as more evidence.
          insert into public.activity_message_links (activity_id, message_id) values (v_act.id, p_msg.id) on conflict do nothing;
          return jsonb_build_object('index', p_index, 'status', 'DUPLICATE', 'event_type', v_type, 'occurred_at', v_existing.occurred_at, 'reported_at', v_occ, 'activity_id', v_act.id, 'event_id', v_existing.id);
        elsif found and (v_err like '%EVENT_EXISTS%' or v_existing.occurred_at in (v_occ, v_occ_n)) then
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
  return jsonb_build_object('index', p_index, 'status', 'REVIEW', 'event_type', nullif(v_type, ''), 'occurred_at', v_occ_n, 'reported_at', v_occ, 'reasons', v_reasons,
    'review_task_id', v_review_id, 'activity_id', case when cardinality(v_cands) = 1 then v_cands[1] end);
end $function$;

create or replace function public._apply_extraction_item(
  p_msg public.incoming_messages, p_ref timestamptz, p_index integer, p_item jsonb
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_reasons jsonb := public._reading_guard(p_msg, p_item);
  v_bg text := nullif(trim(coalesce(p_item ->> 'bg', '')), '');
  v_cands uuid[] := '{}';
  v_review_id uuid;
  v_result jsonb;
  v_fixed jsonb;
begin
  if jsonb_array_length(v_reasons) = 0 then
    v_result := public._apply_extraction_item_unguarded(p_msg, p_ref, p_index, p_item);
    -- 0013: a refusal by the chronology check is shown to the coordinator with its own reason and the
    -- stored A/S, HCI & IDS and COMM times, instead of the general "Ditolak oleh aturan JETTYFLOW".
    if v_result ->> 'status' = 'REVIEW' and v_result ? 'review_task_id' then
      select coalesce(jsonb_agg(case
               when x.r ->> 'code' = 'ATURAN_MENOLAK'
                and x.r ->> 'detail' in ('HCI_IDS_SEBELUM_AS', 'HCI_IDS_SESUDAH_COMM', 'AS_KOREKSI_KONFLIK', 'AUTO_TIDAK_SESUAI_AS')
               then public._intake_reason(x.r ->> 'detail', public._hci_chronology_note(nullif(v_result ->> 'activity_id', '')::uuid))
               else x.r end order by x.n), '[]'::jsonb)
        into v_fixed
      from jsonb_array_elements(coalesce(v_result -> 'reasons', '[]'::jsonb)) with ordinality as x(r, n);
      if v_fixed is distinct from v_result -> 'reasons' then
        update public.review_tasks set reasons = v_fixed where id = (v_result ->> 'review_task_id')::uuid;
        v_result := jsonb_set(v_result, '{reasons}', v_fixed);
      end if;
    end if;
    return v_result;
  end if;
  if v_bg is not null then
    select coalesce(array_agg(id), '{}') into v_cands from public.activities
    where bg_norm = public.norm_name(v_bg) and status = 'ACTIVE';
  end if;
  -- The guard only decides that a person looks first: the reader's own doubt is kept with it.
  if coalesce(p_item ->> 'confidence', '') <> 'high' then
    v_reasons := v_reasons || public._intake_reason('KEYAKINAN_RENDAH', p_item ->> 'note');
  end if;
  insert into public.review_tasks (message_id, activity_id, reasons, candidate_activity_ids, item_index, proposed_item)
  values (p_msg.id, case when cardinality(v_cands) = 1 then v_cands[1] end, v_reasons, v_cands, p_index, p_item)
  returning id into v_review_id;
  return jsonb_build_object('index', p_index, 'status', 'REVIEW', 'event_type', nullif(upper(trim(coalesce(p_item ->> 'event_type', ''))), ''),
    'reasons', v_reasons, 'review_task_id', v_review_id, 'activity_id', case when cardinality(v_cands) = 1 then v_cands[1] end);
end $$;

create or replace function public._apply_message_extraction_core(p_message_id uuid, p_reader text, p_items jsonb)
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
  v_count integer := 0;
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

  -- 0013: ARV and A/S are recorded before the other readings of the same message, so "HCI & IDS" written
  -- above "Alongside" still follows its A/S. Each reading keeps its own position (index) in the message.
  for v_item, v_index in
    select e.value, (e.n - 1)::integer
    from jsonb_array_elements(p_items) with ordinality as e(value, n)
    order by case upper(trim(coalesce(case when jsonb_typeof(e.value) = 'object' then e.value ->> 'event_type' end, '')))
               when 'ARV' then 0 when 'AS' then 1 else 2 end, e.n
  loop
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
    v_count := v_count + 1;
  end loop;
  -- The answer lists the readings in message order again.
  select coalesce(jsonb_agg(r order by (r ->> 'index')::integer), '[]'::jsonb) into v_results
  from jsonb_array_elements(v_results) r;

  if v_count = 0 then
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

CREATE OR REPLACE FUNCTION public.resolve_review_task(p_task_id uuid, p_decision text, p_note text DEFAULT NULL::text, p_activity_id uuid DEFAULT NULL::uuid, p_item jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_task public.review_tasks%rowtype;
  v_msg public.incoming_messages%rowtype;
  v_act public.activities%rowtype;
  v_decision text := upper(trim(coalesce(p_decision, '')));
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_item jsonb;
  v_type text; v_time text; v_date_text text; v_date date; v_occ timestamptz;
  v_reason text; v_gunung integer; v_evidence text;
  v_bg text; v_tb text; v_buyer_text text; v_jetty_text text; v_buyer_id uuid; v_jetty_id uuid;
  v_activity_id uuid; v_event_id uuid;
  v_rec jsonb;  -- 0013
begin
  if v_uid is null or not public.is_reviewer(v_uid) then raise exception 'FORBIDDEN'; end if;
  if v_decision not in ('APPROVE', 'EDIT', 'REJECT') then raise exception 'DECISION_INVALID'; end if;
  select * into v_task from public.review_tasks where id = p_task_id for update;
  if not found then raise exception 'REVIEW_NOT_FOUND'; end if;
  if v_task.status <> 'OPEN' then raise exception 'REVIEW_ALREADY_DECIDED'; end if;
  select * into v_msg from public.incoming_messages where id = v_task.message_id;

  if v_decision in ('EDIT', 'REJECT') and (v_note is null or length(v_note) < 3) then
    raise exception 'NOTE_REQUIRED';
  end if;

  if v_decision = 'REJECT' then
    update public.review_tasks
    set status = 'REJECTED', decision = 'REJECT', resolution_note = v_note, resolved_by = v_uid, resolved_at = now()
    where id = v_task.id;
    perform public._refresh_message_status(v_task.message_id);
    return jsonb_build_object('status', 'REJECTED', 'task_id', v_task.id);
  end if;

  if v_decision = 'EDIT' then
    if p_item is null or jsonb_typeof(p_item) <> 'object' then raise exception 'ITEM_REQUIRED'; end if;
    v_item := p_item;
  else
    v_item := coalesce(v_task.proposed_item, '{}'::jsonb);
  end if;

  -- What happened, and when (Berau time). A date that is not given is taken from the message's send
  -- time only when that is known and the time is not later than it; otherwise it must be filled in.
  v_type := upper(nullif(trim(coalesce(v_item ->> 'event_type', '')), ''));
  if v_type = 'CAST_OFF' then v_type := 'CSOF'; end if;
  if v_type is null or v_type not in ('ARV','AS','HCI_IDS','COMM','STOP_LOADING','CONTINUE_LOADING','COMP','FINAL_DRAFT','CSOF') then
    raise exception 'EVENT_TYPE_INVALID';
  end if;
  v_time := trim(coalesce(v_item ->> 'time', ''));
  if v_time !~ '^([01]?[0-9]|2[0-3])[:.][0-5][0-9]$' then raise exception 'TIME_REQUIRED'; end if;
  v_time := replace(v_time, '.', ':');
  v_date_text := nullif(trim(coalesce(v_item ->> 'date', '')), '');
  if v_date_text is not null then
    begin
      v_date := to_date(v_date_text, 'YYYY-MM-DD');
      if v_date_text !~ '^\d{4}-\d{2}-\d{2}$' or to_char(v_date, 'YYYY-MM-DD') <> v_date_text then raise exception 'bad'; end if;
    exception when others then
      raise exception 'DATE_INVALID';
    end;
  elsif v_msg.sent_at is not null then
    v_date := (v_msg.sent_at at time zone 'Asia/Makassar')::date;
    if (v_date + v_time::time) at time zone 'Asia/Makassar' > v_msg.sent_at + interval '5 minutes' then
      raise exception 'DATE_REQUIRED';
    end if;
  else
    raise exception 'DATE_REQUIRED';
  end if;
  v_occ := (v_date + v_time::time) at time zone 'Asia/Makassar';
  if v_occ > now() + interval '5 minutes' then raise exception 'TIME_IN_FUTURE'; end if;

  v_reason := nullif(trim(coalesce(v_item ->> 'reason', '')), '');
  begin
    v_gunung := nullif(trim(coalesce(v_item ->> 'gunung', '')), '')::integer;
  exception when others then
    raise exception 'GUNUNG_INVALID';
  end;
  -- The words of the original message stay the evidence; reviewer values never replace them.
  v_evidence := nullif(trim(coalesce(v_task.proposed_item ->> 'evidence', '')), '');
  if v_evidence is not null and position(v_evidence in v_msg.raw_text) = 0 then v_evidence := null; end if;

  if v_type = 'ARV' then
    v_bg := nullif(trim(coalesce(v_item ->> 'bg', '')), '');
    v_tb := nullif(trim(coalesce(v_item ->> 'tb', '')), '');
    v_buyer_text := nullif(trim(coalesce(v_item ->> 'buyer', '')), '');
    v_jetty_text := nullif(trim(coalesce(v_item ->> 'jetty', '')), '');
    begin
      v_buyer_id := nullif(v_item ->> 'buyer_id', '')::uuid;
      v_jetty_id := nullif(v_item ->> 'jetty_id', '')::uuid;
    exception when others then
      raise exception 'ITEM_REQUIRED';
    end;
    if v_buyer_id is null and v_buyer_text is not null then
      select id into v_buyer_id from public.buyers
      where is_active and (upper(code) = public.norm_name(v_buyer_text) or public.norm_name(name) = public.norm_name(v_buyer_text));
      if (select count(*) from public.buyers where is_active and (upper(code) = public.norm_name(v_buyer_text) or public.norm_name(name) = public.norm_name(v_buyer_text))) <> 1 then
        v_buyer_id := null;
      end if;
    end if;
    if v_jetty_id is null and v_jetty_text ~ '^\D*(\d{1,3})\D*$' then
      select id into v_jetty_id from public.jetties where is_active and number = substring(v_jetty_text from '(\d{1,3})')::integer;
    end if;
    if v_bg is null then raise exception 'BG_REQUIRED'; end if;
    if v_buyer_id is null then raise exception 'BUYER_REQUIRED'; end if;
    if v_jetty_id is null then raise exception 'JETTY_REQUIRED'; end if;
    v_activity_id := public.create_activity(v_buyer_id, v_bg, v_tb, v_occ, v_jetty_id, null, v_msg.id, 'AI', v_evidence);
    select id into v_event_id from public.activity_events
    where activity_id = v_activity_id and event_type = 'ARV' order by occurred_at limit 1;
  else
    v_activity_id := coalesce(p_activity_id, v_task.activity_id);
    if v_activity_id is null then raise exception 'ACTIVITY_REQUIRED'; end if;
    select * into v_act from public.activities where id = v_activity_id;
    if not found then raise exception 'ACTIVITY_NOT_FOUND'; end if;
    if public._jf_round_time(v_type, v_occ) < v_act.arrival_at then raise exception 'BEFORE_ARRIVAL'; end if;  -- 0013: rounded
    -- 0013: an AUTO HCI & IDS / COMM takes the approved time (same row); otherwise recorded as before.
    v_rec := public._record_reported_event(v_activity_id, v_type, v_occ, v_reason, v_gunung, v_evidence, v_msg.id);
    v_event_id := (v_rec ->> 'event_id')::uuid;
    insert into public.activity_message_links (activity_id, message_id) values (v_activity_id, v_msg.id) on conflict do nothing;
  end if;

  update public.review_tasks
  set status = 'RESOLVED', decision = v_decision, resolution_note = v_note, resolved_by = v_uid, resolved_at = now(),
      resolved_activity_id = v_activity_id, resolved_event_id = v_event_id,
      final_item = jsonb_strip_nulls(jsonb_build_object('event_type', v_type, 'time', v_time,
        'date', to_char(v_date, 'YYYY-MM-DD'), 'reason', v_reason, 'gunung', v_gunung, 'bg', v_bg, 'tb', v_tb))
  where id = v_task.id;
  perform public._refresh_message_status(v_task.message_id);
  return jsonb_build_object('status', 'RESOLVED', 'task_id', v_task.id, 'activity_id', v_activity_id,
    'event_id', v_event_id, 'occurred_at', public._jf_round_time(v_type, v_occ), 'reported_at', v_occ,  -- 0013
    'outcome', coalesce(v_rec ->> 'outcome', 'ADDED'));
end $function$;

CREATE OR REPLACE FUNCTION public._intake_result_without_review(p_result jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select case
    when p_result is null or jsonb_typeof(p_result) <> 'object' then p_result
    else jsonb_strip_nulls(jsonb_build_object(
      'message_id', p_result -> 'message_id',
      'reader', p_result -> 'reader',
      'status', p_result -> 'status',
      'applied', p_result -> 'applied',
      'duplicates', p_result -> 'duplicates',
      'reviews', p_result -> 'reviews',
      'already_processed', p_result -> 'already_processed',
      'items', case when jsonb_typeof(p_result -> 'items') = 'array' then (
        select coalesce(jsonb_agg(
          case when item ->> 'status' = 'REVIEW' then
            jsonb_strip_nulls(jsonb_build_object('index', item -> 'index', 'status', item -> 'status',
              'event_type', item -> 'event_type'))
          else
            jsonb_strip_nulls(jsonb_build_object('index', item -> 'index', 'status', item -> 'status',
              'event_type', item -> 'event_type', 'occurred_at', item -> 'occurred_at',
              'activity_id', item -> 'activity_id', 'event_id', item -> 'event_id',
              'reported_at', item -> 'reported_at', 'replaced_auto_at', item -> 'replaced_auto_at'))  -- 0013
          end order by ord), '[]'::jsonb)
        from jsonb_array_elements(p_result -> 'items') with ordinality as e(item, ord))
      end))
  end
$function$;

-- ---------------------------------------------------------------------------
-- 6. Who may call what: unchanged (create or replace keeps grants); stated again.
-- ---------------------------------------------------------------------------
revoke execute on function public._jf_round_time(text, timestamptz) from public, anon, authenticated;
revoke execute on function public._jf_source_word(text) from public, anon, authenticated;
revoke execute on function public._trg_round_event_time() from public, anon, authenticated;
revoke execute on function public._hci_chronology_note(uuid) from public, anon, authenticated;
revoke execute on function public._check_hci_chronology(uuid) from public, anon, authenticated;
revoke execute on function public._trg_hci_chronology() from public, anon, authenticated;
revoke execute on function public.add_activity_event(uuid, text, timestamptz, text, integer, text) from public, anon;
grant execute on function public.add_activity_event(uuid, text, timestamptz, text, integer, text) to authenticated, service_role;
revoke execute on function public.update_activity_event(uuid, timestamptz, text, integer, text) from public, anon;
grant execute on function public.update_activity_event(uuid, timestamptz, text, integer, text) to authenticated, service_role;
revoke execute on function public.create_activity(uuid, text, text, timestamptz, uuid, text, uuid, text, text) from public, anon;
grant execute on function public.create_activity(uuid, text, text, timestamptz, uuid, text, uuid, text, text) to authenticated, service_role;
revoke execute on function public.correct_activity(uuid, text, timestamptz, text) from public, anon;
grant execute on function public.correct_activity(uuid, text, timestamptz, text) to authenticated, service_role;
revoke execute on function public.resolve_review_task(uuid, text, text, uuid, jsonb) from public, anon;
grant execute on function public.resolve_review_task(uuid, text, text, uuid, jsonb) to authenticated, service_role;
revoke execute on function public._apply_extraction_item_unguarded(public.incoming_messages, timestamptz, integer, jsonb) from public, anon, authenticated;
revoke execute on function public._apply_extraction_item(public.incoming_messages, timestamptz, integer, jsonb) from public, anon, authenticated;
revoke execute on function public._apply_message_extraction_core(uuid, text, jsonb) from public, anon, authenticated;
revoke execute on function public._intake_result_without_review(jsonb) from public, anon, authenticated;

commit;
