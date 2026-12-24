-- Rollback of proposed migration 0014: puts back public._record_reported_event exactly as 0013 defined it
-- (an equal report keeps the row AUTO). Rows already confirmed by 0014 stay as they are (source AI). Re-runnable.
begin;
CREATE OR REPLACE FUNCTION public._record_reported_event(p_activity_id uuid, p_event_type text, p_occurred_at timestamp with time zone, p_reason text, p_gunung integer, p_source_text text, p_message_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$;
revoke execute on function public._record_reported_event(uuid, text, timestamptz, text, integer, text, uuid) from public, anon, authenticated;

commit;
