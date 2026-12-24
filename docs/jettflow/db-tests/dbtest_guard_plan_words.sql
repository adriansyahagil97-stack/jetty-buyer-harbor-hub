-- Tests for migration 0012 (database guard plan words = reader, Phase 4B, finding P4-3). Throw-away database
-- with 0000–0008 applied, then 0012 (0009–0011 optional). Test data only ("UJI ...", "[UJI] ...").
-- The file also rolls 0012 back and forward again, to show the checks really see the difference.
-- Run from the repository root:
--   psql -d <db> -q -t -A -f docs/jettflow/db-tests/dbtest_guard_plan_words.sql | grep -E '\|f\||^[0-9]+\|[0-9]+\|[0-9]+$'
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

-- One forged "sure" reading per message, each for its own barge (so an earlier result cannot hide a later one).
create or replace function t.forge(p_n integer, p_line text, p_type text, p_evidence text, p_extra jsonb default '{}')
returns jsonb language sql as $$
  select t.ingest(format(E'[UJI] JETTY 1 BBA\nBG UJI BG %s\n19-12-2026\n%s', p_n, p_line),
    jsonb_build_array(t.item(p_type, '09:00', p_evidence, jsonb_build_object('bg', 'UJI BG ' || p_n) || p_extra)))
$$;
-- A real arrival first, so a forged A/S would otherwise be recorded: only the plan-word check can stop it.
create or replace function t.arrive(p_n integer) returns jsonb language sql as $$
  select t.ingest(format(E'[UJI] JETTY 1 BBA\nBG UJI BG %s\n19-12-2026\n08:00 Arrival at Jetty', p_n),
    jsonb_build_array(t.item('ARV', '08:00', '08:00 Arrival at Jetty', jsonb_build_object('bg', 'UJI BG ' || p_n))))
$$;
-- Events other than the arrival recorded for a test barge (what a forged reading would add).
create or replace function t.as_of(p_n integer) returns integer language sql security definer set search_path = public as $$
  select count(*)::integer from public.activity_events e join public.activities a on a.id = e.activity_id
  where a.bg_norm = 'UJI BG ' || p_n and e.event_type <> 'ARV'
$$;
grant execute on all functions in schema t to anon, authenticated;

-- ===== 0. the function itself =====
select t.ok('0012 installed: _rg_plan_words knows "schedule"', position('schedule' in public._rg_plan_words()) > 0);
select t.ok('_rg_plan_words is not callable by anon', not has_function_privilege('anon', 'public._rg_plan_words()', 'execute'));
select t.ok('_rg_plan_words is not callable by authenticated', not has_function_privilege('authenticated', 'public._rg_plan_words()', 'execute'));
select t.ok('_rg_plan_words is still immutable, search_path fixed',
  (select provolatile = 'i' and proconfig::text like '%search_path=public%' from pg_proc where oid = 'public._rg_plan_words()'::regprocedure));

-- ===== 1. forged schedule readings are stopped (operator, browser path) =====
set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);
select t.ok('setup: a real arrival for every test barge is APPLIED',
  bool_and(t.arrive(n) -> 'items' -> 0 ->> 'status' = 'APPLIED'))
from unnest(array[101,102,103,104,105,106,107,108,110,111,112,113,114,120,140,141]) n;
select t.counts() as before_forged \gset
create temp table forged (n integer, line text, type text, evidence text);
insert into forged values
  (101, 'Schedule alongside 09:00', 'AS', 'alongside 09:00'),
  (102, 'Scheduled alongside 09:00', 'AS', 'alongside 09:00'),
  (103, 'Dijadwalkan sandar 09:00', 'AS', 'sandar 09:00'),
  (104, 'Terjadwal sandar 09:00', 'AS', 'sandar 09:00'),
  (105, 'Jadwal alongside 09:00', 'AS', 'alongside 09:00'),
  (106, 'Jadwalnya sandar 09:00', 'AS', 'sandar 09:00'),
  (107, 'Rencananya sandar 09:00', 'AS', 'sandar 09:00'),
  (108, 'Perkiraannya sandar 09:00', 'AS', 'sandar 09:00'),
  (109, 'Expected arrival 09:00', 'ARV', 'arrival 09:00'),
  (110, 'Expecting alongside 09:00', 'AS', 'alongside 09:00'),
  (111, 'Projected alongside 09:00', 'AS', 'alongside 09:00'),
  (112, 'Proyeksi sandar 09:00', 'AS', 'sandar 09:00'),
  (113, 'SCHEDULE ALONGSIDE 09:00', 'AS', 'ALONGSIDE 09:00'),
  (114, 'ETA alongside 09:00', 'AS', 'alongside 09:00');
create temp table forged_res as select f.n, f.line, t.forge(f.n, f.line, f.type, f.evidence) as r from forged f order by f.n;
select t.ok(format('forged "%s": REVIEW, reason RENCANA_BUKAN_KEJADIAN, nothing recorded', line),
  r -> 'items' -> 0 ->> 'status' = 'REVIEW' and t.codes(r, 0) like '%RENCANA_BUKAN_KEJADIAN%' and t.as_of(n) = 0, r::text)
from forged_res order by n;

-- A schedule heading above the lines makes the lines plans too.
select t.ingest(E'[UJI] JETTY 1 BBA\nBG UJI BG 120\n19-12-2026\nJadwal besok:\n09:00 Alongside',
  jsonb_build_array(t.item('AS', '09:00', '09:00 Alongside', '{"bg":"UJI BG 120"}'))) as h1 \gset
select t.ok('schedule heading ("Jadwal besok:") above a forged A/S: REVIEW', t.codes(:'h1', 0) like '%RENCANA_BUKAN_KEJADIAN%' and t.as_of(120) = 0, :'h1');
select t.ok('nothing at all was recorded by the forged readings', t.counts() = :'before_forged', t.counts());

-- ===== 2. real events are not stopped by the new words =====
select t.ingest(E'[UJI] JETTY 1 BBA\nBG UJI BG 130\n19-12-2026\n08:00 Arrival at Jetty',
  jsonb_build_array(t.item('ARV', '08:00', '08:00 Arrival at Jetty', '{"bg":"UJI BG 130"}'))) as g1 \gset
select t.ok('real ARV: APPLIED', :'g1'::jsonb -> 'items' -> 0 ->> 'status' = 'APPLIED', :'g1');
select t.ingest(E'[UJI] JETTY 1 BBA\nBG UJI BG 130\n19-12-2026\n08:30 Alongside, penjadwalan ulang crew dibahas',
  jsonb_build_array(t.item('AS', '08:30', '08:30 Alongside, penjadwalan ulang crew dibahas', '{"bg":"UJI BG 130"}'))) as g2 \gset
select t.ok('"penjadwalan" is not the plan word "jadwal": real A/S APPLIED', :'g2'::jsonb -> 'items' -> 0 ->> 'status' = 'APPLIED', :'g2');
select t.ingest(E'[UJI] JETTY 1 BBA\nBG UJI BG 130\n19-12-2026\n10:00 Stop loading menunggu assist tug',
  jsonb_build_array(t.item('STOP_LOADING', '10:00', '10:00 Stop loading menunggu assist tug', '{"bg":"UJI BG 130","reason":"menunggu assist tug"}'))) as g3 \gset
select t.ok('real Stop Loading with a waiting reason: APPLIED', :'g3'::jsonb -> 'items' -> 0 ->> 'status' = 'APPLIED', :'g3');
select t.ingest(E'[UJI] JETTY 1 BBA\nBG UJI BG 130\n19-12-2026\n10:30 Stop loading expected heavy rain',
  jsonb_build_array(t.item('STOP_LOADING', '10:30', '10:30 Stop loading expected heavy rain', '{"bg":"UJI BG 130","reason":"expected heavy rain"}'))) as g4 \gset
select t.ok('a Stop whose reason is a plan ("expected heavy rain"): REVIEW, as the reader does', t.codes(:'g4', 0) like '%RENCANA_BUKAN_KEJADIAN%', :'g4');

-- ===== 3. rollback and forward again (owner) =====
reset role;
\i docs/jettflow/proposed-migrations/0012_guard_plan_words_down.sql
select t.ok('after rollback: the 0008 list is back (no "schedule")', position('schedule' in public._rg_plan_words()) = 0);
select t.ok('after rollback: still not callable by authenticated', not has_function_privilege('authenticated', 'public._rg_plan_words()', 'execute'));
set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);
select t.forge(140, 'Schedule alongside 09:00', 'AS', 'alongside 09:00') as rb \gset
select t.ok('after rollback: forged "Schedule alongside" passes the guard again (the P4-3 gap; proves this test sees it)',
  :'rb'::jsonb -> 'items' -> 0 ->> 'status' = 'APPLIED' and t.as_of(140) > 0, :'rb');
reset role;
\i docs/jettflow/proposed-migrations/0012_guard_plan_words.sql
\i docs/jettflow/proposed-migrations/0012_guard_plan_words.sql
select t.ok('0012 applied again twice (re-runnable): "schedule" known', position('schedule' in public._rg_plan_words()) > 0);
set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);
select t.forge(141, 'Schedule alongside 09:00', 'AS', 'alongside 09:00') as fw \gset
select t.ok('after 0012 again: forged "Schedule alongside" stopped', t.codes(:'fw', 0) like '%RENCANA_BUKAN_KEJADIAN%' and t.as_of(141) = 0, :'fw');
reset role;

select n, name, ok, detail from t.results where not ok order by n;
select count(*) filter (where ok) || '|' || count(*) filter (where not ok) || '|' || count(*) from t.results;
