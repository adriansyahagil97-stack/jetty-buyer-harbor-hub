-- Preview security check after migration 0008. Everything below runs in ONE transaction that always ends
-- with an exception, so nothing is ever committed: test users, [UJI] messages, activities, review tasks,
-- devices and the helper schema all disappear. The results travel back in the exception message.
create schema uji_t;
create table uji_t.results (n serial, name text, ok boolean, detail text);
create table uji_t.keys (device_id uuid primary key, secret text);
grant usage on schema uji_t to anon, authenticated;
grant all on all tables in schema uji_t to anon, authenticated;
grant all on all sequences in schema uji_t to anon, authenticated;
create function uji_t.ok(p_name text, p_ok boolean, p_detail text default '') returns void language sql as
  $$ insert into uji_t.results(name, ok, detail) values (p_name, coalesce(p_ok, false), left(p_detail, 300)) $$;
create function uji_t.expect_err(p_name text, p_sql text, p_expect text) returns void language plpgsql as $$
begin
  execute p_sql;
  insert into uji_t.results(name, ok, detail) values (p_name, false, 'no error raised');
exception when others then
  insert into uji_t.results(name, ok, detail) values (p_name, position(lower(p_expect) in lower(sqlerrm)) > 0, left(sqlerrm, 200));
end $$;
create function uji_t.as_user(p_role text, p_uid text) returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', coalesce(p_uid, ''), true);
  perform set_config('request.jwt.claims', case when p_uid is null then '{"role":"anon"}'
    else json_build_object('sub', p_uid, 'role', p_role)::text end, true);
  perform set_config('role', p_role, true);
end $$;
create function uji_t.now_ms() returns bigint language sql as $$ select (extract(epoch from clock_timestamp()) * 1000)::bigint $$;
create function uji_t.sig(p_dev uuid, p_ts bigint, p_nonce text, p_body text) returns text language sql security definer as $$
  select encode(extensions.hmac(convert_to(p_dev::text || E'\n' || p_ts::text || E'\n' || p_nonce || E'\n' || p_body, 'UTF8'),
    decode((select secret from uji_t.keys where device_id = p_dev), 'base64'), 'sha256'), 'hex') $$;
create function uji_t.push(p_dev uuid, p_items jsonb, p_readings jsonb default '{}'::jsonb) returns jsonb language plpgsql as $$
declare v_ts bigint := uji_t.now_ms(); v_nonce text := replace(gen_random_uuid()::text, '-', '');
  v_body text := jsonb_build_object('v', 1, 'items', p_items)::text;
begin
  return public.ingest_device_push(p_dev, v_ts, v_nonce, v_body, uji_t.sig(p_dev, v_ts, v_nonce, v_body), 'rules-v2', p_readings);
end $$;
create function uji_t.msg(p_id text, p_text text) returns jsonb language sql as $$
  select jsonb_build_object('kind', 'message', 'id', p_id, 'app', 'com.whatsapp.w4b', 'group', true, 'group_title', '[UJI] JETTYFLOW',
    'sender', 'UJI Operator', 'text', p_text, 'posted_at', uji_t.now_ms() - 60000, 'truncated', false) $$;
create function uji_t.item(p_type text, p_time text, p_evidence text, p_extra jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('event_type', p_type, 'time', p_time, 'date', '2026-12-19', 'confidence', 'high', 'evidence', p_evidence,
    'bg', 'UJI BG 81', 'buyer', 'BBA', 'jetty', '1') || p_extra $$;
create function uji_t.ingest(p_text text, p_items jsonb) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  v := public.submit_incoming_message(p_text, 'PASTE', 'OTHER', '2026-12-19 20:00+08', '[UJI] GRUP', '[UJI] PENGIRIM', true, null);
  return public.apply_message_extraction((v ->> 'id')::uuid, 'rules-v2', p_items);
end $$;
create function uji_t.st(p jsonb, i integer) returns text language sql as
  $$ select coalesce(p -> 'items' -> i ->> 'status', p -> 'results' -> i ->> 'status') $$;
create function uji_t.codes(p jsonb, i integer) returns text language sql as $$
  select coalesce(string_agg(r ->> 'code', ','), '') from jsonb_array_elements(coalesce(p -> 'items' -> i -> 'reasons', p -> 'results' -> i -> 'reasons', '[]')) r $$;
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
grant execute on all functions in schema uji_t to anon, authenticated;

do $$
declare
  A text := 'a0000000-0000-4000-8000-0000000000a1'; C text := 'a0000000-0000-4000-8000-0000000000c1';
  K text := 'a0000000-0000-4000-8000-0000000000b1'; ST text := 'a0000000-0000-4000-8000-0000000000d1';
  fp0 text; r jsonb; r2 jsonb; c0 text; ev0 bigint; dv jsonb; dev uuid; pr jsonb; m jsonb; task uuid;
begin
  fp0 := uji_t.real_fp();
  -- [UJI] accounts that exist only inside this transaction
  insert into auth.users (id, email, aud, role) values
    (A::uuid, 'uji-admin@uji.invalid', 'authenticated', 'authenticated'), (C::uuid, 'uji-coord@uji.invalid', 'authenticated', 'authenticated'),
    (K::uuid, 'uji-creator@uji.invalid', 'authenticated', 'authenticated'), (ST::uuid, 'uji-staff@uji.invalid', 'authenticated', 'authenticated');
  insert into public.user_roles (user_id, role) values (A::uuid, 'admin'), (C::uuid, 'coordinator'), (K::uuid, 'activity_creator'), (ST::uuid, 'staff')
    on conflict do nothing;
  perform uji_t.ok('setup: device_auto_mode locked on Preview', not public._device_auto_allowed());

  -- ===== 1. valid operational messages still record (browser path, activity creator) =====
  perform uji_t.as_user('authenticated', K);
  r := uji_t.ingest(E'[UJI] JETTY 1\nBBA\nTB UJI TB 81\nBG UJI BG 81\n19-12-2026\n08:00 Arrival at Jetty\n08:30 Alongside',
    jsonb_build_array(uji_t.item('ARV', '08:00', '08:00 Arrival at Jetty', '{"tb":"UJI TB 81"}'), uji_t.item('AS', '08:30', '08:30 Alongside')));
  perform uji_t.ok('V1 ARV applied', uji_t.st(r, 0) = 'APPLIED', r::text);
  perform uji_t.ok('V2 A/S applied, HCI/IDS and Commenced Loading calculated', uji_t.st(r, 1) = 'APPLIED'
    and uji_t.nev('UJI BG 81', 'HCI_IDS') = 1 and uji_t.nev('UJI BG 81', 'COMM') = 1, r::text);
  r := uji_t.ingest(E'[UJI] BG UJI BG 81\n19-12-2026\n10:00 Stop loading hujan deras',
    jsonb_build_array(uji_t.item('STOP_LOADING', '10:00', '10:00 Stop loading hujan deras', '{"buyer":null,"jetty":null,"reason":"hujan deras"}')));
  perform uji_t.ok('V3 Stop Loading with reason applied', uji_t.st(r, 0) = 'APPLIED', r::text);
  r := uji_t.ingest(E'[UJI] BG UJI BG 81\n19-12-2026\n10:30 Continue loading Gunung 3',
    jsonb_build_array(uji_t.item('CONTINUE_LOADING', '10:30', '10:30 Continue loading Gunung 3', '{"buyer":null,"jetty":null,"gunung":3}')));
  perform uji_t.ok('V4 Continue Loading with Gunung applied', uji_t.st(r, 0) = 'APPLIED', r::text);

  -- ===== 2. F-1: forged readings are stopped by the database =====
  c0 := uji_t.counts();
  r := uji_t.ingest(E'[UJI] JETTY 1 BBA\nBG UJI BG 82\n19-12-2026\nETA arrival 18:00', jsonb_build_array(uji_t.item('ARV', '18:00', 'arrival 18:00', '{"bg":"UJI BG 82"}')));
  perform uji_t.ok('F1 ETA handed in as an arrival: REVIEW RENCANA_BUKAN_KEJADIAN', uji_t.codes(r, 0) like '%RENCANA_BUKAN_KEJADIAN%', r::text);
  r := uji_t.ingest(E'[UJI] BG UJI BG 81\n19-12-2026\nRencana stop loading 11:00 hujan',
    jsonb_build_array(uji_t.item('STOP_LOADING', '11:00', 'stop loading 11:00 hujan', '{"buyer":null,"jetty":null,"reason":"hujan"}')));
  perform uji_t.ok('F2 plan handed in as Stop Loading: REVIEW', uji_t.codes(r, 0) like '%RENCANA_BUKAN_KEJADIAN%', r::text);
  r := uji_t.ingest(E'[UJI] BG UJI BG 83\nJETTY 2 BC\n19-12-2026\nBelum sandar 09:00, antre',
    jsonb_build_array(uji_t.item('ARV', '09:00', 'sandar 09:00', '{"bg":"UJI BG 83","buyer":"BC","jetty":"2"}')));
  perform uji_t.ok('F3 waiting/queue ("belum sandar, antre"): REVIEW BELUM_TERJADI', uji_t.codes(r, 0) ~ 'BELUM_TERJADI', r::text);
  r := uji_t.ingest(E'[UJI] JETTY 1 BBA\nBG UJI BG 84\n19-12-2026\nArrival at anchorage 05:00',
    jsonb_build_array(uji_t.item('ARV', '05:00', 'Arrival at anchorage 05:00', '{"bg":"UJI BG 84"}')));
  perform uji_t.ok('F4 arrival at anchorage: REVIEW BUKAN_DI_JETTY', uji_t.codes(r, 0) like '%BUKAN_DI_JETTY%', r::text);
  r := uji_t.ingest(E'[UJI] BG UJI BG 81\n19-12-2026\n11:40 Stop loading hujan',
    jsonb_build_array(uji_t.item('STOP_LOADING', '12:40', '11:40 Stop loading hujan', '{"buyer":null,"jetty":null,"reason":"hujan"}')));
  perform uji_t.ok('F5 time not written in the evidence: REVIEW', uji_t.codes(r, 0) like '%JAM_TIDAK_TERTULIS_DI_BUKTI%', r::text);
  r := uji_t.ingest(E'[UJI] BG UJI BG 81\n19-12-2026\nStop loading 7.45 hujan',
    jsonb_build_array(uji_t.item('STOP_LOADING', '07:45', 'Stop loading 7.45 hujan', '{"buyer":null,"jetty":null,"reason":"hujan"}')));
  perform uji_t.ok('F6 unclear time "7.45": REVIEW JAM_TIDAK_PASTI', uji_t.codes(r, 0) like '%JAM_TIDAK_PASTI%', r::text);
  r := uji_t.ingest(E'[UJI] BG UJI BG 81\n19-12-2026\nSudah completed loading 12:00?',
    jsonb_build_array(uji_t.item('COMP', '12:00', 'completed loading 12:00', '{"buyer":null,"jetty":null}')));
  perform uji_t.ok('F7 a question: REVIEW KALIMAT_TANYA', uji_t.codes(r, 0) like '%KALIMAT_TANYA%', r::text);
  r := uji_t.ingest(E'[UJI] BG UJI BG 81\n19-12-2026\n11:30 Stop loading hujan',
    jsonb_build_array(uji_t.item('COMP', '11:30', '11:30 Stop loading hujan', '{"buyer":null,"jetty":null}')));
  perform uji_t.ok('F8 wrong event type for the line: REVIEW KATA_KEJADIAN_TIDAK_ADA', uji_t.codes(r, 0) like '%KATA_KEJADIAN_TIDAK_ADA%', r::text);
  r := uji_t.ingest(E'[UJI] JETTY 1 BBA\nBG UJI BG 081\n19-12-2026\n12:10 Arrival at Jetty',
    jsonb_build_array(uji_t.item('ARV', '12:10', '12:10 Arrival at Jetty', '{"bg":"UJI BG 081"}')));
  perform uji_t.ok('F9 look-alike barge (BG 081 vs BG 81): REVIEW NAMA_TONGKANG_MIRIP', uji_t.codes(r, 0) like '%NAMA_TONGKANG_MIRIP%', r::text);
  r := uji_t.ingest(E'[UJI] BG UJI BG 81\n19-12-2026\n23:00 Completed loading',
    jsonb_build_array(uji_t.item('COMP', '23:00', '23:00 Completed loading', '{"buyer":null,"jetty":null}')));
  perform uji_t.ok('F10 event after the send time: REVIEW WAKTU_SESUDAH_PESAN', uji_t.codes(r, 0) like '%WAKTU_SESUDAH_PESAN%', r::text);
  perform uji_t.ok('F11 no forged reading wrote an activity, event or berthing number', uji_t.counts() = c0, uji_t.counts() || ' vs ' || c0);

  -- ===== 3. disguised ETA =====
  c0 := uji_t.counts();
  r := uji_t.ingest(E'[UJI] JETTY 1 BBA BG UJI BG 85\n19-12-2026\nE\u200BTA 18:00 Arrival at Jetty', jsonb_build_array(uji_t.item('ARV', '18:00', E'E\u200BTA 18:00 Arrival at Jetty', '{"bg":"UJI BG 85"}')));
  perform uji_t.ok('E1 zero-width character inside ETA: REVIEW', uji_t.st(r, 0) = 'REVIEW', r::text);
  r := uji_t.ingest(E'[UJI] JETTY 1 BBA BG UJI BG 86\n19-12-2026\n\u0415\u0422\u0410 18:00 Arrival at Jetty', jsonb_build_array(uji_t.item('ARV', '18:00', E'\u0415\u0422\u0410 18:00 Arrival at Jetty', '{"bg":"UJI BG 86"}')));
  perform uji_t.ok('E2 Cyrillic look-alike ETA: REVIEW', uji_t.st(r, 0) = 'REVIEW', r::text);
  r := uji_t.ingest(E'[UJI] JETTY 1 BBA BG UJI BG 87\n19-12-2026\n\uFF25\uFF34\uFF21 18:00 Arrival at Jetty', jsonb_build_array(uji_t.item('ARV', '18:00', E'\uFF25\uFF34\uFF21 18:00 Arrival at Jetty', '{"bg":"UJI BG 87"}')));
  perform uji_t.ok('E3 full-width ETA: REVIEW', uji_t.st(r, 0) = 'REVIEW', r::text);
  r := uji_t.ingest(E'[UJI] JETTY 1 BBA BG UJI BG 88\n19-12-2026\nE.T.A 18:00 Arrival at Jetty', jsonb_build_array(uji_t.item('ARV', '18:00', 'E.T.A 18:00 Arrival at Jetty', '{"bg":"UJI BG 88"}')));
  perform uji_t.ok('E4 E.T.A with dots: REVIEW RENCANA_BUKAN_KEJADIAN', uji_t.st(r, 0) = 'REVIEW' and uji_t.codes(r, 0) like '%RENCANA_BUKAN_KEJADIAN%', r::text);
  perform uji_t.ok('E5 none of the disguised ETAs opened an activity', uji_t.counts() = c0, uji_t.counts() || ' vs ' || c0);

  -- ===== 4. several events in one message: each checked on its own =====
  r := uji_t.ingest(E'[UJI] JETTY 1 BBA BG UJI BG 81\n19-12-2026\n12:00 Stop Loading hujan\nETA 13:00 Continue Loading Gunung 2\n12:40 Continue Loading Gunung 4',
    jsonb_build_array(
      uji_t.item('STOP_LOADING', '12:00', '12:00 Stop Loading hujan', '{"reason":"hujan"}'),
      uji_t.item('CONTINUE_LOADING', '13:00', 'ETA 13:00 Continue Loading Gunung 2', '{"gunung":2}'),
      uji_t.item('CONTINUE_LOADING', '12:50', '12:40 Continue Loading Gunung 4', '{"gunung":4}'),
      uji_t.item('COMP', '12:00', '12:00 Stop Loading hujan'),
      uji_t.item('CONTINUE_LOADING', '12:40', '12:40 Continue Loading Gunung 4', '{"gunung":4}')));
  perform uji_t.ok('M1 multi-event: valid Stop and Continue applied, ETA line / forged time / wrong type to REVIEW',
    uji_t.st(r, 0) = 'APPLIED' and uji_t.st(r, 1) = 'REVIEW' and uji_t.st(r, 2) = 'REVIEW' and uji_t.st(r, 3) = 'REVIEW' and uji_t.st(r, 4) = 'APPLIED', r::text);
  perform uji_t.ok('M2 multi-event: message NEEDS_REVIEW with 3 review tasks', r ->> 'status' = 'NEEDS_REVIEW'
    and (select count(*) from public.review_tasks where message_id = (r ->> 'message_id')::uuid) = 3, r::text);

  -- ===== 5. replay / duplicates =====
  m := public.submit_incoming_message(E'[UJI] BG UJI BG 81\n19-12-2026\n14:10 Completed Loading', 'PASTE', 'OTHER', '2026-12-19 20:00+08', '[UJI] GRUP', null, true, null);
  r2 := public.submit_incoming_message(E'[UJI] BG UJI BG 81\n19-12-2026\n14:10 Completed Loading', 'PASTE', 'OTHER', '2026-12-19 20:00+08', '[UJI] GRUP', null, true, null);
  perform uji_t.ok('R1 the same message twice is stored once', (r2 ->> 'duplicate')::boolean and m ->> 'id' = r2 ->> 'id', r2::text);
  r := public.apply_message_extraction((m ->> 'id')::uuid, 'rules-v2', jsonb_build_array(uji_t.item('COMP', '14:10', '14:10 Completed Loading', '{"buyer":null,"jetty":null}')));
  r2 := public.apply_message_extraction((m ->> 'id')::uuid, 'rules-v2', jsonb_build_array(uji_t.item('COMP', '14:10', '14:10 Completed Loading', '{"buyer":null,"jetty":null}')));
  perform uji_t.ok('R2 applied once; replaying the readings returns the first result', uji_t.st(r, 0) = 'APPLIED' and (r2 ->> 'already_processed')::boolean
    and uji_t.nev('UJI BG 81', 'COMP') = 1, r2::text);
  r := uji_t.ingest(E'[UJI] UJI BG 81 Completed Loading 14:10 tgl 19-12-2026', jsonb_build_array(uji_t.item('COMP', '14:10', 'UJI BG 81 Completed Loading 14:10 tgl 19-12-2026', '{"buyer":null,"jetty":null}')));
  perform uji_t.ok('R3 same event in another message: DUPLICATE, no second event', uji_t.st(r, 0) = 'DUPLICATE' and uji_t.nev('UJI BG 81', 'COMP') = 1, r::text);
  m := public.submit_incoming_message(E'[UJI] JETTY 1 BBA BG UJI BG 89\n19-12-2026\nETA 18:00 Arrival at Jetty', 'PASTE', 'OTHER', '2026-12-19 20:00+08', null, null, true, null);
  r := public.apply_message_extraction((m ->> 'id')::uuid, 'rules-v2', jsonb_build_array(uji_t.item('ARV', '18:00', 'ETA 18:00 Arrival at Jetty', '{"bg":"UJI BG 89"}')));
  r2 := public.apply_message_extraction((m ->> 'id')::uuid, 'rules-v2', jsonb_build_array(uji_t.item('ARV', '18:00', '18:00 Arrival at Jetty', '{"bg":"UJI BG 89"}')));
  perform uji_t.ok('R4 stopped forgery cannot be retried with other readings', uji_t.st(r, 0) = 'REVIEW' and (r2 ->> 'already_processed')::boolean
    and not exists (select 1 from public.activities where bg_norm = 'UJI BG 89'), r2::text);

  -- ===== 6. direct INSERT and metadata forgery =====
  perform uji_t.expect_err('I1 operator cannot INSERT a message directly', $q$insert into public.incoming_messages (raw_text, channel, source_type, submitted_by, content_hash, sent_at)
    values ('[UJI] palsu', 'ANDROID', 'GROUP', auth.uid(), 'deadbeef', now() + interval '2 days')$q$, 'permission denied');
  perform uji_t.expect_err('I2 operator cannot INSERT a fake reading record', format('insert into public.ai_extractions (message_id, model, payload, created_by) values (%L, %L, %L, auth.uid())',
    m ->> 'id', 'claude-palsu', '{}'), 'permission denied');
  perform uji_t.expect_err('I3 operator cannot INSERT an evidence link', format('insert into public.activity_message_links (activity_id, message_id) values ((select id from public.activities limit 1), %L)', m ->> 'id'), 'permission denied');
  perform uji_t.expect_err('I4 operator cannot INSERT an event directly', format('insert into public.activity_events (activity_id, event_type, occurred_at) values ((select id from public.activities where bg_norm = %L), %L, now())', 'UJI BG 81', 'COMP'), 'permission denied');
  perform uji_t.expect_err('I5 processing result cannot be edited', format('update public.incoming_messages set processing_result = %L where id = %L', '{"applied":9}', m ->> 'id'), 'permission denied');
  perform uji_t.expect_err('I6 send time cannot be edited', format('update public.incoming_messages set sent_at = now() where id = %L', m ->> 'id'), 'permission denied');
  perform uji_t.expect_err('I7 raw text (evidence) cannot be edited', format('update public.incoming_messages set raw_text = %L where id = %L', '[UJI] diubah', m ->> 'id'), 'permission denied');
  perform uji_t.expect_err('I8 processed message status cannot be changed by hand', format('update public.incoming_messages set processing_status = %L where id = %L', 'FAILED', m ->> 'id'), 'STATUS_PROTECTED');
  perform uji_t.expect_err('I9 a browser cannot claim to be a phone', $q$select public.submit_incoming_message('[UJI] x', 'ANDROID')$q$, 'CHANNEL_INVALID');
  perform uji_t.expect_err('I10 operator cannot call the guard', $q$select public._reading_guard(null::public.incoming_messages, '{}'::jsonb)$q$, 'permission denied');
  perform uji_t.expect_err('I11 operator cannot call the unguarded apply', $q$select public._apply_extraction_item_unguarded(null::public.incoming_messages, now(), 0, '{}'::jsonb)$q$, 'permission denied');
  perform uji_t.as_user('anon', null);
  perform uji_t.expect_err('I12 anonymous cannot store messages', $q$select public.submit_incoming_message('[UJI] x')$q$, 'permission denied');
  perform uji_t.expect_err('I13 anonymous cannot apply readings', format('select public.apply_message_extraction(%L, %L, %L)', m ->> 'id', 'x', '[]'), 'permission denied');
  begin
    perform uji_t.ok('I14 anonymous sees no messages', (select count(*) from public.incoming_messages) = 0);
  exception when insufficient_privilege then perform uji_t.ok('I14 anonymous sees no messages', true, 'permission denied');
  end;

  -- ===== 7. Android REVIEW_ONLY =====
  perform uji_t.as_user('authenticated', A);
  dv := public.ingest_device_create('[UJI] HP audit Preview');
  dev := (dv ->> 'device_id')::uuid;
  perform public.ingest_device_add_group(dev, '[UJI] JETTYFLOW');
  perform uji_t.ok('D1 a new device is REVIEW_ONLY', (select apply_mode = 'REVIEW_ONLY' from public.ingest_devices where id = dev));
  perform uji_t.expect_err('D2 admin cannot create an AUTO device while locked', $q$select public.ingest_device_create('[UJI] HP 2', 'AUTO')$q$, 'AUTO_MODE_LOCKED');
  perform uji_t.expect_err('D3 admin cannot switch a device to AUTO while locked', format('select public.ingest_device_set_mode(%L, %L)', dev, 'AUTO'), 'AUTO_MODE_LOCKED');
  perform uji_t.expect_err('D4 admin cannot edit a device row directly', format('update public.ingest_devices set apply_mode = %L where id = %L', 'AUTO', dev), 'permission denied');
  perform uji_t.as_user('authenticated', C);
  perform uji_t.expect_err('D5 coordinator cannot switch a device to AUTO', format('select public.ingest_device_set_mode(%L, %L)', dev, 'AUTO'), 'FORBIDDEN');
  update public.app_settings set value = jsonb_set(value, '{allowed}', 'true') where key = 'device_auto_mode';
  perform uji_t.as_user('authenticated', K);
  perform uji_t.expect_err('D6 activity creator cannot switch a device to AUTO', format('select public.ingest_device_set_mode(%L, %L)', dev, 'AUTO'), 'FORBIDDEN');
  update public.app_settings set value = jsonb_set(value, '{allowed}', 'true') where key = 'device_auto_mode';
  perform uji_t.as_user('authenticated', ST);
  perform uji_t.expect_err('D7 staff cannot switch a device to AUTO', format('select public.ingest_device_set_mode(%L, %L)', dev, 'AUTO'), 'FORBIDDEN');
  update public.app_settings set value = jsonb_set(value, '{allowed}', 'true') where key = 'device_auto_mode';
  perform uji_t.expect_err('D8 nobody can add a second setting row', $q$insert into public.app_settings (key, value) values ('device_auto_mode_2', '{"allowed": true}')$q$, 'permission denied');
  perform uji_t.expect_err('D9 nobody can delete the setting', $q$delete from public.app_settings where key = 'device_auto_mode'$q$, 'permission denied');
  perform uji_t.as_user('anon', null);
  perform uji_t.expect_err('D10 anonymous cannot change the setting', $q$update public.app_settings set value = '{"allowed": true}' where key = 'device_auto_mode'$q$, 'permission denied');
  perform uji_t.expect_err('D11 anonymous cannot switch a device mode', format('select public.ingest_device_set_mode(%L, %L)', dev, 'AUTO'), 'permission denied');
  perform set_config('role', 'postgres', true);
  perform uji_t.ok('D12 lock still closed after coordinator, creator and staff update attempts', not public._device_auto_allowed());
  -- pair the [UJI] device, then push signed messages with readings chosen by the caller
  perform uji_t.as_user('anon', null);
  pr := public.ingest_device_pair(dv ->> 'pairing_code', '{"device_model":"[UJI] Preview"}');
  perform set_config('role', 'postgres', true);
  insert into uji_t.keys values ((pr ->> 'device_id')::uuid, pr ->> 'secret');
  c0 := uji_t.counts(); ev0 := (select count(*) from public.activity_events);
  perform uji_t.as_user('anon', null);
  r := uji_t.push(dev, jsonb_build_array(
      uji_t.msg('p1', E'[UJI] JETTY 2\nBC\nBG UJI BG 91\n19-12-2026\n09:00 Arrival at Jetty'),
      uji_t.msg('p2', E'BG UJI BG 81\n19-12-2026\n15:20 Continue Loading Gunung 5'),
      uji_t.msg('p3', E'[UJI] JETTY 1 BBA\nBG UJI BG 92\n19-12-2026\nETA arrival 18:00')),
    jsonb_build_object(
      'p1', jsonb_build_array(uji_t.item('ARV', '09:00', '09:00 Arrival at Jetty', '{"bg":"UJI BG 91","buyer":"BC","jetty":"2"}')),
      'p2', jsonb_build_array(uji_t.item('CONTINUE_LOADING', '15:20', '15:20 Continue Loading Gunung 5', '{"gunung":5,"buyer":null,"jetty":null}')),
      'p3', jsonb_build_array(uji_t.item('ARV', '18:00', 'arrival 18:00', '{"bg":"UJI BG 92"}'))));
  perform set_config('role', 'postgres', true);
  perform uji_t.ok('D13 signed phone push: every message NEEDS_REVIEW (valid ones too)',
    uji_t.st(r, 0) = 'NEEDS_REVIEW' and uji_t.st(r, 1) = 'NEEDS_REVIEW' and uji_t.st(r, 2) = 'NEEDS_REVIEW', r::text);
  perform uji_t.ok('D14 phone push recorded nothing (no activity, event, berthing number)', uji_t.counts() = c0
    and (select count(*) from public.activity_events) = ev0, uji_t.counts() || ' vs ' || c0);
  perform uji_t.ok('D15 every phone message has a review task with a shadow-mode reason (MODE_BAYANGAN / MODE_BAYANGAN_WAJIB)',
    (select count(*) from public.review_tasks t join public.incoming_messages mm on mm.id = t.message_id
     where mm.device_id = dev and (t.reasons @> '[{"code":"MODE_BAYANGAN"}]' or t.reasons @> '[{"code":"MODE_BAYANGAN_WAJIB"}]')) = 3,
    (select json_agg(json_build_object('bg', t.proposed_item ->> 'bg', 'ev', t.proposed_item ->> 'evidence', 'codes', (select json_agg(x ->> 'code') from jsonb_array_elements(t.reasons) x)))::text
     from public.review_tasks t join public.incoming_messages mm on mm.id = t.message_id where mm.device_id = dev));
  perform uji_t.ok('D16 forged ETA from a phone: its review task also names RENCANA_BUKAN_KEJADIAN',
    exists (select 1 from public.review_tasks t join public.incoming_messages mm on mm.id = t.message_id
     where mm.device_id = dev and mm.raw_text like '%ETA arrival 18:00%' and t.reasons @> '[{"code":"RENCANA_BUKAN_KEJADIAN"}]'),
    (select json_agg(json_build_object('bg', t.proposed_item ->> 'bg', 'ev', t.proposed_item ->> 'evidence', 'codes', (select json_agg(x ->> 'code') from jsonb_array_elements(t.reasons) x)))::text
     from public.review_tasks t join public.incoming_messages mm on mm.id = t.message_id where mm.device_id = dev));
  -- a device that said AUTO before 0008 (like the revoked one on Preview) is still held by the lock
  update public.ingest_devices set apply_mode = 'AUTO' where id = dev;
  c0 := uji_t.counts();
  perform uji_t.as_user('anon', null);
  r := uji_t.push(dev, jsonb_build_array(uji_t.msg('p4', E'BG UJI BG 81\n19-12-2026\n15:40 Continue Loading Gunung 6')),
    jsonb_build_object('p4', jsonb_build_array(uji_t.item('CONTINUE_LOADING', '15:40', '15:40 Continue Loading Gunung 6', '{"gunung":6,"buyer":null,"jetty":null}'))));
  perform set_config('role', 'postgres', true);
  perform uji_t.ok('D17 an old AUTO device is still held: NEEDS_REVIEW, nothing recorded', uji_t.st(r, 0) = 'NEEDS_REVIEW' and uji_t.counts() = c0, r::text);
  perform uji_t.as_user('anon', null);
  perform uji_t.expect_err('D18 replay of a signed push with a wrong signature refused', format('select public.ingest_device_push(%L, %s, %L, %L, %L, %L, %L)',
    dev, uji_t.now_ms(), 'aaaabbbbccccdddd', '{"v":1,"items":[]}', repeat('a', 64), 'rules-v2', '{}'), 'UNAUTHORIZED');

  -- ===== 8. a person still decides =====
  perform set_config('role', 'postgres', true);
  select id into task from public.review_tasks where proposed_item ->> 'bg' = 'UJI BG 91' limit 1;
  perform uji_t.as_user('authenticated', K);
  perform uji_t.expect_err('H1 an activity creator cannot approve a review', format('select public.resolve_review_task(%L, %L)', task, 'APPROVE'), 'FORBIDDEN');
  perform uji_t.as_user('authenticated', C);
  r := public.resolve_review_task(task, 'APPROVE');
  perform set_config('role', 'postgres', true);
  perform uji_t.ok('H2 coordinator approves the phone arrival: activity created', exists (select 1 from public.activities where bg_norm = 'UJI BG 91'), r::text);
  perform uji_t.ok('H3 no event recorded twice', not exists (select 1 from public.activity_events group by activity_id, event_type, occurred_at having count(*) > 1));
  perform uji_t.ok('H4 every UJI event has a source message link', not exists (select 1 from public.activity_events e join public.activities a on a.id = e.activity_id
    where a.bg_norm like 'UJI %' and e.event_type in ('ARV','AS','STOP_LOADING','CONTINUE_LOADING','COMP')
    and not exists (select 1 from public.activity_message_links l where l.activity_id = a.id)));

  -- ===== 9. real data untouched during the run =====
  perform uji_t.ok('Z1 real (non-test) operational rows unchanged during the test run', uji_t.real_fp() = fp0);
end $$;

-- Always roll back: report the results through the exception.
do $$ begin
  raise exception 'UJI_RESULTS %', (select json_build_object('pass', count(*) filter (where ok), 'fail', count(*) filter (where not ok),
    'rows', json_agg(json_build_object('n', n, 'name', name, 'ok', ok, 'detail', case when ok then null else detail end) order by n)) from uji_t.results);
end $$;
