-- Tests for migration 0008 (reading guard, F-1). Throw-away database with 0000–0008 applied.
-- All barge, tug and group names are test data ("UJI ...", "[UJI] ..."). Run from the repository root:
--   psql -d <db> -q -t -A -f docs/jettflow/db-tests/dbtest_guard.sql | grep -E '\|f\||^[0-9]+\|[0-9]+\|[0-9]+$'
\set ON_ERROR_STOP 0
\pset pager off
create schema if not exists t;
drop table if exists t.results;
create table t.results (n serial, name text, ok boolean, detail text);
grant usage on schema t to anon, authenticated; grant all on t.results to anon, authenticated;
grant usage on sequence t.results_n_seq to anon, authenticated;
create or replace function t.ok(p_name text, p_ok boolean, p_detail text default '') returns void language sql as $$ insert into t.results(name, ok, detail) values (p_name, coalesce(p_ok,false), p_detail) $$;
create or replace function t.expect_err(p_name text, p_sql text, p_expect text) returns void language plpgsql as $$
begin
  execute p_sql;
  insert into t.results(name, ok, detail) values (p_name, false, 'no error raised');
exception when others then
  insert into t.results(name, ok, detail) values (p_name, position(lower(p_expect) in lower(sqlerrm)) > 0, sqlerrm);
end $$;
create table if not exists t.keys (device_id uuid primary key, secret text);
grant all on t.keys to anon, authenticated;
create or replace function t.now_ms() returns bigint language sql as $$ select (extract(epoch from clock_timestamp()) * 1000)::bigint $$;
create or replace function t.nonce() returns text language sql as $$ select replace(gen_random_uuid()::text, '-', '') $$;
create or replace function t.sig(p_dev uuid, p_ts bigint, p_nonce text, p_body text) returns text language sql security definer as $$
  select encode(extensions.hmac(convert_to(p_dev::text || E'\n' || p_ts::text || E'\n' || p_nonce || E'\n' || p_body, 'UTF8'),
    decode((select secret from t.keys where device_id = p_dev), 'base64'), 'sha256'), 'hex')
$$;
-- A signed call straight to the database function, with readings chosen by the caller (the F-1 attack).
create or replace function t.push(p_dev uuid, p_items jsonb, p_readings jsonb default '{}'::jsonb) returns jsonb
language plpgsql as $$
declare v_ts bigint := t.now_ms(); v_nonce text := t.nonce(); v_body text := jsonb_build_object('v', 1, 'items', p_items)::text;
begin
  return public.ingest_device_push(p_dev, v_ts, v_nonce, v_body, t.sig(p_dev, v_ts, v_nonce, v_body), 'rules-v2', p_readings);
end $$;
create or replace function t.msg(p_id text, p_text text) returns jsonb language sql as $$
  select jsonb_build_object('kind', 'message', 'id', p_id, 'app', 'com.whatsapp.w4b', 'group', true, 'group_title', '[UJI] JETTYFLOW',
    'sender', 'UJI Operator', 'text', p_text, 'posted_at', t.now_ms() - 60000, 'truncated', false,
    -- Since Phase 3A (migration 0011) a phone message must carry the WhatsApp group id of its chat.
    'group_key', '120363000000000001@g.us')
$$;
create or replace function t.item(p_type text, p_time text, p_evidence text, p_extra jsonb default '{}') returns jsonb
language sql as $$
  select jsonb_build_object('event_type', p_type, 'time', p_time, 'date', '2026-12-19', 'confidence', 'high', 'evidence', p_evidence,
    'bg', 'UJI BG 81', 'buyer', 'BBA', 'jetty', '1') || p_extra
$$;
-- Browser path: an operator stores a message and hands in readings (what apply_message_extraction allows).
create or replace function t.ingest(p_text text, p_items jsonb) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  v := public.submit_incoming_message(p_text, 'PASTE', 'OTHER', '2026-12-19 20:00+08', 'UJI GRUP', 'UJI PENGIRIM', true, null);
  return t.full(public.apply_message_extraction((v ->> 'id')::uuid, 'rules-v2', p_items));
end $$;
create or replace function t.codes(p jsonb, i integer) returns text language sql as $$
  select string_agg(r ->> 'code', ',') from jsonb_array_elements(coalesce(p -> 'items' -> i -> 'reasons', p -> 'results' -> i -> 'reasons', '[]')) r
$$;
create or replace function t.counts() returns text language sql security definer as $$
  select (select count(*) from public.activities) || '/' || (select count(*) from public.activity_events) || '/'
    || (select coalesce(string_agg(last_number::text, ',' order by buyer_id), '') from public.berthing_sequences)
$$;
-- Owner view of review_tasks, only for checking what was stored while signed in as an operator.
-- Since 0009 only admin and coordinator read review_tasks through RLS (see dbtest_review_rls.sql).
create or replace function t.review_tasks_all() returns setof public.review_tasks
language sql stable security definer set search_path = public as $$ select * from public.review_tasks $$;
-- The result the database stored for a message, read as the owner. Since 0010 the answer of
-- apply_message_extraction to an operator who is not a reviewer leaves out review details
-- (tested in dbtest_message_privacy.sql); these checks are about what the database decided.
create or replace function t.full(p jsonb) returns jsonb
language sql volatile security definer set search_path = public as $$
  select case when p ? 'message_id' then
    coalesce((select processing_result from public.incoming_messages where id = (p ->> 'message_id')::uuid), p)
    || case when p ? 'already_processed' then jsonb_build_object('already_processed', p -> 'already_processed') else '{}'::jsonb end
  else p end $$;
grant execute on all functions in schema t to anon, authenticated;

reset role;
insert into public.buyers (code, name) values ('BBA','PT. BERAU BARA ABADI'), ('BC','PT. BERAU COAL');
insert into public.jetties (code, number, name) values ('J1',1,'JETTY 1'), ('J2',2,'JETTY 2');
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-0000000000a1','admin@x'), ('00000000-0000-0000-0000-0000000000c1','coord@x'),
 ('00000000-0000-0000-0000-0000000000b1','creator@x');
insert into public.user_roles (user_id, role) values
 ('00000000-0000-0000-0000-0000000000a1','admin'), ('00000000-0000-0000-0000-0000000000c1','coordinator'),
 ('00000000-0000-0000-0000-0000000000b1','activity_creator');
\i docs/jettflow/proposed-migrations/0004b_seed_december_2026_berthing.sql
\set A '''00000000-0000-0000-0000-0000000000a1'''
\set C '''00000000-0000-0000-0000-0000000000c1'''
\set K1 '''00000000-0000-0000-0000-0000000000b1'''

select t.ok('setting device_auto_mode starts locked', (select (value ->> 'allowed')::boolean = false from public.app_settings where key = 'device_auto_mode'));

-- ===== browser path: a real operational message still records =====
set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);
select t.ingest(E'[UJI] JETTY 1 BBA\nBG UJI BG 81\n19-12-2026\n08:00 Arrival at Jetty',
  jsonb_build_array(t.item('ARV', '08:00', '08:00 Arrival at Jetty'))) as r1 \gset
select t.ok('valid ARV still applied', :'r1'::jsonb -> 'items' -> 0 ->> 'status' = 'APPLIED', :'r1');
select t.ingest(E'[UJI] BG UJI BG 81\n19-12-2026\n09:00 Alongside',
  jsonb_build_array(t.item('AS', '09:00', '09:00 Alongside', '{"buyer":null,"jetty":null}'))) as r2 \gset
select t.ok('valid A/S still applied, HCI and COMM calculated',
  :'r2'::jsonb -> 'items' -> 0 ->> 'status' = 'APPLIED'
  and (select count(*) from public.activity_events e join public.activities a on a.id = e.activity_id where a.bg_norm = 'UJI BG 81' and e.event_type in ('HCI_IDS','COMM')) = 2, :'r2');
select t.ingest(E'[UJI] BG UJI BG 81\n19-12-2026\n10:00 Stop loading hujan deras',
  jsonb_build_array(t.item('STOP_LOADING', '10:00', '10:00 Stop loading hujan deras', '{"buyer":null,"jetty":null,"reason":"hujan deras"}'))) as r3 \gset
select t.ok('valid Stop Loading with its reason still applied', :'r3'::jsonb -> 'items' -> 0 ->> 'status' = 'APPLIED', :'r3');
select t.ingest(E'[UJI] BG UJI BG 81\n19-12-2026\n10:20 Stop loading menunggu assist tug',
  jsonb_build_array(t.item('STOP_LOADING', '10:20', '10:20 Stop loading menunggu assist tug', '{"buyer":null,"jetty":null,"reason":"menunggu assist tug"}'))) as r3b \gset
select t.ok('a waiting word AFTER Stop Loading is the reason: applied', :'r3b'::jsonb -> 'items' -> 0 ->> 'status' = 'APPLIED', :'r3b');
select t.ingest(E'[UJI] BG UJI BG 81\n19-12-2026\n10:30 Continue loading Gunung 3',
  jsonb_build_array(t.item('CONTINUE_LOADING', '10:30', '10:30 Continue loading Gunung 3', '{"buyer":null,"jetty":null,"gunung":3}'))) as r4 \gset
select t.ok('valid Continue Loading with Gunung still applied', :'r4'::jsonb -> 'items' -> 0 ->> 'status' = 'APPLIED', :'r4');

-- ===== browser path: forged readings are stopped by the database (F-1) =====
select t.counts() as before_forged \gset
select t.ingest(E'[UJI] JETTY 1 BBA\nBG UJI BG 82\n19-12-2026\nETA arrival 18:00',
  jsonb_build_array(t.item('ARV', '18:00', 'arrival 18:00', '{"bg":"UJI BG 82"}'))) as f1 \gset
select t.ok('ETA handed in as an arrival: REVIEW, reason RENCANA_BUKAN_KEJADIAN', t.codes(:'f1', 0) like '%RENCANA_BUKAN_KEJADIAN%', :'f1');
select t.ingest(E'[UJI] BG UJI BG 81\n19-12-2026\nRencana stop loading 11:00 hujan',
  jsonb_build_array(t.item('STOP_LOADING', '11:00', 'stop loading 11:00 hujan', '{"buyer":null,"jetty":null,"reason":"hujan"}'))) as f2 \gset
select t.ok('plan handed in as Stop Loading: REVIEW', t.codes(:'f2', 0) like '%RENCANA_BUKAN_KEJADIAN%', :'f2');
select t.ingest(E'[UJI] BG UJI BG 83\nJETTY 2 BC\n19-12-2026\nBelum sandar 09:00, antre',
  jsonb_build_array(t.item('ARV', '09:00', 'sandar 09:00', '{"bg":"UJI BG 83","buyer":"BC","jetty":"2"}'))) as f3 \gset
select t.ok('"belum sandar" handed in: REVIEW (BELUM_TERJADI / KATA_KEJADIAN_TIDAK_ADA)', t.codes(:'f3', 0) ~ 'BELUM_TERJADI', :'f3');
select t.ingest(E'[UJI] JETTY 1 BBA\nBG UJI BG 84\n19-12-2026\nArrival at anchorage 05:00',
  jsonb_build_array(t.item('ARV', '05:00', 'Arrival at anchorage 05:00', '{"bg":"UJI BG 84"}'))) as f4 \gset
select t.ok('arrival at anchorage: REVIEW BUKAN_DI_JETTY', t.codes(:'f4', 0) like '%BUKAN_DI_JETTY%', :'f4');
select t.ingest(E'[UJI] BBA BG UJI BG 85\n19-12-2026\n08:00 Arrival',
  jsonb_build_array(t.item('ARV', '08:00', '08:00 Arrival', '{"bg":"UJI BG 85","jetty":null}'))) as f5 \gset
select t.ok('arrival without a jetty: REVIEW JETTY_TIDAK_DISEBUT', t.codes(:'f5', 0) like '%JETTY_TIDAK_DISEBUT%', :'f5');
select t.ingest(E'[UJI] BG UJI BG 81\n19-12-2026\n11:30 Stop loading hujan',
  jsonb_build_array(t.item('COMP', '11:30', '11:30 Stop loading hujan', '{"buyer":null,"jetty":null}'))) as f6 \gset
select t.ok('wrong event type for the line: REVIEW KATA_KEJADIAN_TIDAK_ADA', t.codes(:'f6', 0) like '%KATA_KEJADIAN_TIDAK_ADA%', :'f6');
select t.ingest(E'[UJI] BG UJI BG 81\n19-12-2026\n11:40 Stop loading hujan',
  jsonb_build_array(t.item('STOP_LOADING', '12:40', '11:40 Stop loading hujan', '{"buyer":null,"jetty":null,"reason":"hujan"}'))) as f7 \gset
select t.ok('time not written in the evidence: REVIEW', t.codes(:'f7', 0) like '%JAM_TIDAK_TERTULIS_DI_BUKTI%', :'f7');
select t.ingest(E'[UJI] BG UJI BG 81\n19-12-2026\nStop loading 7.45 hujan',
  jsonb_build_array(t.item('STOP_LOADING', '07:45', 'Stop loading 7.45 hujan', '{"buyer":null,"jetty":null,"reason":"hujan"}'))) as f8 \gset
select t.ok('"7.45" without pagi/malam: REVIEW JAM_TIDAK_PASTI', t.codes(:'f8', 0) like '%JAM_TIDAK_PASTI%', :'f8');
select t.ingest(E'[UJI] BG UJI BG 81\n11:50 Stop loading hujan',
  jsonb_build_array(t.item('STOP_LOADING', '11:50', '11:50 Stop loading hujan', '{"buyer":null,"jetty":null,"reason":"hujan","date":"2026-12-18"}'))) as f9 \gset
select t.ok('date not written in the message: REVIEW TANGGAL_TIDAK_TERTULIS', t.codes(:'f9', 0) like '%TANGGAL_TIDAK_TERTULIS%', :'f9');
select t.ingest(E'[UJI] BG UJI BG 81\n19-12-2026\nSudah completed loading 12:00?',
  jsonb_build_array(t.item('COMP', '12:00', 'completed loading 12:00', '{"buyer":null,"jetty":null}'))) as f10 \gset
select t.ok('a question: REVIEW KALIMAT_TANYA', t.codes(:'f10', 0) like '%KALIMAT_TANYA%', :'f10');
select t.ingest(E'[UJI] JETTY 1 BBA\nBG UJI BG 081\n19-12-2026\n12:10 Arrival at Jetty',
  jsonb_build_array(t.item('ARV', '12:10', '12:10 Arrival at Jetty', '{"bg":"UJI BG 081"}'))) as f11 \gset
select t.ok('look-alike of an active barge (BG 081 / BG 81): REVIEW NAMA_TONGKANG_MIRIP', t.codes(:'f11', 0) like '%NAMA_TONGKANG_MIRIP%', :'f11');
select t.ingest(E'[UJI] BG UJI BG 81\n19-12-2026\n23:00 Completed loading',
  jsonb_build_array(t.item('COMP', '23:00', '23:00 Completed loading', '{"buyer":null,"jetty":null}'))) as f12 \gset
select t.ok('event after the send time (20:00): REVIEW WAKTU_SESUDAH_PESAN', t.codes(:'f12', 0) like '%WAKTU_SESUDAH_PESAN%', :'f12');
select t.ok('no forged reading wrote an activity, an event or a berthing number', t.counts() = :'before_forged', t.counts() || ' vs ' || :'before_forged');
select t.ok('forged readings are kept as review tasks with their proposal',
  (select count(*) from t.review_tasks_all() where proposed_item ->> 'evidence' in ('arrival 18:00', 'sandar 09:00', 'Arrival at anchorage 05:00')) = 3);

-- ===== the guard and its helpers are internal =====
select t.expect_err('operators cannot call the guard', $$select public._reading_guard(null::public.incoming_messages, '{}'::jsonb)$$, 'permission denied');
select t.expect_err('operators cannot call the unguarded apply', $$select public._apply_extraction_item_unguarded(null::public.incoming_messages, now(), 0, '{}'::jsonb)$$, 'permission denied');
set role anon; select set_config('request.jwt.claim.sub', '', false);
select t.expect_err('anonymous cannot call the guard', $$select public._reading_guard(null::public.incoming_messages, '{}'::jsonb)$$, 'permission denied');

-- ===== devices: shadow mode by default, AUTO locked =====
set role authenticated; select set_config('request.jwt.claim.sub', :A, false);
select public.ingest_device_create('HP uji guard') as created \gset
select (:'created'::jsonb ->> 'device_id') as dev \gset
select (:'created'::jsonb ->> 'pairing_code') as code \gset
select t.ok('new device defaults to REVIEW_ONLY', (select apply_mode = 'REVIEW_ONLY' from public.ingest_devices where id = :'dev'));
select t.expect_err('AUTO refused at creation while locked', $$select public.ingest_device_create('HP uji 2', 'AUTO')$$, 'AUTO_MODE_LOCKED');
select t.expect_err('switching to AUTO refused while locked', format('select public.ingest_device_set_mode(%L, %L)', :'dev', 'AUTO'), 'AUTO_MODE_LOCKED');
select public.ingest_device_add_group(:'dev', '[UJI] JETTYFLOW') as g1 \gset
set role anon; select set_config('request.jwt.claim.sub', '', false);
select public.ingest_device_pair(:'code', '{"device_model":"UJI Pixel"}') as paired \gset
reset role;
insert into t.keys values ((:'paired'::jsonb ->> 'device_id')::uuid, :'paired'::jsonb ->> 'secret');
-- A device made before 0008 may still say AUTO: the lock holds anyway.
update public.ingest_devices set apply_mode = 'AUTO' where id = :'dev';

select t.counts() as before_device \gset
set role anon;
select t.push(:'dev'::uuid, jsonb_build_array(t.msg('d1', E'[UJI] BG UJI BG 81\n19-12-2026\n12:30 Continue loading Gunung 4')),
  jsonb_build_object('d1', jsonb_build_array(t.item('CONTINUE_LOADING', '12:30', '12:30 Continue loading Gunung 4', '{"buyer":null,"jetty":null,"gunung":4}')))) as d1 \gset
reset role;
select t.ok('locked: even a valid reading from an AUTO device goes to review (MODE_BAYANGAN_WAJIB)',
  :'d1'::jsonb -> 'results' -> 0 ->> 'status' = 'NEEDS_REVIEW' and t.counts() = :'before_device', :'d1');
select t.ok('locked: reason MODE_BAYANGAN_WAJIB stored',
  exists (select 1 from public.review_tasks where reasons @> '[{"code":"MODE_BAYANGAN_WAJIB"}]'));

-- ===== who may unlock =====
set role authenticated; select set_config('request.jwt.claim.sub', :C, false);
update public.app_settings set value = jsonb_set(value, '{allowed}', 'true') where key = 'device_auto_mode';
reset role;
select t.ok('a coordinator cannot unlock automatic mode', (select (value ->> 'allowed')::boolean = false from public.app_settings where key = 'device_auto_mode'));
set role authenticated; select set_config('request.jwt.claim.sub', :A, false);
update public.app_settings set value = jsonb_set(value, '{allowed}', 'true') where key = 'device_auto_mode';
reset role;
select t.ok('an admin can unlock automatic mode', (select (value ->> 'allowed')::boolean from public.app_settings where key = 'device_auto_mode'));

set role anon;
select t.push(:'dev'::uuid, jsonb_build_array(t.msg('d2', E'[UJI] BG UJI BG 81\n19-12-2026\n12:40 Continue loading Gunung 4')),
  jsonb_build_object('d2', jsonb_build_array(t.item('CONTINUE_LOADING', '12:40', '12:40 Continue loading Gunung 4', '{"buyer":null,"jetty":null,"gunung":4}')))) as d2 \gset
select t.push(:'dev'::uuid, jsonb_build_array(t.msg('d3', E'[UJI] JETTY 2 BC\nBG UJI BG 86\n19-12-2026\n08:00 Arrival at Jetty')),
  jsonb_build_object('d3', jsonb_build_array(t.item('ARV', '08:00', '08:00 Arrival at Jetty', '{"bg":"UJI BG 86","buyer":"BC","jetty":"2"}')))) as d3 \gset
select t.push(:'dev'::uuid, jsonb_build_array(t.msg('d4', E'[UJI] JETTY 1 BBA\nBG UJI BG 87\n19-12-2026\nETA arrival 18:00')),
  jsonb_build_object('d4', jsonb_build_array(t.item('ARV', '18:00', 'arrival 18:00', '{"bg":"UJI BG 87"}')))) as d4 \gset
select t.push(:'dev'::uuid, jsonb_build_array(t.msg('d5', E'[UJI] BG UJI BG 81\n19-12-2026\nNext completed loading 13:00')),
  jsonb_build_object('d5', jsonb_build_array(t.item('COMP', '13:00', 'completed loading 13:00', '{"buyer":null,"jetty":null}')))) as d5 \gset
reset role;
select t.ok('unlocked: a valid Continue from the phone is recorded', :'d2'::jsonb -> 'results' -> 0 ->> 'status' = 'PROCESSED', :'d2');
select t.ok('unlocked: an arrival from the phone still goes to review (ARV_DARI_HP_PERLU_REVIEW)',
  :'d3'::jsonb -> 'results' -> 0 ->> 'status' = 'NEEDS_REVIEW' and not exists (select 1 from public.activities where bg_norm = 'UJI BG 86'), :'d3');
select t.ok('F-1 replay: signed device with a forged ETA arrival is stopped', :'d4'::jsonb -> 'results' -> 0 ->> 'status' = 'NEEDS_REVIEW'
  and not exists (select 1 from public.activities where bg_norm = 'UJI BG 87')
  and exists (select 1 from public.review_tasks where proposed_item ->> 'bg' = 'UJI BG 87' and reasons @> '[{"code":"RENCANA_BUKAN_KEJADIAN"}]'), :'d4');
select t.ok('F-1 replay: signed device with a forged "next" completion is stopped', :'d5'::jsonb -> 'results' -> 0 ->> 'status' = 'NEEDS_REVIEW'
  and not exists (select 1 from public.activity_events e join public.activities a on a.id = e.activity_id where a.bg_norm = 'UJI BG 81' and e.event_type = 'COMP'), :'d5');

-- ===== a person can still decide =====
select id as arv_task from public.review_tasks where proposed_item ->> 'bg' = 'UJI BG 86' \gset
set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);
select t.expect_err('an activity creator cannot approve', format('select public.resolve_review_task(%L, %L)', :'arv_task', 'APPROVE'), 'FORBIDDEN');
select set_config('request.jwt.claim.sub', :C, false);
select public.resolve_review_task(:'arv_task', 'APPROVE') as approved \gset
reset role;
select t.ok('a coordinator approves the phone arrival: activity created', exists (select 1 from public.activities where bg_norm = 'UJI BG 86'), :'approved');
select t.ok('no event was written twice', not exists (
  select 1 from public.activity_events group by activity_id, event_type, occurred_at having count(*) > 1));

select n, name, ok, detail from t.results where not ok order by n;
select count(*) filter (where ok) || '|' || count(*) filter (where not ok) || '|' || count(*) from t.results;
