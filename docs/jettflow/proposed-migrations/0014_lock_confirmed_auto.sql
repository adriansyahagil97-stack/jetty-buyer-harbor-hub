-- JETTYFLOW proposed migration 0014: an explicit WhatsApp report locks an AUTO HCI & IDS / COMM.
-- Owner decision 24-12-2026 (P4-4a, rule BR-T-13): when a message is read and classified as HCI & IDS or COMM
-- for an activity whose HCI & IDS / COMM is still AUTO, the AUTO row becomes the reported one (source AI, message
-- linked, reported time kept), also when the reported time equals the AUTO time. A later A/S correction then no
-- longer moves it (update_activity_event recalculates AUTO rows only). A later, different report is a conflict
-- and goes to Review (EVENT_EXISTS). Equal times alone are never a confirmation: only this function, called for
-- an item read from a message (intake) or approved in the Review Queue, confirms.
-- Before 0014 (0013): an equal report kept the row AUTO and only noted the message on it.
-- Changes only public._record_reported_event (same signature, same privileges). No table, RLS, policy, role or
-- grant change; no existing row is changed. Needs 0013. Re-runnable. Rollback: 0014_lock_confirmed_auto_down.sql.
begin;

do $$
begin
  if to_regprocedure('public._record_reported_event(uuid, text, timestamptz, text, integer, text, uuid)') is null then
    raise exception '0014 needs migration 0013';
  end if;
end $$;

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
      -- An AUTO row noted by a message under 0013 (same time, still AUTO): a different time is a conflict.
      if v_auto.message_id is not null and v_auto.occurred_at <> v_at then
        raise exception 'EVENT_EXISTS' using detail = 'Waktu otomatis ini sudah dikonfirmasi oleh pesan lain';
      end if;
      -- 0014: the report replaces the AUTO row in place, also at the same time (confirmation). Same row and id;
      -- source AI so A/S corrections no longer move it; the audit trigger records AUTO -> AI.
      update public.activity_events set
        occurred_at = v_at, source = 'AI', message_id = p_message_id,
        source_text = nullif(trim(coalesce(p_source_text, '')), ''), source_occurred_at = p_occurred_at
      where id = v_auto.id;
      perform public._check_hci_chronology(p_activity_id);
      update public.activities set updated_at = now() where id = p_activity_id;
      return jsonb_build_object('event_id', v_auto.id,
        'outcome', case when v_auto.occurred_at = v_at then 'CONFIRMED_AUTO' else 'REPLACED_AUTO' end,
        'occurred_at', v_at, 'auto_at', v_auto.occurred_at);
    end if;
  end if;
  v_id := public.add_activity_event(p_activity_id, v_type, p_occurred_at, p_reason, p_gunung, p_source_text);
  update public.activity_events set source = 'AI', message_id = p_message_id where id = v_id;
  return jsonb_build_object('event_id', v_id, 'outcome', 'ADDED',
    'occurred_at', (select occurred_at from public.activity_events where id = v_id));
end $$;
revoke execute on function public._record_reported_event(uuid, text, timestamptz, text, integer, text, uuid) from public, anon, authenticated;

commit;
