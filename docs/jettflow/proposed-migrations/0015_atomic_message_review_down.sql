-- Rollback of proposed migration 0015 (whole-message review). Puts back the exact 0013 bodies of
-- resolve_review_task and _apply_message_extraction_core (md5 of their definitions on Preview, 24-12-2026:
-- 600995ee... and f8035e3e...), removes resolve_message_review, the internal decision function, the group
-- guard trigger, the index and the column review_tasks.review_group. Re-runnable.
-- Data: no row is deleted. Tasks that were in a group become ordinary review tasks (decided one by one again);
-- the audit rows of group decisions ('review_groups') stay. Events already recorded stay.

begin;

drop trigger if exists review_tasks_group_guard on public.review_tasks;
drop function if exists public._trg_review_group_guard();
drop function if exists public.resolve_message_review(uuid, jsonb, text);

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


CREATE OR REPLACE FUNCTION public._apply_message_extraction_core(p_message_id uuid, p_reader text, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$;


drop function if exists public._resolve_review_task_core(uuid, text, text, uuid, jsonb, boolean);
drop index if exists public.review_tasks_group_idx;
alter table public.review_tasks drop column if exists review_group;

revoke execute on function public.resolve_review_task(uuid, text, text, uuid, jsonb) from public, anon;
grant execute on function public.resolve_review_task(uuid, text, text, uuid, jsonb) to authenticated, service_role;
revoke execute on function public._apply_message_extraction_core(uuid, text, jsonb) from public, anon, authenticated;

commit;
