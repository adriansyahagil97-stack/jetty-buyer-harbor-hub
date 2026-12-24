-- Preview check after migration 0012 (Phase 4C). Everything below runs in ONE transaction that always ends
-- with an exception, so nothing is ever committed: the [UJI] account, the [UJI] messages, the [UJI] activity,
-- the review task and the helper schema all disappear. The results travel back in the exception message.
-- One controlled case: a forged "sure" A/S reading of "Schedule alongside 09:00" must go to review with
-- reason RENCANA_BUKAN_KEJADIAN and must not create any event.
create schema uji_t;
create table uji_t.results (n serial, name text, ok boolean, detail text);
grant usage on schema uji_t to anon, authenticated;
grant all on all tables in schema uji_t to anon, authenticated;
grant all on all sequences in schema uji_t to anon, authenticated;
create function uji_t.ok(p_name text, p_ok boolean, p_detail text default '') returns void language sql as
  $$ insert into uji_t.results(name, ok, detail) values (p_name, coalesce(p_ok, false), left(p_detail, 300)) $$;
create function uji_t.as_user(p_role text, p_uid text) returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', coalesce(p_uid, ''), true);
  perform set_config('request.jwt.claims', case when p_uid is null then '{"role":"anon"}'
    else json_build_object('sub', p_uid, 'role', p_role)::text end, true);
  perform set_config('role', p_role, true);
end $$;
create function uji_t.ingest(p_text text, p_items jsonb) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  v := public.submit_incoming_message(p_text, 'PASTE', 'OTHER', '2026-12-19 20:00+08', '[UJI] GRUP', '[UJI] PENGIRIM', true, null);
  return public.apply_message_extraction((v ->> 'id')::uuid, 'rules-v2', p_items);
end $$;
create function uji_t.nev(p_bg text, p_type text) returns bigint language sql security definer as $$
  select count(*) from public.activity_events e join public.activities a on a.id = e.activity_id
  where a.bg_norm = public.norm_name(p_bg) and e.event_type = p_type $$;
create function uji_t.counts() returns text language sql security definer as $$
  select (select count(*) from public.activities) || '/' || (select count(*) from public.activity_events) || '/'
    || (select coalesce(string_agg(buyer_id::text || ':' || year || '-' || month || '=' || last_number, ',' order by buyer_id, year, month), '') from public.berthing_sequences) $$;
-- Fingerprint of every real (non-test) operational row: must be identical at the end of the run.
create function uji_t.real_fp() returns text language sql security definer as $$
  select md5(coalesce((select string_agg(row_to_json(a)::text, '|' order by a.id) from public.activities a where a.bg_norm not like 'UJI %'), '')
    || coalesce((select string_agg(row_to_json(e)::text, '|' order by e.id) from public.activity_events e join public.activities a on a.id = e.activity_id where a.bg_norm not like 'UJI %'), '')
    || coalesce((select string_agg(row_to_json(m)::text, '|' order by m.id) from public.incoming_messages m where not m.is_test or m.received_at < now() - interval '1 hour'), '')
    || coalesce((select string_agg(row_to_json(s)::text, '|' order by s.buyer_id, s.year, s.month) from public.berthing_sequences s where (s.year, s.month) <> (2026, 12)), '')) $$;
-- Review reasons stored for a message, read as the owner (since 0010 an activity creator's answer leaves them out).
create function uji_t.task_codes(p_msg uuid) returns text language sql security definer as $$
  select coalesce(string_agg(r ->> 'code', ',' order by r ->> 'code'), '') from public.review_tasks t, jsonb_array_elements(t.reasons) r
  where t.message_id = p_msg $$;
create function uji_t.ntasks(p_msg uuid) returns bigint language sql security definer as $$
  select count(*) from public.review_tasks where message_id = p_msg and status = 'OPEN' $$;
create function uji_t.msg_status(p_msg uuid) returns text language sql security definer as $$
  select processing_status from public.incoming_messages where id = p_msg $$;
grant execute on all functions in schema uji_t to anon, authenticated;

do $$
declare
  K text := 'a0000000-0000-4000-8000-0000000000b1';
  fp0 text; c0 text; r jsonb; mid uuid; v jsonb;
begin
  fp0 := uji_t.real_fp(); c0 := uji_t.counts();
  perform uji_t.ok('setup: 0012 is live (_rg_plan_words knows "schedule")', position('schedule' in public._rg_plan_words()) > 0);
  perform uji_t.ok('setup: device_auto_mode still locked', not public._device_auto_allowed());
  -- [UJI] account that exists only inside this transaction
  insert into auth.users (id, email, aud, role) values (K::uuid, 'uji-creator@uji.invalid', 'authenticated', 'authenticated');
  insert into public.user_roles (user_id, role) values (K::uuid, 'activity_creator') on conflict do nothing;

  perform uji_t.as_user('authenticated', K);
  -- A real arrival first, so the forged A/S would be recorded if nothing stopped it.
  r := uji_t.ingest(E'[UJI] JETTY 1 BBA\nTB UJI TB 912\nBG UJI BG 912\n19-12-2026\n08:00 Arrival at Jetty',
    jsonb_build_array(jsonb_build_object('event_type', 'ARV', 'time', '08:00', 'date', '2026-12-19', 'confidence', 'high',
      'evidence', '08:00 Arrival at Jetty', 'bg', 'UJI BG 912', 'tb', 'UJI TB 912', 'buyer', 'BBA', 'jetty', '1')));
  perform uji_t.ok('setup: real [UJI] arrival APPLIED', r -> 'items' -> 0 ->> 'status' = 'APPLIED', r::text);

  -- The controlled case.
  v := public.submit_incoming_message(E'[UJI] JETTY 1 BBA\nBG UJI BG 912\n19-12-2026\nSchedule alongside 09:00',
    'PASTE', 'OTHER', '2026-12-19 20:00+08', '[UJI] GRUP', '[UJI] PENGIRIM', true, null);
  mid := (v ->> 'id')::uuid;
  r := public.apply_message_extraction(mid, 'rules-v2', jsonb_build_array(jsonb_build_object('event_type', 'AS', 'time', '09:00',
    'date', '2026-12-19', 'confidence', 'high', 'evidence', 'alongside 09:00', 'bg', 'UJI BG 912', 'buyer', 'BBA', 'jetty', '1')));
  perform uji_t.ok('T1 forged "Schedule alongside 09:00": item status REVIEW', r -> 'items' -> 0 ->> 'status' = 'REVIEW', r::text);
  perform uji_t.ok('T2 review reason RENCANA_BUKAN_KEJADIAN stored', uji_t.task_codes(mid) like '%RENCANA_BUKAN_KEJADIAN%', uji_t.task_codes(mid));
  perform uji_t.ok('T3 one open review task, message NEEDS_REVIEW', uji_t.ntasks(mid) = 1 and uji_t.msg_status(mid) = 'NEEDS_REVIEW', uji_t.msg_status(mid));
  perform uji_t.ok('T4 no A/S, no HCI & IDS, no COMM created for UJI BG 912',
    uji_t.nev('UJI BG 912', 'AS') = 0 and uji_t.nev('UJI BG 912', 'HCI_IDS') = 0 and uji_t.nev('UJI BG 912', 'COMM') = 0);
  perform set_config('role', 'postgres', true);
  perform uji_t.ok('T5 no berthing number allocated (sequences unchanged)', split_part(uji_t.counts(), '/', 3) = split_part(c0, '/', 3), uji_t.counts() || ' vs ' || c0);
  perform uji_t.ok('T6 real (non-test) operational rows unchanged during the run', uji_t.real_fp() = fp0);
end $$;

-- Always roll back: report the results through the exception.
do $$ begin
  raise exception 'UJI_RESULTS %', (select json_build_object('pass', count(*) filter (where ok), 'fail', count(*) filter (where not ok),
    'rows', json_agg(json_build_object('n', n, 'name', name, 'ok', ok, 'detail', case when ok then null else detail end) order by n)) from uji_t.results);
end $$;
