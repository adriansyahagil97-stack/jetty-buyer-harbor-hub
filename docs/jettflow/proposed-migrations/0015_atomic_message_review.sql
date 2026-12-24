-- JETTYFLOW proposed migration 0015: a message with a chronology conflict goes to Review as a whole
-- (owner decision 24-12-2026, business rule BR-T-15).
--
-- When one WhatsApp message carries several event reports and, after the 5-minute time rule, one of them
-- breaks the order (HCI & IDS before A/S or not before COMM, an AUTO time that no longer fits A/S, an
-- event before ARV), NOTHING of that message is recorded: every reading of it becomes a review task of the
-- same group (review_tasks.review_group). The message text stays as sent; each task keeps its reading
-- (proposed_item) and the reason. A message with one reading is unchanged (it already goes to Review alone).
--
-- The group is decided in one call, resolve_message_review(message, decisions, note): every task of the
-- group gets Setujui / Ubah / Tolak in the same call, the approved readings are recorded together or not
-- at all (one transaction), an event already recorded exactly is kept as a duplicate (never a second row),
-- and the decision is written to the audit trail. resolve_review_task refuses a task of a group.
--
-- Needs 0013 (time rule, chronology check). Works with or without 0011, 0012 and 0014. Re-runnable.
-- Rollback: 0015_atomic_message_review_down.sql.

begin;

do $$
begin
  if to_regprocedure('public._check_hci_chronology(uuid)') is null
     or to_regprocedure('public._record_reported_event(uuid,text,timestamptz,text,integer,text,uuid)') is null then
    raise exception 'MIGRATION_0013_REQUIRED';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. The group of a whole-message review
-- ---------------------------------------------------------------------------
alter table public.review_tasks add column if not exists review_group uuid;
create index if not exists review_tasks_group_idx on public.review_tasks (review_group) where review_group is not null;

-- Tasks of a group are created and decided only by the functions of this migration: a direct write
-- (the table is writable through its row policies) cannot decide one task of the group alone, move a task
-- out of its group, or make up a group.
create or replace function public._trg_review_group_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_open text := coalesce(current_setting('jf.review_group', true), '');
begin
  if tg_op = 'INSERT' then
    if new.review_group is not null and v_open <> new.review_group::text then
      raise exception 'REVIEW_PESAN_UTUH' using detail = 'Grup review hanya dibuat oleh proses pesan masuk';
    end if;
    return new;
  end if;
  if new.review_group is distinct from old.review_group then
    raise exception 'REVIEW_PESAN_UTUH' using detail = 'Grup review tidak dapat diubah';
  end if;
  if old.review_group is not null and v_open <> old.review_group::text
     and (new.status, new.decision, new.final_item, new.resolution_note, new.resolved_by, new.resolved_at,
          new.resolved_activity_id, new.resolved_event_id, new.proposed_item, new.reasons, new.activity_id,
          new.item_index, new.message_id)
         is distinct from
         (old.status, old.decision, old.final_item, old.resolution_note, old.resolved_by, old.resolved_at,
          old.resolved_activity_id, old.resolved_event_id, old.proposed_item, old.reasons, old.activity_id,
          old.item_index, old.message_id) then
    raise exception 'REVIEW_PESAN_UTUH' using detail = 'Pesan ini harus diselesaikan utuh (semua baris sekaligus)';
  end if;
  return new;
end $$;
drop trigger if exists review_tasks_group_guard on public.review_tasks;
create trigger review_tasks_group_guard before insert or update on public.review_tasks
  for each row execute function public._trg_review_group_guard();

-- ---------------------------------------------------------------------------
-- 2. Deciding one task: the 0013 body, now internal, with one switch for the whole-message review
--    (p_allow_duplicate: an event already recorded exactly is kept instead of refused). With false it is
--    the 0013 behaviour unchanged.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._resolve_review_task_core(p_task_id uuid, p_decision text, p_note text, p_activity_id uuid, p_item jsonb, p_allow_duplicate boolean)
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
  v_dup_id uuid;  -- 0015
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
    -- 0015: in a whole-message review, an arrival that is already recorded exactly is kept, not refused.
    if p_allow_duplicate then
      select id into v_dup_id from public.activities
      where bg_norm = public.norm_name(v_bg) and status = 'ACTIVE' and arrival_at = public._jf_round_time('ARV', v_occ) limit 1;
    end if;
    if v_dup_id is not null then
      v_activity_id := v_dup_id;
      v_rec := jsonb_build_object('outcome', 'DUPLICATE');
      insert into public.activity_message_links (activity_id, message_id) values (v_activity_id, v_msg.id) on conflict do nothing;
    else
      v_activity_id := public.create_activity(v_buyer_id, v_bg, v_tb, v_occ, v_jetty_id, null, v_msg.id, 'AI', v_evidence);
    end if;
    select id into v_event_id from public.activity_events
    where activity_id = v_activity_id and event_type = 'ARV' order by occurred_at limit 1;
  else
    v_activity_id := coalesce(p_activity_id, v_task.activity_id);
    if v_activity_id is null then raise exception 'ACTIVITY_REQUIRED'; end if;
    select * into v_act from public.activities where id = v_activity_id;
    if not found then raise exception 'ACTIVITY_NOT_FOUND'; end if;
    if public._jf_round_time(v_type, v_occ) < v_act.arrival_at then raise exception 'BEFORE_ARRIVAL'; end if;  -- 0013: rounded
    -- 0013: an AUTO HCI & IDS / COMM takes the approved time (same row); otherwise recorded as before.
    -- 0015: in a whole-message review, an event already recorded with the same (rounded) time is kept as a
    -- duplicate instead of refusing the whole message; an AUTO one still goes through the AUTO rule.
    if p_allow_duplicate then
      select id into v_dup_id from public.activity_events
      where activity_id = v_activity_id and event_type = v_type and source <> 'AUTO'
        and occurred_at = public._jf_round_time(v_type, v_occ)
        and reason is not distinct from (case when v_type = 'STOP_LOADING' then v_reason end)
        and gunung is not distinct from (case when v_type = 'CONTINUE_LOADING' then v_gunung end)
      limit 1;
    end if;
    if v_dup_id is not null then
      v_rec := jsonb_build_object('event_id', v_dup_id, 'outcome', 'DUPLICATE');
    else
      v_rec := public._record_reported_event(v_activity_id, v_type, v_occ, v_reason, v_gunung, v_evidence, v_msg.id);
    end if;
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

create or replace function public.resolve_review_task(
  p_task_id uuid, p_decision text, p_note text default null, p_activity_id uuid default null, p_item jsonb default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_group uuid;
begin
  if v_uid is null or not public.is_reviewer(v_uid) then raise exception 'FORBIDDEN'; end if;
  select review_group into v_group from public.review_tasks where id = p_task_id;
  if v_group is not null then
    raise exception 'REVIEW_PESAN_UTUH' using detail = 'Pesan ini harus diselesaikan utuh: putuskan semua barisnya sekaligus';
  end if;
  return public._resolve_review_task_core(p_task_id, p_decision, p_note, p_activity_id, p_item, false);
end $$;

-- ---------------------------------------------------------------------------
-- 3. Deciding a whole message: all tasks of its group in one call, all or nothing
-- ---------------------------------------------------------------------------
-- p_decisions: [{"task_id": "...", "decision": "APPROVE" | "EDIT" | "REJECT", "item": {...} (Ubah),
--                "activity_id": "..." (optional)}], one entry for every task of the group.
create or replace function public.resolve_message_review(p_message_id uuid, p_decisions jsonb, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_group uuid;
  v_open uuid[];
  v_given uuid[];
  v_d jsonb;
  v_todo jsonb := '[]'::jsonb;
  v_round jsonb;
  v_left jsonb;
  v_res jsonb;
  v_results jsonb := '[]'::jsonb;
  v_progress boolean;
  v_new_activity uuid;
  v_act uuid;
  v_acts uuid[] := '{}';
  v_task public.review_tasks%rowtype;
  v_item jsonb;
  v_err text;
begin
  if v_uid is null or not public.is_reviewer(v_uid) then raise exception 'FORBIDDEN'; end if;
  if p_decisions is null or jsonb_typeof(p_decisions) <> 'array' or jsonb_array_length(p_decisions) = 0
     or jsonb_array_length(p_decisions) > 60 then
    raise exception 'DECISIONS_INVALID';
  end if;
  perform 1 from public.incoming_messages where id = p_message_id for update;
  if not found then raise exception 'MESSAGE_NOT_FOUND'; end if;
  select review_group into v_group from public.review_tasks
  where message_id = p_message_id and review_group is not null order by created_at limit 1;
  if v_group is null then raise exception 'REVIEW_NOT_FOUND'; end if;
  perform 1 from public.review_tasks where review_group = v_group for update;
  if exists (select 1 from public.review_tasks where review_group = v_group and status <> 'OPEN') then
    raise exception 'REVIEW_ALREADY_DECIDED';
  end if;
  select array_agg(id order by id) into v_open from public.review_tasks where review_group = v_group;

  for v_d in select value from jsonb_array_elements(p_decisions) loop
    if jsonb_typeof(v_d) <> 'object' then raise exception 'DECISIONS_INVALID'; end if;
    if upper(trim(coalesce(v_d ->> 'decision', ''))) not in ('APPROVE', 'EDIT', 'REJECT') then raise exception 'DECISION_INVALID'; end if;
    if upper(trim(v_d ->> 'decision')) = 'EDIT' and jsonb_typeof(v_d -> 'item') is distinct from 'object' then
      raise exception 'ITEM_REQUIRED';
    end if;
  end loop;
  begin
    select array_agg((value ->> 'task_id')::uuid order by (value ->> 'task_id')::uuid) into v_given
    from jsonb_array_elements(p_decisions);
    perform nullif(value ->> 'activity_id', '')::uuid from jsonb_array_elements(p_decisions);
  exception when others then
    raise exception 'DECISIONS_INVALID';
  end;
  -- Every task of the group exactly once, nothing else: no part of the message can be left open.
  if v_given is distinct from v_open then raise exception 'REVIEW_PESAN_TIDAK_LENGKAP'; end if;
  if exists (select 1 from jsonb_array_elements(p_decisions) d where upper(trim(d ->> 'decision')) in ('EDIT', 'REJECT'))
     and (v_note is null or length(v_note) < 3) then
    raise exception 'NOTE_REQUIRED';
  end if;

  perform set_config('jf.review_group', v_group::text, true);

  -- Tolak: nothing is recorded for that reading.
  for v_d in select value from jsonb_array_elements(p_decisions) where upper(trim(value ->> 'decision')) = 'REJECT' loop
    update public.review_tasks
    set status = 'REJECTED', decision = 'REJECT', resolution_note = v_note, resolved_by = v_uid, resolved_at = now()
    where id = (v_d ->> 'task_id')::uuid;
    v_results := v_results || jsonb_build_array(jsonb_build_object('task_id', v_d ->> 'task_id', 'status', 'REJECTED'));
  end loop;

  -- Setujui / Ubah: ARV first, then A/S, HCI & IDS, COMM, the rest; message order inside each.
  for v_d in select value from jsonb_array_elements(p_decisions) where upper(trim(value ->> 'decision')) <> 'REJECT' loop
    select * into v_task from public.review_tasks where id = (v_d ->> 'task_id')::uuid;
    v_item := case when upper(trim(v_d ->> 'decision')) = 'EDIT' then v_d -> 'item' else coalesce(v_task.proposed_item, '{}'::jsonb) end;
    v_todo := v_todo || jsonb_build_array(v_d || jsonb_build_object('k',
      case upper(trim(coalesce(case when jsonb_typeof(v_item) = 'object' then v_item ->> 'event_type' end, '')))
        when 'ARV' then 0 when 'AS' then 1 when 'HCI_IDS' then 2 when 'COMM' then 3 else 4 end * 1000
      + coalesce(v_task.item_index, 999)));
  end loop;

  -- A reading refused only because another reading of the same message is not recorded yet is tried again
  -- after the others (each try is undone on its own when it fails). If one still cannot be recorded, the
  -- whole call fails and nothing of the message is recorded.
  v_left := v_todo;
  loop
    exit when jsonb_array_length(v_left) = 0;
    v_progress := false;
    v_round := v_left;
    v_left := '[]'::jsonb;
    for v_d in select value from jsonb_array_elements(v_round) order by (value ->> 'k')::integer loop
      begin
        select * into v_task from public.review_tasks where id = (v_d ->> 'task_id')::uuid;
        v_res := public._resolve_review_task_core(
          v_task.id, upper(trim(v_d ->> 'decision')), v_note,
          coalesce(nullif(v_d ->> 'activity_id', '')::uuid, v_task.activity_id, v_new_activity),
          case when upper(trim(v_d ->> 'decision')) = 'EDIT' then v_d -> 'item' end, true);
        v_act := nullif(v_res ->> 'activity_id', '')::uuid;
        if v_new_activity is null and v_task.activity_id is null and (v_d ->> 'k')::integer < 1000 then
          v_new_activity := v_act;
        end if;
        if v_act is not null and not v_act = any(v_acts) then v_acts := v_acts || v_act; end if;
        v_results := v_results || jsonb_build_array(v_res);
        v_progress := true;
      exception when others then
        v_err := sqlerrm;
        v_left := v_left || jsonb_build_array(v_d || jsonb_build_object('error', v_err));
      end;
    end loop;
    exit when not v_progress;
  end loop;
  if jsonb_array_length(v_left) > 0 then
    select * into v_task from public.review_tasks where id = (v_left -> 0 ->> 'task_id')::uuid;
    raise exception '%', v_left -> 0 ->> 'error'
      using detail = 'Baris ' || coalesce((v_task.item_index + 1)::text, '?') || ' pesan ini tidak dapat dicatat; tidak ada yang dicatat dari pesan ini';
  end if;
  -- The final order of every activity touched (checked again at commit by the constraint trigger).
  foreach v_act in array v_acts loop
    perform public._check_hci_chronology(v_act);
  end loop;

  insert into public.audit_logs (table_name, row_id, action, new_data, actor_id)
  values ('review_groups', v_group::text, 'RESOLVE', jsonb_build_object(
    'message_id', p_message_id, 'decisions', p_decisions, 'note', v_note, 'results', v_results), v_uid);
  perform set_config('jf.review_group', '', true);
  perform public._refresh_message_status(p_message_id);
  return jsonb_build_object('status', 'RESOLVED', 'message_id', p_message_id, 'review_group', v_group,
    'results', v_results);
end $$;

-- ---------------------------------------------------------------------------
-- 4. Message intake: the 0013 body; a message with several readings and a chronology conflict is held
--    as a whole (nothing recorded), every reading becomes a task of one group.
-- ---------------------------------------------------------------------------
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
  -- 0015
  v_hold boolean := false;
  v_group uuid;
  v_r jsonb;
  v_reasons jsonb;
  v_conflict boolean;
  v_act uuid;
  v_cands uuid[];
  v_bg text;
  v_held jsonb := '[]'::jsonb;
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

  -- 0015: the readings are applied inside a block that is undone as a whole when the message is held.
  begin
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
    -- 0015: several readings and one of them breaks the order after the time rule: undo everything.
    if v_count > 1 and exists (
      select 1 from jsonb_array_elements(v_results) r, jsonb_array_elements(coalesce(r -> 'reasons', '[]'::jsonb)) x
      where r ->> 'status' = 'REVIEW'
        and x ->> 'code' in ('HCI_IDS_SEBELUM_AS', 'HCI_IDS_SESUDAH_COMM', 'AS_KOREKSI_KONFLIK', 'AUTO_TIDAK_SESUAI_AS', 'WAKTU_SEBELUM_ARV')
    ) then
      v_hold := true;
      raise exception 'JF_HOLD_MESSAGE';
    end if;
  exception when others then
    if not v_hold then raise; end if;
  end;

  if v_hold then
    -- Every reading becomes a task of one group; the reading, the reason and what it would have done are kept.
    v_group := gen_random_uuid();
    perform set_config('jf.review_group', v_group::text, true);
    for v_r in select value from jsonb_array_elements(v_results) order by (value ->> 'index')::integer loop
      v_item := p_items -> (v_r ->> 'index')::integer;
      v_conflict := v_r ->> 'status' = 'REVIEW' and exists (
        select 1 from jsonb_array_elements(coalesce(v_r -> 'reasons', '[]'::jsonb)) x
        where x ->> 'code' in ('HCI_IDS_SEBELUM_AS', 'HCI_IDS_SESUDAH_COMM', 'AS_KOREKSI_KONFLIK', 'AUTO_TIDAK_SESUAI_AS', 'WAKTU_SEBELUM_ARV'));
      v_reasons := case when v_r ->> 'status' = 'REVIEW' then coalesce(v_r -> 'reasons', '[]'::jsonb) else '[]'::jsonb end;
      if not v_conflict then
        v_reasons := v_reasons || jsonb_build_array(public._intake_reason('PESAN_DITAHAN_UTUH',
          'Pesan ini berisi konflik kronologi pada baris lain; seluruh pesan ditahan. ' || case v_r ->> 'status'
            when 'APPLIED' then 'Tanpa konflik akan tercatat ' || coalesce(to_char((v_r ->> 'occurred_at')::timestamptz at time zone 'Asia/Makassar', 'DD-MM-YYYY HH24:MI'), '-')
            when 'DUPLICATE' then 'Sudah tercatat sebelumnya (duplikat)'
            else 'Perlu diperiksa' end));
      end if;
      -- An activity created by an undone ARV of this message no longer exists.
      v_act := nullif(v_r ->> 'activity_id', '')::uuid;
      if v_act is not null and not exists (select 1 from public.activities where id = v_act) then v_act := null; end if;
      v_cands := '{}';
      if v_act is not null then
        v_cands := array[v_act];
      elsif jsonb_typeof(v_item) = 'object' then
        v_bg := nullif(trim(coalesce(v_item ->> 'bg', '')), '');
        if v_bg is not null then
          select coalesce(array_agg(id), '{}') into v_cands from public.activities
          where bg_norm = public.norm_name(v_bg) and status = 'ACTIVE';
        end if;
      end if;
      insert into public.review_tasks (message_id, activity_id, reasons, candidate_activity_ids, item_index, proposed_item, review_group)
      values (p_message_id, case when cardinality(v_cands) = 1 then v_cands[1] end, v_reasons, v_cands,
              (v_r ->> 'index')::integer, v_item, v_group)
      returning id into v_review_id;
      v_held := v_held || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
        'index', (v_r ->> 'index')::integer, 'status', 'REVIEW', 'event_type', v_r -> 'event_type',
        'occurred_at', v_r -> 'occurred_at', 'reported_at', v_r -> 'reported_at', 'reasons', v_reasons,
        'review_task_id', v_review_id, 'activity_id', case when cardinality(v_cands) = 1 then v_cands[1] end,
        'held_status', case when v_conflict then null else v_r ->> 'status' end)));
    end loop;
    perform set_config('jf.review_group', '', true);
    v_results := v_held;
  end if;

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
    'reviews', (select count(*) from jsonb_array_elements(v_results) r where r ->> 'status' = 'REVIEW'))
    || case when v_hold then jsonb_build_object('review_group', v_group, 'held_whole', true) else '{}'::jsonb end;
  update public.incoming_messages
  set processing_status = v_status, processed_at = now(), processing_error = null, reader = p_reader, processing_result = v_summary
  where id = p_message_id;
  return v_summary;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Who may call what
-- ---------------------------------------------------------------------------
revoke execute on function public._trg_review_group_guard() from public, anon, authenticated;
revoke execute on function public._resolve_review_task_core(uuid, text, text, uuid, jsonb, boolean) from public, anon, authenticated;
revoke execute on function public.resolve_review_task(uuid, text, text, uuid, jsonb) from public, anon;
grant execute on function public.resolve_review_task(uuid, text, text, uuid, jsonb) to authenticated, service_role;
revoke execute on function public.resolve_message_review(uuid, jsonb, text) from public, anon;
grant execute on function public.resolve_message_review(uuid, jsonb, text) to authenticated, service_role;
revoke execute on function public._apply_message_extraction_core(uuid, text, jsonb) from public, anon, authenticated;

commit;
