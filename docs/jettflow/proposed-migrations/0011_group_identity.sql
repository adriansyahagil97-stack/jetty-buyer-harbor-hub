-- JETTYFLOW proposed migration 0011: group identity (Phase 3A, finding T1).
-- Applies after 0007-0010. NOT applied to Preview or Production; tested on a throw-away local database only.
--
-- Problem (T1): ingest_device_push matched an allowed group by its title when the phone sent no group id
-- ("g.group_key is null or v_key is null or ..."), even after the id was pinned. A different group renamed
-- to an allowed title, whose notification carried no id, could be accepted by name alone.
--
-- Change (only ingest_device_push is replaced; no table, data, RLS policy or grant changes):
--   * every message item must carry a WhatsApp group id "<digits>@g.us", or it is refused unstored with
--     REJECTED_GROUP_ID_MISSING (not guessed, not matched by name);
--   * an id of a person (@s.whatsapp.net, @lid), a broadcast list, Status or a channel is refused as
--     REJECTED_NOT_GROUP;
--   * a pinned group must send its own id; a different id under the same name is refused (as before);
--   * an id already pinned to an allowed group under another name (the group was renamed) is refused as
--     REJECTED_GROUP_RENAMED and reported as a GROUP_RENAMED gap with the registered title only;
--   * pinning the first id is done only while the group is still unpinned (no race between two groups);
--   * two gap reasons (GROUP_ID_MISSING, GROUP_RENAMED) and three phone counters are accepted.
-- Rollback: 0011_group_identity_down.sql (puts the 0007 function back unchanged).
-- Re-runnable: create or replace only. CREATE OR REPLACE keeps the existing grants of the function.
begin;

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
  v_by_key public.ingest_device_groups%rowtype;
  v_stored jsonb;
  v_msg_id uuid;
  v_items jsonb;
  v_result jsonb;
  v_results jsonb := '[]'::jsonb;
  v_rejected_group integer := 0;
  v_rejected_private integer := 0;
  v_rejected_invalid integer := 0;
  v_rejected_no_id integer := 0;
  v_rejected_renamed integer := 0;
  v_stats jsonb;
  v_allowed_stats constant text[] := array['app_version', 'android_sdk', 'device_model', 'listener_connected',
    'notification_access', 'battery_optimization_ignored', 'wa_business_installed', 'queue_size', 'posted_total',
    'dropped_other_app', 'dropped_not_group', 'dropped_not_allowed', 'dropped_summary', 'captured', 'sent_total',
    'send_failures', 'last_error_code', 'uptime_minutes', 'gaps_reported', 'dropped_other_profile', 'dropped_no_group_id',
    'dropped_renamed'];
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
      -- 0011: a group is identified by its WhatsApp group id ("<digits>@g.us"), never by its name alone.
      -- An id of a person, a broadcast list, Status or a channel is never a group, whatever the group flag says.
      if v_key is not null and v_key !~ '^[0-9-]{6,40}@g\.us$' then
        v_rejected_private := v_rejected_private + 1;
        v_results := v_results || jsonb_build_array(jsonb_build_object('id', v_id, 'status', 'REJECTED_NOT_GROUP'));
        continue;
      end if;
      -- No id: the group cannot be verified. Not stored, not guessed.
      if v_key is null then
        v_rejected_no_id := v_rejected_no_id + 1;
        v_results := v_results || jsonb_build_array(jsonb_build_object('id', v_id, 'status', 'REJECTED_GROUP_ID_MISSING'));
        continue;
      end if;
      -- The id already belongs to an allowed group under another name: the group was renamed (or the id is
      -- pinned to another title). Not stored until an administrator registers the group again.
      v_by_key := null;
      select * into v_by_key from public.ingest_device_groups g where g.device_id = v_dev.id and g.group_key = v_key;
      if v_by_key.id is not null and v_by_key.title_norm <> v_norm then
        v_rejected_renamed := v_rejected_renamed + 1;
        insert into public.ingest_device_events (device_id, kind, detail)
        values (v_dev.id, 'GAP', jsonb_build_object('reason', 'GROUP_RENAMED', 'group_title', v_by_key.title, 'at', to_jsonb(now())));
        v_results := v_results || jsonb_build_array(jsonb_build_object('id', v_id, 'status', 'REJECTED_GROUP_RENAMED'));
        continue;
      end if;
      v_group := null;
      select * into v_group from public.ingest_device_groups g
      where g.device_id = v_dev.id and g.title_norm = v_norm and (g.group_key is null or g.group_key = v_key);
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
      -- Only while still unpinned, so two different groups sending at the same time cannot both pin it.
      if v_group.group_key is null then
        update public.ingest_device_groups set group_key = v_key where id = v_group.id and group_key is null;
        if not found and not exists (select 1 from public.ingest_device_groups where id = v_group.id and group_key = v_key) then
          v_rejected_group := v_rejected_group + 1;
          v_results := v_results || jsonb_build_array(jsonb_build_object('id', v_id, 'status', 'REJECTED_GROUP'));
          continue;
        end if;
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
                         'FORMAT_UNKNOWN', 'APP_RESTARTED', 'GROUP_ID_MISSING', 'GROUP_RENAMED') then v_item ->> 'reason' else 'OTHER' end,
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

  if v_rejected_group + v_rejected_private + v_rejected_invalid + v_rejected_no_id + v_rejected_renamed > 0 then
    -- Counters only: the text and title of a rejected item are never stored.
    insert into public.ingest_device_events (device_id, kind, detail)
    values (v_dev.id, 'REJECTED', jsonb_build_object('not_allowed_group', v_rejected_group, 'not_group', v_rejected_private,
      'invalid', v_rejected_invalid)
      -- 0011 counters only when not zero, so the record keeps its earlier shape otherwise.
      || jsonb_strip_nulls(jsonb_build_object('group_id_missing', nullif(v_rejected_no_id, 0), 'renamed', nullif(v_rejected_renamed, 0))));
  end if;
  return jsonb_build_object('results', v_results, 'apply_mode', v_dev.apply_mode);
end $$;

commit;
