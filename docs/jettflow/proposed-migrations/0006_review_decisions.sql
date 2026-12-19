-- JETTYFLOW proposed migration 0006: decisions in the Review Queue (Setujui / Ubah / Tolak).
-- Additive and safe to run more than once. Needs 0000–0005. Not for production without the owner's approval.
--
-- A doubtful item from a message is decided by an Administrator or Coordinator:
--   APPROVE (Setujui) records the item as it was read, through the same rules as everything else;
--   EDIT    (Ubah)    records corrected values, with a reason;
--   REJECT  (Tolak)   records nothing, with a reason.
-- Recording goes through create_activity / add_activity_event, so berthing numbers, HCI & IDS, COMM,
-- Stop/Continue and every refusal (event already there, activity closed, ...) behave exactly as before.
-- If the rules refuse, nothing changes and the item stays open. Stored events are never overwritten here.
-- Every decision is a row change on review_tasks, so audit_row() keeps who, when, before and after.

alter table public.review_tasks add column if not exists decision text;
alter table public.review_tasks add column if not exists final_item jsonb;
alter table public.review_tasks add column if not exists resolved_activity_id uuid;
alter table public.review_tasks add column if not exists resolved_event_id uuid;
alter table public.review_tasks drop constraint if exists review_tasks_decision_check;
alter table public.review_tasks add constraint review_tasks_decision_check
  check (decision is null or decision in ('APPROVE', 'EDIT', 'REJECT'));

-- Decisions only through resolve_review_task(): no direct edits of the queue from the app.
-- (Items are created by apply_message_extraction, which runs with the owner's rights.)
revoke insert, update, delete on public.review_tasks from authenticated;

-- A message that has no open review items left is processed.
create or replace function public._refresh_message_status(p_message_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.review_tasks where message_id = p_message_id and status = 'OPEN') then
    update public.incoming_messages set processing_status = 'PROCESSED', processed_at = coalesce(processed_at, now())
    where id = p_message_id and processing_status = 'NEEDS_REVIEW';
  end if;
end $$;
revoke execute on function public._refresh_message_status(uuid) from public, anon, authenticated;

create or replace function public.resolve_review_task(
  p_task_id uuid, p_decision text, p_note text default null,
  p_activity_id uuid default null, p_item jsonb default null
) returns jsonb language plpgsql security definer set search_path = public as $$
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
    if v_occ < v_act.arrival_at then raise exception 'BEFORE_ARRIVAL'; end if;
    v_event_id := public.add_activity_event(v_activity_id, v_type, v_occ, v_reason, v_gunung, v_evidence);
    update public.activity_events set source = 'AI', message_id = v_msg.id where id = v_event_id;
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
    'event_id', v_event_id, 'occurred_at', v_occ);
end $$;

revoke execute on function public.resolve_review_task(uuid, text, text, uuid, jsonb) from public, anon;
grant execute on function public.resolve_review_task(uuid, text, text, uuid, jsonb) to authenticated, service_role;
