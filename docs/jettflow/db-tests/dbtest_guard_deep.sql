-- Deep audit of migration 0008 (Tahap 3 final round). Throw-away database with 0000–0008 applied.
-- All names are test data ("UJI ...", "[UJI] ..."). Run from the repository root:
--   psql -d <db> -q -t -A -f docs/jettflow/db-tests/dbtest_guard_deep.sql | grep -E '\|f\||^[0-9]+\|[0-9]+\|[0-9]+$'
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

create or replace function t.st(p jsonb, i integer) returns text language sql as $$
  select coalesce(p -> 'items' -> i ->> 'status', p -> 'results' -> i ->> 'status') $$;
create or replace function t.nev(p_bg text, p_type text) returns bigint language sql security definer as $$
  select count(*) from public.activity_events e join public.activities a on a.id = e.activity_id
  where a.bg_norm = public.norm_name(p_bg) and e.event_type = p_type $$;
grant execute on all functions in schema t to anon, authenticated;

-- ===== setup: one activity at work (operator path, real-looking readings) =====
set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);
select t.ingest(E'[UJI] JETTY 1\nBBA\nTB UJI TB 81\nBG UJI BG 81\n19-12-2026\n10:00 Arrival at Jetty\n10:30 Alongside',
  jsonb_build_array(t.item('ARV', '10:00', '10:00 Arrival at Jetty', '{"tb":"UJI TB 81"}'), t.item('AS', '10:30', '10:30 Alongside'))) as s0 \gset
select t.ok('setup: ARV and A/S applied', t.st(:'s0', 0) = 'APPLIED' and t.st(:'s0', 1) = 'APPLIED', :'s0');

-- ===== D1. every item of a message is checked on its own =====
select t.counts() as c_d1 \gset
select t.ingest(E'[UJI] JETTY 1 BBA BG UJI BG 81\n19-12-2026\n12:00 Stop Loading hujan\nETA 13:00 Continue Loading Gunung 2\n12:40 Continue Loading Gunung 3',
  jsonb_build_array(
    t.item('STOP_LOADING', '12:00', '12:00 Stop Loading hujan', '{"reason":"hujan"}'),
    t.item('CONTINUE_LOADING', '13:00', 'ETA 13:00 Continue Loading Gunung 2', '{"gunung":2}'),
    t.item('CONTINUE_LOADING', '12:50', '12:40 Continue Loading Gunung 3', '{"gunung":3}'),
    t.item('COMP', '12:00', '12:00 Stop Loading hujan'),
    t.item('CONTINUE_LOADING', '12:40', '12:40 Continue Loading Gunung 3', '{"gunung":3}'))) as d1 \gset
select t.ok('D1 valid stop applied', t.st(:'d1', 0) = 'APPLIED', :'d1');
select t.ok('D1 planned continue (ETA) in the same message stopped', t.st(:'d1', 1) = 'REVIEW' and t.codes(:'d1', 1) like '%RENCANA_BUKAN_KEJADIAN%', :'d1');
select t.ok('D1 forged time in the same message stopped', t.st(:'d1', 2) = 'REVIEW' and t.codes(:'d1', 2) like '%JAM_TIDAK_TERTULIS_DI_BUKTI%', :'d1');
select t.ok('D1 wrong event type on a stop line stopped', t.st(:'d1', 3) = 'REVIEW' and t.codes(:'d1', 3) like '%KATA_KEJADIAN_TIDAK_ADA%', :'d1');
select t.ok('D1 valid continue applied', t.st(:'d1', 4) = 'APPLIED', :'d1');
select t.ok('D1 exactly one stop and one continue (Gunung 3, 12:40) recorded', t.nev('UJI BG 81', 'STOP_LOADING') = 1
  and t.nev('UJI BG 81', 'CONTINUE_LOADING') = 1 and t.nev('UJI BG 81', 'COMP') = 0
  and (select gunung = 3 and occurred_at = '2026-12-19 12:40+08' from public.activity_events where event_type = 'CONTINUE_LOADING'));
select t.ok('D1 message NEEDS_REVIEW, three review tasks', (:'d1'::jsonb ->> 'status') = 'NEEDS_REVIEW'
  and (select count(*) from t.review_tasks_all() where message_id = (:'d1'::jsonb ->> 'message_id')::uuid) = 3);

-- ===== D2. no alias or format slips past the guard =====
select t.counts() as c_d2 \gset
select t.ingest(E'[UJI] JETTY 1 BBA BG UJI BG 81\n19-12-2026\n14:00 Completed Loading',
  jsonb_build_array(
    t.item('Completed Loading', '14:00', '14:00 Completed Loading'),
    t.item('comp ', '14.00', '14:00 Completed Loading'),
    t.item('COMP', '14:00:00', '14:00 Completed Loading'),
    t.item('COMP', '14:00', '14:00 Completed Loading', '{"date":"19-12-2026"}'),
    t.item('COMP', '14:00', '14:00 Completed Loading', '{"date":"2026-12-19T00:00:00"}'),
    t.item('COMP', '14:00', '14:00 Completed Loading', '{"confidence":"HIGH"}'),
    '"COMP 14:00"'::jsonb)) as d2 \gset
select t.ok('D2 aliases, odd time and date formats, other confidence words, non-objects: all to review',
  t.st(:'d2', 0) = 'REVIEW' and t.st(:'d2', 1) = 'REVIEW' and t.st(:'d2', 2) = 'REVIEW' and t.st(:'d2', 3) = 'REVIEW'
  and t.st(:'d2', 4) = 'REVIEW' and t.st(:'d2', 5) = 'REVIEW' and t.st(:'d2', 6) = 'REVIEW', :'d2');
select t.ok('D2 nothing recorded', t.counts() = :'c_d2' and t.nev('UJI BG 81', 'COMP') = 0);
select t.expect_err('D2 more than 50 readings refused',
  $$select t.ingest('[UJI] x', (select jsonb_agg(t.item('COMP', '14:00', 'x')) from generate_series(1, 51)))$$, 'TOO_MANY_ITEMS');

-- ===== D3. duplicates =====
select public.submit_incoming_message(E'[UJI] BG UJI BG 81\n19-12-2026\n14:10 Completed Loading', 'PASTE', 'OTHER', '2026-12-19 20:00+08', 'UJI GRUP', null, true, null) as d3a \gset
select public.submit_incoming_message(E'[UJI] BG UJI BG 81\n19-12-2026\n14:10 Completed Loading', 'PASTE', 'OTHER', '2026-12-19 20:00+08', 'UJI GRUP', null, true, null) as d3b \gset
select t.ok('D3 the same message twice is stored once', (:'d3b'::jsonb ->> 'duplicate')::boolean and (:'d3a'::jsonb ->> 'id') = (:'d3b'::jsonb ->> 'id'));
select public.apply_message_extraction((:'d3a'::jsonb ->> 'id')::uuid, 'rules-v2', jsonb_build_array(t.item('COMP', '14:10', '14:10 Completed Loading', '{"buyer":null,"jetty":null}'))) as d3c \gset
select public.apply_message_extraction((:'d3a'::jsonb ->> 'id')::uuid, 'rules-v2', jsonb_build_array(t.item('COMP', '14:10', '14:10 Completed Loading', '{"buyer":null,"jetty":null}'))) as d3d \gset
select t.ok('D3 applied once; applying again returns the first result', t.st(:'d3c', 0) = 'APPLIED' and (:'d3d'::jsonb ->> 'already_processed')::boolean
  and t.nev('UJI BG 81', 'COMP') = 1, :'d3d');
select t.ingest(E'[UJI] UJI BG 81 Completed Loading 14:10 tgl 19-12-2026', jsonb_build_array(t.item('COMP', '14:10', 'UJI BG 81 Completed Loading 14:10 tgl 19-12-2026', '{"buyer":null,"jetty":null}'))) as d3e \gset
select t.ok('D3 the same event in another message: DUPLICATE, no second event', t.st(:'d3e', 0) = 'DUPLICATE' and t.nev('UJI BG 81', 'COMP') = 1, :'d3e');

-- ===== D4. a stopped forgery cannot be retried with other readings =====
select public.submit_incoming_message(E'[UJI] JETTY 1 BBA BG UJI BG 84\n19-12-2026\nETA 18:00 Arrival at Jetty', 'PASTE', 'OTHER', '2026-12-19 20:00+08', null, null, true, null) as d4m \gset
select public.apply_message_extraction((:'d4m'::jsonb ->> 'id')::uuid, 'rules-v2', jsonb_build_array(t.item('ARV', '18:00', 'ETA 18:00 Arrival at Jetty', '{"bg":"UJI BG 84"}'))) as d4a \gset
select public.apply_message_extraction((:'d4m'::jsonb ->> 'id')::uuid, 'rules-v2', jsonb_build_array(t.item('ARV', '18:00', '18:00 Arrival at Jetty', '{"bg":"UJI BG 84"}'))) as d4b \gset
select t.ok('D4 forged ETA stopped, second try changes nothing', t.st(:'d4a', 0) = 'REVIEW' and (:'d4b'::jsonb ->> 'already_processed')::boolean
  and not exists (select 1 from public.activities where bg_norm = 'UJI BG 84'), :'d4b');

-- ===== D5. message metadata cannot be forged around the functions =====
select t.expect_err('D5 operator cannot insert a message directly (channel, device, send time, hash would be unchecked)',
  $$insert into public.incoming_messages (raw_text, channel, source_type, submitted_by, content_hash, sent_at)
    values ('[UJI] palsu', 'ANDROID', 'GROUP', auth.uid(), 'deadbeef', now() + interval '2 days')$$, 'permission denied');
-- Hash pre-emption: a row carrying the hash of a message that has not arrived yet would swallow it as a "duplicate".
select t.expect_err('D5 operator cannot plant a row with another message''s hash',
  $$insert into public.incoming_messages (raw_text, channel, source_type, submitted_by, content_hash)
    values ('[UJI] lain', 'PASTE', 'OTHER', auth.uid(), encode(sha256(convert_to('PASTE||2026-12-19T12:00|[UJI] asli', 'UTF8')), 'hex'))$$, 'permission denied');
select t.expect_err('D5 operator cannot insert a fake reading record', format('insert into public.ai_extractions (message_id, model, payload, created_by) values (%L, %L, %L, auth.uid())',
  :'d4m'::jsonb ->> 'id', 'claude-palsu', '{}'), 'permission denied');
select t.expect_err('D5 operator cannot link a message to an activity as evidence', format('insert into public.activity_message_links (activity_id, message_id) values ((select id from public.activities limit 1), %L)',
  :'d4m'::jsonb ->> 'id'), 'permission denied');
select t.expect_err('D5 processing result cannot be edited', format('update public.incoming_messages set processing_result = %L where id = %L', '{"applied":9}', :'d4m'::jsonb ->> 'id'), 'permission denied');
select t.expect_err('D5 send time cannot be edited', format('update public.incoming_messages set sent_at = now() where id = %L', :'d4m'::jsonb ->> 'id'), 'permission denied');
select t.expect_err('D5 a processed message cannot be marked FAILED or PROCESSED by hand', format('update public.incoming_messages set processing_status = %L where id = %L', 'FAILED', :'d4m'::jsonb ->> 'id'), 'STATUS_PROTECTED');
select public.submit_incoming_message('[UJI] belum diproses', 'PASTE', 'OTHER', '2026-12-19 20:00+08', null, null, true, null) as d5u \gset
select t.expect_err('D5 an unprocessed message cannot be marked PROCESSED by hand', format('update public.incoming_messages set processing_status = %L where id = %L', 'PROCESSED', :'d5u'::jsonb ->> 'id'), 'STATUS_PROTECTED');
update public.incoming_messages set processing_status = 'FAILED', processing_error = 'uji' where id = (:'d5u'::jsonb ->> 'id')::uuid;
select t.ok('D5 the app may still mark an unprocessed message FAILED (reader error)', (select processing_status = 'FAILED' from public.incoming_messages where id = (:'d5u'::jsonb ->> 'id')::uuid));
select public.apply_message_extraction((:'d5u'::jsonb ->> 'id')::uuid, 'rules-v2', '[]') as d5r \gset
select t.ok('D5 a FAILED message can still be read again (status back through the function)', (:'d5r'::jsonb ->> 'status') = 'NEEDS_REVIEW', :'d5r');
select t.expect_err('D5 a browser cannot claim to be a phone', $$select public.submit_incoming_message('[UJI] x', 'ANDROID')$$, 'CHANNEL_INVALID');
reset role; set role anon; select set_config('request.jwt.claim.sub', '', false);
select t.expect_err('D5 anonymous cannot apply readings', format('select public.apply_message_extraction(%L, %L, %L)', :'d4m'::jsonb ->> 'id', 'x', '[]'), 'permission denied');
select t.expect_err('D5 anonymous cannot store messages', $$select public.submit_incoming_message('[UJI] x')$$, 'permission denied');
set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);

-- ===== D6. hidden or look-alike characters cannot hide a plan word =====
select t.counts() as c_d6 \gset
select t.ingest(E'[UJI] JETTY 1 BBA BG UJI BG 85\n19-12-2026\nE\u200BTA 18:00 Arrival at Jetty',
  jsonb_build_array(t.item('ARV', '18:00', E'E\u200BTA 18:00 Arrival at Jetty', '{"bg":"UJI BG 85"}'))) as d6a \gset
select t.ingest(E'[UJI] JETTY 1 BBA BG UJI BG 86\n19-12-2026\n\u0415\u0422\u0410 18:00 Arrival at Jetty',
  jsonb_build_array(t.item('ARV', '18:00', E'\u0415\u0422\u0410 18:00 Arrival at Jetty', '{"bg":"UJI BG 86"}'))) as d6b \gset
select t.ingest(E'[UJI] JETTY 1 BBA BG UJI BG 87\n19-12-2026\n\uFF25\uFF34\uFF21 18:00 Arrival at Jetty',
  jsonb_build_array(t.item('ARV', '18:00', E'\uFF25\uFF34\uFF21 18:00 Arrival at Jetty', '{"bg":"UJI BG 87"}'))) as d6c \gset
select t.ingest(E'[UJI] JETTY 1 BBA BG UJI BG 88\n19-12-2026\nE.T.A 18:00 Arrival at Jetty',
  jsonb_build_array(t.item('ARV', '18:00', 'E.T.A 18:00 Arrival at Jetty', '{"bg":"UJI BG 88"}'))) as d6d \gset
select t.ingest(E'[UJI] JETTY 1 BBA BG UJI BG 89\n19-12-2026\nReta 18:00 Arrival at Jetty belum\u00A0sandar',
  jsonb_build_array(t.item('ARV', '18:00', E'Reta 18:00 Arrival at Jetty belum\u00A0sandar', '{"bg":"UJI BG 89"}'))) as d6e \gset
select t.ok('D6 zero-width character inside ETA: review', t.st(:'d6a', 0) = 'REVIEW', :'d6a');
select t.ok('D6 Cyrillic letters that look like ETA: review', t.st(:'d6b', 0) = 'REVIEW', :'d6b');
select t.ok('D6 full-width ETA: review', t.st(:'d6c', 0) = 'REVIEW', :'d6c');
select t.ok('D6 E.T.A with dots: review', t.st(:'d6d', 0) = 'REVIEW' and t.codes(:'d6d', 0) like '%RENCANA_BUKAN_KEJADIAN%', :'d6d');
select t.ok('D6 non-breaking space before "sandar": still read as waiting', t.st(:'d6e', 0) = 'REVIEW' and t.codes(:'d6e', 0) like '%BELUM_TERJADI%', :'d6e');
select t.ok('D6 none of them opened an activity', t.counts() = :'c_d6');
select t.ingest(E'[UJI] JETTY 1 BBA BG UJI BG 90 \U0001F6A2\n19-12-2026\n\u2705 08:00 Arrival at Jetty, cuaca cerah \u00E9',
  jsonb_build_array(t.item('ARV', '08:00', E'\u2705 08:00 Arrival at Jetty, cuaca cerah \u00E9', '{"bg":"UJI BG 90"}'))) as d6f \gset
select t.ok('D6 emoji and accented letters in a real report are fine: applied', t.st(:'d6f', 0) = 'APPLIED', :'d6f');

-- ===== D7. Android REVIEW_ONLY: every message from a phone goes to review =====
reset role; select set_config('request.jwt.claim.sub', :A, false); set role authenticated;
select public.ingest_device_create('HP uji audit') as dv \gset
select (:'dv'::jsonb ->> 'device_id') as dev \gset
select public.ingest_device_add_group(:'dev', '[UJI] JETTYFLOW');
set role anon; select set_config('request.jwt.claim.sub', '', false);
select public.ingest_device_pair(:'dv'::jsonb ->> 'pairing_code', '{}') as pr \gset
reset role;
insert into t.keys values ((:'pr'::jsonb ->> 'device_id')::uuid, :'pr'::jsonb ->> 'secret');
select t.ok('D7 a new device is REVIEW_ONLY', (select apply_mode = 'REVIEW_ONLY' from public.ingest_devices where id = :'dev'));
select t.counts() as c_d7 \gset
select count(*) as ev_d7 from public.activity_events \gset
set role anon;
select t.push(:'dev'::uuid, jsonb_build_array(
    t.msg('a1', E'[UJI] JETTY 2\nBC\nBG UJI BG 91\n19-12-2026\n09:00 Arrival at Jetty'),
    t.msg('a2', E'BG UJI BG 81\n19-12-2026\n15:00 Stop Loading hujan'),
    t.msg('a3', E'BG UJI BG 81\n19-12-2026\n15:20 Continue Loading Gunung 4'),
    t.msg('a4', E'BG UJI BG 81\n19-12-2026\n15:40 Final Draft'),
    t.msg('a5', E'JETTY 1 BG UJI BG 81\n19-12-2026\n16:00 CSOF')),
  jsonb_build_object(
    'a1', jsonb_build_array(t.item('ARV', '09:00', '09:00 Arrival at Jetty', '{"bg":"UJI BG 91","buyer":"BC","jetty":"2"}')),
    'a2', jsonb_build_array(t.item('STOP_LOADING', '15:00', '15:00 Stop Loading hujan', '{"reason":"hujan","buyer":null,"jetty":null}')),
    'a3', jsonb_build_array(t.item('CONTINUE_LOADING', '15:20', '15:20 Continue Loading Gunung 4', '{"gunung":4,"buyer":null,"jetty":null}')),
    'a4', jsonb_build_array(t.item('FINAL_DRAFT', '15:40', '15:40 Final Draft', '{"buyer":null,"jetty":null}')),
    'a5', jsonb_build_array(t.item('CSOF', '16:00', '16:00 CSOF', '{"buyer":null}')),
    'zz', jsonb_build_array(t.item('COMP', '15:30', '15:30 Completed Loading')))) as d7 \gset
reset role;
select t.ok('D7 five clear phone messages: all NEEDS_REVIEW', t.st(:'d7', 0) = 'NEEDS_REVIEW' and t.st(:'d7', 1) = 'NEEDS_REVIEW'
  and t.st(:'d7', 2) = 'NEEDS_REVIEW' and t.st(:'d7', 3) = 'NEEDS_REVIEW' and t.st(:'d7', 4) = 'NEEDS_REVIEW', :'d7');
select t.ok('D7 nothing recorded: no activity, no event, no berthing number', t.counts() = :'c_d7'
  and (select count(*) from public.activity_events) = :ev_d7);
select t.ok('D7 every phone reading has a review task with a shadow-mode reason',
  (select count(*) from public.review_tasks r join public.incoming_messages m on m.id = r.message_id
   where m.device_id = :'dev' and (r.reasons @> '[{"code":"MODE_BAYANGAN"}]' or r.reasons @> '[{"code":"MODE_BAYANGAN_WAJIB"}]')) = 5);
select t.ok('D7 a reading for an item that was not sent is ignored', not exists (select 1 from public.review_tasks where proposed_item ->> 'evidence' = '15:30 Completed Loading'));
set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);
select t.ok('D7 an operator cannot apply other readings to a phone message afterwards',
  (public.apply_message_extraction((select id from public.incoming_messages where device_id = :'dev' and raw_text like '%Final Draft%'), 'rules-v2',
     jsonb_build_array(t.item('FINAL_DRAFT', '15:40', '15:40 Final Draft'))) ->> 'already_processed')::boolean
  and t.nev('UJI BG 81', 'FINAL_DRAFT') = 0);
-- Who may change the mode
select t.expect_err('D7 an operator cannot switch a phone to AUTO', format('select public.ingest_device_set_mode(%L, %L)', :'dev', 'AUTO'), 'FORBIDDEN');
select t.expect_err('D7 an operator cannot change a device row', format('update public.ingest_devices set apply_mode = %L where id = %L', 'AUTO', :'dev'), 'permission denied');
select set_config('request.jwt.claim.sub', :C, false);
select t.expect_err('D7 a coordinator cannot switch a phone to AUTO', format('select public.ingest_device_set_mode(%L, %L)', :'dev', 'AUTO'), 'FORBIDDEN');
update public.app_settings set value = '{"allowed": true}' where key = 'device_auto_mode';
select t.expect_err('D7 nobody can add a second setting row', $$insert into public.app_settings (key, value) values ('device_auto_mode_2', '{"allowed": true}')$$, 'permission denied');
select t.expect_err('D7 nobody can delete the setting', $$delete from public.app_settings where key = 'device_auto_mode'$$, 'permission denied');
set role anon; select set_config('request.jwt.claim.sub', '', false);
select t.expect_err('D7 anonymous cannot touch the setting', $$update public.app_settings set value = '{"allowed": true}' where key = 'device_auto_mode'$$, 'permission denied');
reset role;
select t.ok('D7 still locked after all those attempts', not public._device_auto_allowed()
  and (select apply_mode = 'REVIEW_ONLY' from public.ingest_devices where id = :'dev'));
-- A device switched to AUTO behind the functions (as an old 0007 device would be) is still held by the lock.
update public.ingest_devices set apply_mode = 'AUTO' where id = :'dev';
set role anon;
select t.push(:'dev'::uuid, jsonb_build_array(t.msg('a6', E'BG UJI BG 81\n19-12-2026\n16:10 Stop Loading angin kencang')),
  jsonb_build_object('a6', jsonb_build_array(t.item('STOP_LOADING', '16:10', '16:10 Stop Loading angin kencang', '{"reason":"angin kencang","buyer":null,"jetty":null}')))) as d7b \gset
reset role;
select t.ok('D7 an AUTO phone while locked: review (MODE_BAYANGAN_WAJIB), nothing recorded', t.st(:'d7b', 0) = 'NEEDS_REVIEW'
  and exists (select 1 from public.review_tasks where message_id = (:'d7b'::jsonb -> 'results' -> 0 ->> 'message_id')::uuid
              and reasons @> '[{"code":"MODE_BAYANGAN_WAJIB"}]')
  and (select count(*) from public.activity_events) = :ev_d7, :'d7b');

reset role;
select n, name, ok, detail from t.results where not ok order by n;
select count(*) filter (where ok) || '|' || count(*) filter (where not ok) || '|' || count(*) from t.results;
