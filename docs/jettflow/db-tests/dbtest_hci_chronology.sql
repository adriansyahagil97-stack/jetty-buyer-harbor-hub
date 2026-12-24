-- Tests for migration 0013 (P4-4, P4-4a; rules BR-T-11, BR-T-12, BR-T-13): event time rounding, HCI & IDS
-- chronology, AUTO events replaced by the actual WhatsApp report, A/S correction.
-- Owner decisions (23/24-12-2026): HCI & IDS is ONE event (HCI_IDS) with ONE time, A/S -> HCI & IDS -> COMM.
-- A/S is rounded UP to a multiple of 5 minutes, every other event to the NEAREST multiple of 5 minutes.
-- A/S creates HCI & IDS = A/S + 5 and COMM = A/S + 10 (AUTO); an actual time from WhatsApp replaces the AUTO
-- one in the same row. Correcting A/S re-rounds it and recalculates what is still AUTO; it is allowed when the
-- resulting chronology is valid, otherwise refused as a whole (AS_KOREKSI_KONFLIK).
-- Throw-away database with 0000-0010 and 0013 applied (0011, 0012 optional). Test data only ("UJI ...").
-- Run from the repository root:
--   psql -d <db> -q -t -A -f docs/jettflow/db-tests/dbtest_hci_chronology.sql | grep -E '\|f\||^[0-9]+\|[0-9]+\|[0-9]+$'
-- Two requests at the same time: dbtest_hci_concurrency.sh.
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
  -- Sent at 23:59 so the evening times of the owner examples (21:50 ...) are not later than the message.
  v := public.submit_incoming_message(p_text, 'PASTE', 'OTHER', '2026-12-19 23:59+08', 'UJI GRUP', 'UJI PENGIRIM', true, null);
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

-- Helpers (owner): the events of a test barge as "TYPE HH:MI SOURCE", in time order.
create or replace function t.ev(p_bg text) returns text language sql security definer set search_path = public as $$
  select coalesce(string_agg(e.event_type || ' ' || to_char(e.occurred_at at time zone 'Asia/Makassar', 'HH24:MI') || ' ' || e.source,
    ', ' order by e.occurred_at, e.created_at), '')
  from public.activity_events e join public.activities a on a.id = e.activity_id where a.bg_norm = p_bg
$$;
create or replace function t.n(p_bg text, p_type text) returns integer language sql security definer set search_path = public as $$
  select count(*)::integer from public.activity_events e join public.activities a on a.id = e.activity_id
  where a.bg_norm = p_bg and e.event_type = p_type
$$;
create or replace function t.event_id(p_bg text, p_type text) returns uuid language sql security definer set search_path = public as $$
  select e.id from public.activity_events e join public.activities a on a.id = e.activity_id
  where a.bg_norm = p_bg and e.event_type = p_type limit 1
$$;
create or replace function t.act_id(p_bg text) returns uuid language sql security definer set search_path = public as $$
  select id from public.activities where bg_norm = p_bg
$$;
-- A/S < HCI & IDS < COMM for a barge (strict, by time).
create or replace function t.ordered(p_bg text) returns boolean language sql security definer set search_path = public as $$
  select (select max(occurred_at) from public.activity_events e join public.activities a on a.id = e.activity_id where a.bg_norm = p_bg and e.event_type = 'AS')
       < (select max(occurred_at) from public.activity_events e join public.activities a on a.id = e.activity_id where a.bg_norm = p_bg and e.event_type = 'HCI_IDS')
     and (select max(occurred_at) from public.activity_events e join public.activities a on a.id = e.activity_id where a.bg_norm = p_bg and e.event_type = 'HCI_IDS')
       < (select max(occurred_at) from public.activity_events e join public.activities a on a.id = e.activity_id where a.bg_norm = p_bg and e.event_type = 'COMM')
$$;
-- A real arrival for a fresh test barge, written in the message.
create or replace function t.arrive(p_bg text) returns jsonb language sql as $$
  select t.ingest(format(E'[UJI] JETTY 1 BBA\nBG %s\n19-12-2026\n08:00 Arrival at Jetty', p_bg),
    jsonb_build_array(t.item('ARV', '08:00', '08:00 Arrival at Jetty', jsonb_build_object('bg', p_bg))))
$$;
-- A message for a barge whose lines are read as the given items (company and jetty come from the activity).
create or replace function t.msg_for(p_bg text, p_lines text, p_items jsonb) returns jsonb language sql as $$
  select t.ingest(format(E'[UJI] BG %s\n19-12-2026\n%s', p_bg, p_lines), p_items)
$$;
create or replace function t.it(p_bg text, p_type text, p_time text, p_evidence text) returns jsonb language sql as $$
  select t.item(p_type, p_time, p_evidence, jsonb_build_object('bg', p_bg, 'buyer', null, 'jetty', null))
$$;
create or replace function t.st(p jsonb, i integer) returns text language sql as $$ select p -> 'items' -> i ->> 'status' $$;
grant execute on all functions in schema t to anon, authenticated;

-- More helpers for this suite.
create or replace function t.expect_err_detail(p_name text, p_sql text, p_code text, p_detail_like text) returns void language plpgsql as $$
declare v_detail text;
begin
  execute p_sql;
  insert into t.results(name, ok, detail) values (p_name, false, 'no error raised');
exception when others then
  get stacked diagnostics v_detail = pg_exception_detail;
  insert into t.results(name, ok, detail) values (p_name, sqlerrm = p_code and v_detail like p_detail_like, sqlerrm || ' / ' || coalesce(v_detail, ''));
end $$;
create or replace function t.expect_ok(p_name text, p_sql text) returns void language plpgsql as $$
begin
  execute p_sql;
  insert into t.results(name, ok, detail) values (p_name, true, '');
exception when others then
  insert into t.results(name, ok, detail) values (p_name, false, sqlerrm);
end $$;
create or replace function t.at(p_wita text, p_day text default '2026-12-19') returns timestamptz language sql immutable as $$
  select (p_day || ' ' || p_wita || '+08')::timestamptz $$;
-- Form path, as the signed-in user (the functions check the caller themselves).
create or replace function t.add(p_bg text, p_type text, p_wita text, p_day text default '2026-12-19') returns uuid language sql as $$
  select public.add_activity_event(t.act_id(p_bg), p_type, t.at(p_wita, p_day), case when p_type = 'STOP_LOADING' then 'UJI' end) $$;
create or replace function t.upd(p_bg text, p_type text, p_wita text, p_day text default '2026-12-19') returns void language sql as $$
  select public.update_activity_event(t.event_id(p_bg, p_type), t.at(p_wita, p_day)) $$;
create or replace function t.del(p_bg text, p_type text) returns void language sql as $$
  select public.delete_activity_event(t.event_id(p_bg, p_type)) $$;
-- Owner views used only to check what was stored.
create or replace function t.ids(p_bg text) returns text language sql security definer set search_path = public as $$
  select string_agg(e.event_type || '=' || e.id, ',' order by e.event_type) from public.activity_events e
  join public.activities a on a.id = e.activity_id where a.bg_norm = p_bg and e.event_type in ('AS','HCI_IDS','COMM') $$;
create or replace function t.audit_updates(p_bg text, p_type text) returns integer language sql security definer set search_path = public as $$
  select count(*)::integer from public.audit_logs where table_name = 'activity_events' and action = 'UPDATE'
    and row_id = t.event_id(p_bg, p_type)::text $$;
create or replace function t.audit_all() returns integer language sql security definer set search_path = public as $$
  select count(*)::integer from public.audit_logs $$;
create or replace function t.berthing(p_bg text) returns text language sql security definer set search_path = public as $$
  select coalesce(berthing_code, '-') from public.activities where bg_norm = p_bg $$;
create or replace function t.raw(p jsonb) returns text language sql security definer set search_path = public as $$
  select raw_text from public.incoming_messages where id = (p ->> 'message_id')::uuid $$;
create or replace function t.open_review(p jsonb, i integer) returns uuid language sql security definer set search_path = public as $$
  select id from public.review_tasks where id = (p -> 'items' -> i ->> 'review_task_id')::uuid and status = 'OPEN' $$;
create or replace function t.wita(p_bg text, p_type text) returns text language sql security definer set search_path = public as $$
  select to_char(e.occurred_at at time zone 'Asia/Makassar', 'DD-MM-YYYY HH24:MI') from public.activity_events e
  join public.activities a on a.id = e.activity_id where a.bg_norm = p_bg and e.event_type = p_type limit 1 $$;
grant execute on all functions in schema t to anon, authenticated;

-- The reported time (before rounding), Berau time; '-' when none.
create or replace function t.rep(p_bg text, p_type text) returns text language sql security definer set search_path = public as $$
  select coalesce(to_char(e.source_occurred_at at time zone 'Asia/Makassar', 'DD-MM-YYYY HH24:MI'), '-') from public.activity_events e
  join public.activities a on a.id = e.activity_id where a.bg_norm = p_bg and e.event_type = p_type limit 1 $$;
create or replace function t.r(p_type text, p_at text) returns text language sql security definer set search_path = public as $$
  select to_char(public._jf_round_time(p_type, p_at::timestamptz) at time zone 'Asia/Makassar', 'DD-MM-YYYY HH24:MI') $$;
create or replace function t.msg_id(p_bg text, p_type text) returns uuid language sql security definer set search_path = public as $$
  select e.message_id from public.activity_events e join public.activities a on a.id = e.activity_id
  where a.bg_norm = p_bg and e.event_type = p_type limit 1 $$;
create or replace function t.last_audit(p_bg text, p_type text) returns text language sql security definer set search_path = public as $$
  select (old_data ->> 'source') || ' ' || to_char((old_data ->> 'occurred_at')::timestamptz at time zone 'Asia/Makassar', 'HH24:MI') || ' -> '
      || (new_data ->> 'source') || ' ' || to_char((new_data ->> 'occurred_at')::timestamptz at time zone 'Asia/Makassar', 'HH24:MI')
  from public.audit_logs where table_name = 'activity_events' and action = 'UPDATE' and row_id = t.event_id(p_bg, p_type)::text
  order by created_at desc, id desc limit 1 $$;
create or replace function t.received(p jsonb) returns timestamptz language sql security definer set search_path = public as $$
  select received_at from public.incoming_messages where id = (p ->> 'message_id')::uuid $$;
-- An arrival at a chosen time (message), for the rounding tests.
create or replace function t.arrive_at(p_bg text, p_time text) returns jsonb language sql as $$
  select t.ingest(format(E'[UJI] JETTY 1 BBA\nBG %s\n19-12-2026\n%s Arrival at Jetty', p_bg, p_time),
    jsonb_build_array(t.item('ARV', p_time, p_time || ' Arrival at Jetty', jsonb_build_object('bg', p_bg))))
$$;
grant execute on all functions in schema t to anon, authenticated;

-- ===== R. Rounding rule (owner examples, 24-12-2026) =====
reset role;
select t.ok('R1 A/S rounds UP: 21:54->21:55, 21:55->21:55, 21:56->22:00, 21:58->22:00, 21:51->21:55, 21:59->22:00, 21:50->21:50',
  t.r('AS', '2026-12-19 21:54+08') = '19-12-2026 21:55' and t.r('AS', '2026-12-19 21:55+08') = '19-12-2026 21:55'
  and t.r('AS', '2026-12-19 21:56+08') = '19-12-2026 22:00' and t.r('AS', '2026-12-19 21:58+08') = '19-12-2026 22:00'
  and t.r('AS', '2026-12-19 21:51+08') = '19-12-2026 21:55' and t.r('AS', '2026-12-19 21:59+08') = '19-12-2026 22:00'
  and t.r('AS', '2026-12-19 21:50+08') = '19-12-2026 21:50');
select t.ok('R1b A/S is never rounded down (no minute of 21:51..21:55 gives 21:50)',
  not exists (select 1 from generate_series(1, 5) m where t.r('AS', format('2026-12-19 21:5%s+08', m)) <> '19-12-2026 21:55'));
select t.ok('R2 other events round to the NEAREST 5 minutes: 21:51->21:50, 21:52->21:50, 21:53->21:55, 21:56->21:55, 21:57->21:55, 21:58->22:00, 21:59->22:00',
  t.r('COMM', '2026-12-19 21:51+08') = '19-12-2026 21:50' and t.r('COMM', '2026-12-19 21:52+08') = '19-12-2026 21:50'
  and t.r('COMM', '2026-12-19 21:53+08') = '19-12-2026 21:55' and t.r('COMM', '2026-12-19 21:56+08') = '19-12-2026 21:55'
  and t.r('COMM', '2026-12-19 21:57+08') = '19-12-2026 21:55' and t.r('COMM', '2026-12-19 21:58+08') = '19-12-2026 22:00'
  and t.r('COMM', '2026-12-19 21:59+08') = '19-12-2026 22:00');
select t.ok('R2b 21:50, 21:54, 21:55 (other events): 21:50, 21:55, 21:55',
  t.r('COMM', '2026-12-19 21:50+08') = '19-12-2026 21:50' and t.r('COMM', '2026-12-19 21:54+08') = '19-12-2026 21:55'
  and t.r('COMM', '2026-12-19 21:55+08') = '19-12-2026 21:55');
select t.ok('R3 the rule covers ARV..CSOF: at 21:52 every type gives 21:50, only A/S gives 21:55',
  not exists (select 1 from unnest(array['ARV','HCI_IDS','COMM','STOP_LOADING','CONTINUE_LOADING','COMP','FINAL_DRAFT','CSOF','CAST_OFF']) ty
              where t.r(ty, '2026-12-19 21:52+08') <> '19-12-2026 21:50')
  and t.r('AS', '2026-12-19 21:52+08') = '19-12-2026 21:55');
select t.ok('R3b seconds are dropped first: A/S 21:55:40 -> 21:55, COMM 21:52:59 -> 21:50',
  t.r('AS', '2026-12-19 21:55:40+08') = '19-12-2026 21:55' and t.r('COMM', '2026-12-19 21:52:59+08') = '19-12-2026 21:50');
select t.ok('R4 day, month and year change: COMM 31-12 23:58 -> 01-01-2027 00:00; A/S 30-11 23:57 -> 01-12 00:00; A/S 19-12 23:56 -> 20-12 00:00',
  t.r('COMM', '2026-12-31 23:58+08') = '01-01-2027 00:00' and t.r('AS', '2026-11-30 23:57+08') = '01-12-2026 00:00'
  and t.r('AS', '2026-12-19 23:56+08') = '20-12-2026 00:00' and t.r('COMM', '2026-12-19 23:57+08') = '19-12-2026 23:55');
set timezone = 'Asia/Kolkata';
select t.ok('R5 WITA steps whatever the server time zone (Asia/Kolkata, UTC+05:30)',
  t.r('AS', '2026-12-19 21:54+08') = '19-12-2026 21:55' and t.r('COMM', '2026-12-19 21:52+08') = '19-12-2026 21:50'
  and to_char(public._jf_round_time('COMM', '2026-12-19 21:52+08') at time zone 'Asia/Makassar', 'HH24:MI') = '21:50');
set timezone = 'America/New_York';
select t.ok('R5b ...and America/New_York', t.r('AS', '2026-12-19 21:56+08') = '19-12-2026 22:00' and t.r('COMM', '2026-12-19 21:53+08') = '19-12-2026 21:55');
reset timezone;
set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);

-- Recording paths.
select t.arrive_at('UJI BG 420', '21:22') as a420 \gset
select t.ok('R6 ARV read from a message at 21:22 is recorded at 21:20; the reported 21:22 is kept',
  t.wita('UJI BG 420', 'ARV') = '19-12-2026 21:20' and t.rep('UJI BG 420', 'ARV') = '19-12-2026 21:22'
  and (:'a420'::jsonb -> 'items' -> 0 ->> 'occurred_at')::timestamptz = t.at('21:20')
  and (:'a420'::jsonb -> 'items' -> 0 ->> 'reported_at')::timestamptz = t.at('21:22'), t.ev('UJI BG 420') || ' ' || :'a420');
select t.ok('R6b the activity arrival time is the same rounded time', (select arrival_at from public.activities where bg_norm = 'UJI BG 420') = t.at('21:20'));
select t.add('UJI BG 420', 'AS', '21:54') is not null as ok420 \gset
select t.ok('R7 form A/S 21:54 -> 21:55 (up); HCI & IDS 22:00 and COMM 22:05 AUTO from the rounded A/S; reported 21:54 kept',
  t.ev('UJI BG 420') = 'ARV 21:20 AI, AS 21:55 MANUAL, HCI_IDS 22:00 AUTO, COMM 22:05 AUTO' and t.rep('UJI BG 420', 'AS') = '19-12-2026 21:54'
  and t.rep('UJI BG 420', 'HCI_IDS') = '-', t.ev('UJI BG 420'));
select public.add_activity_event(t.act_id('UJI BG 420'), 'STOP_LOADING', t.at('22:12'), 'UJI hujan') is not null as ok420b \gset
select t.ok('R8 form Stop Loading 22:12 -> 22:10, reported 22:12', t.wita('UJI BG 420', 'STOP_LOADING') = '19-12-2026 22:10' and t.rep('UJI BG 420', 'STOP_LOADING') = '19-12-2026 22:12');
select public.update_activity_event(t.event_id('UJI BG 420', 'STOP_LOADING'), t.at('22:18'), 'UJI hujan');
select t.ok('R9 form correction of Stop Loading to 22:18 -> 22:20, reported 22:18', t.wita('UJI BG 420', 'STOP_LOADING') = '19-12-2026 22:20' and t.rep('UJI BG 420', 'STOP_LOADING') = '19-12-2026 22:18');
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :C, false);
select public.correct_activity(t.act_id('UJI BG 420'), 'UJI BG 420', t.at('21:28'), 'UJI koreksi jam tiba');
select t.ok('R10 ARV correction 21:28 -> 21:30 on activity and ARV event, reported 21:28',
  t.wita('UJI BG 420', 'ARV') = '19-12-2026 21:30' and t.rep('UJI BG 420', 'ARV') = '19-12-2026 21:28'
  and (select arrival_at from public.activities where bg_norm = 'UJI BG 420') = t.at('21:30'));
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);

-- An older row that is not on a 5-minute step stays as stored until its time is changed.
reset role;
alter table public.activity_events disable trigger activity_events_round_time;
insert into public.activity_events (activity_id, event_type, occurred_at, source, reason, created_by)
values (t.act_id('UJI BG 420'), 'STOP_LOADING', t.at('22:52'), 'MANUAL', 'UJI lama', :K1);
alter table public.activity_events enable trigger activity_events_round_time;
set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);
select public.update_activity_event((select id from public.activity_events where activity_id = t.act_id('UJI BG 420') and reason = 'UJI lama'), t.at('22:52'), 'UJI lama diperbaiki');
select t.ok('R11 older time 22:52 stays 22:52 when only the reason is edited',
  (select to_char(occurred_at at time zone 'Asia/Makassar', 'HH24:MI') from public.activity_events where reason = 'UJI lama diperbaiki') = '22:52');
select public.update_activity_event((select id from public.activity_events where reason = 'UJI lama diperbaiki'), t.at('22:53'), 'UJI lama diperbaiki');
select t.ok('R11b ...and is rounded (22:53 -> 22:55) once its time is changed',
  (select to_char(occurred_at at time zone 'Asia/Makassar', 'HH24:MI') from public.activity_events where reason = 'UJI lama diperbaiki') = '22:55');

-- A/S on 30-11 23:57 is recorded on 01-12 00:00: the berthing number belongs to December.
select t.ingest(E'[UJI] JETTY 1 BBA\nBG UJI BG 421\n30-11-2026\n23:30 Arrival at Jetty',
  jsonb_build_array(t.item('ARV', '23:30', '23:30 Arrival at Jetty', '{"bg":"UJI BG 421","date":"2026-11-30"}'))) as a421 \gset
select public.add_activity_event(t.act_id('UJI BG 421'), 'AS', t.at('23:57', '2026-11-30')) is not null as ok421 \gset
select t.ok('R12 A/S 30-11 23:57 -> 01-12-2026 00:00, berthing number of December (BBA-12-..), HCI & IDS 00:05, COMM 00:10',
  t.wita('UJI BG 421', 'AS') = '01-12-2026 00:00' and t.berthing('UJI BG 421') like 'BBA-12-%'
  and t.wita('UJI BG 421', 'HCI_IDS') = '01-12-2026 00:05' and t.wita('UJI BG 421', 'COMM') = '01-12-2026 00:10', t.berthing('UJI BG 421') || ' ' || t.ev('UJI BG 421'));

-- ===== AU. AUTO events and the actual WhatsApp report (owner example) =====
select t.arrive_at('UJI BG 430', '21:00') as a430 \gset
select t.msg_for('UJI BG 430', '21:50 Alongside', jsonb_build_array(t.it('UJI BG 430', 'AS', '21:50', '21:50 Alongside'))) as r430 \gset
select t.ok('AU1 A/S 21:50 -> HCI & IDS 21:55 AUTO, COMM 22:00 AUTO (one each)',
  t.ev('UJI BG 430') = 'ARV 21:00 AI, AS 21:50 AI, HCI_IDS 21:55 AUTO, COMM 22:00 AUTO', t.ev('UJI BG 430'));
select t.ids('UJI BG 430') as ids430 \gset
select t.audit_all() as au430 \gset
select t.msg_for('UJI BG 430', '21:55 HCI & IDS', jsonb_build_array(t.it('UJI BG 430', 'HCI_IDS', '21:55', '21:55 HCI & IDS'))) as r430b \gset
-- Owner decision 24-12-2026 (migration 0014): an explicit report at the AUTO time confirms and locks the row (AI).
select t.ok('AU2 actual HCI & IDS 21:55 = AUTO: APPLIED as a confirmation; time unchanged, source AUTO -> AI (locked)',
  t.st(:'r430b', 0) = 'APPLIED' and t.ev('UJI BG 430') = 'ARV 21:00 AI, AS 21:50 AI, HCI_IDS 21:55 AI, COMM 22:00 AUTO', t.ev('UJI BG 430'));
select t.ok('AU2b ...same row, reported time and message linked; audit AUTO 21:55 -> AI 21:55',
  t.ids('UJI BG 430') = :'ids430' and t.rep('UJI BG 430', 'HCI_IDS') = '19-12-2026 21:55'
  and t.msg_id('UJI BG 430', 'HCI_IDS') = (:'r430b'::jsonb ->> 'message_id')::uuid
  and t.last_audit('UJI BG 430', 'HCI_IDS') = 'AUTO 21:55 -> AI 21:55', t.last_audit('UJI BG 430', 'HCI_IDS'));
select t.msg_for('UJI BG 430', '22:10 Comm', jsonb_build_array(t.it('UJI BG 430', 'COMM', '22:10', '22:10 Comm'))) as r430c \gset
select t.ok('AU3 actual COMM 22:10 replaces COMM AUTO 22:00: APPLIED, HCI & IDS stays 21:55',
  t.st(:'r430c', 0) = 'APPLIED' and t.ev('UJI BG 430') = 'ARV 21:00 AI, AS 21:50 AI, HCI_IDS 21:55 AI, COMM 22:10 AI', t.ev('UJI BG 430') || ' ' || :'r430c');
select t.ok('AU3b same row: event ids unchanged, exactly one COMM, one HCI & IDS', t.ids('UJI BG 430') = :'ids430' and t.n('UJI BG 430', 'COMM') = 1 and t.n('UJI BG 430', 'HCI_IDS') = 1);
select t.ok('AU3c provenance: source AI, message linked, reported time 22:10, result says which AUTO time it replaced',
  t.msg_id('UJI BG 430', 'COMM') = (:'r430c'::jsonb ->> 'message_id')::uuid and t.rep('UJI BG 430', 'COMM') = '19-12-2026 22:10'
  and (:'r430c'::jsonb -> 'items' -> 0 ->> 'replaced_auto_at')::timestamptz = t.at('22:00'));
select t.ok('AU4 audit trail keeps the change: COMM AUTO 22:00 -> AI 22:10', t.last_audit('UJI BG 430', 'COMM') = 'AUTO 22:00 -> AI 22:10', t.last_audit('UJI BG 430', 'COMM'));
select t.msg_for('UJI BG 430', '22:10 Commenced loading', jsonb_build_array(t.it('UJI BG 430', 'COMM', '22:10', '22:10 Commenced loading'))) as r430d \gset
select t.ok('AU5 the same actual COMM again: DUPLICATE, nothing changes', t.st(:'r430d', 0) = 'DUPLICATE' and t.ev('UJI BG 430') like '%COMM 22:10 AI');
select t.msg_for('UJI BG 430', '22:20 Comm', jsonb_build_array(t.it('UJI BG 430', 'COMM', '22:20', '22:20 Comm'))) as r430e \gset
select t.ok('AU6 another COMM time after the actual one: REVIEW (KONFLIK), COMM stays 22:10',
  t.st(:'r430e', 0) = 'REVIEW' and t.codes(t.full(:'r430e'), 0) like '%KONFLIK_DENGAN_DATA_TERSIMPAN%' and t.ev('UJI BG 430') like '%COMM 22:10 AI', t.full(:'r430e')::text);
select t.msg_for('UJI BG 430', '22:03 HCI & IDS', jsonb_build_array(t.it('UJI BG 430', 'HCI_IDS', '22:03', '22:03 HCI & IDS'))) as r430f \gset
select t.ok('AU7 HCI & IDS 22:03 after a confirmed 21:55: REVIEW (KONFLIK), HCI & IDS stays 21:55',
  t.st(:'r430f', 0) = 'REVIEW' and t.codes(t.full(:'r430f'), 0) like '%KONFLIK_DENGAN_DATA_TERSIMPAN%' and t.wita('UJI BG 430', 'HCI_IDS') = '19-12-2026 21:55', t.full(:'r430f')::text);

-- Rounded actual times, and an actual HCI & IDS that is not the AUTO one.
select t.arrive_at('UJI BG 431', '21:00') as a431 \gset
select t.msg_for('UJI BG 431', '21:50 Alongside', jsonb_build_array(t.it('UJI BG 431', 'AS', '21:50', '21:50 Alongside'))) as r431 \gset
select t.msg_for('UJI BG 431', '22:12 Comm', jsonb_build_array(t.it('UJI BG 431', 'COMM', '22:12', '22:12 Comm'))) as r431b \gset
select t.ok('AU8 actual COMM 22:12 -> recorded 22:10 (nearest), reported 22:12 kept',
  t.wita('UJI BG 431', 'COMM') = '19-12-2026 22:10' and t.rep('UJI BG 431', 'COMM') = '19-12-2026 22:12' and t.ev('UJI BG 431') like '%COMM 22:10 AI', t.ev('UJI BG 431'));
select t.msg_for('UJI BG 431', '21:57 HCI & IDS', jsonb_build_array(t.it('UJI BG 431', 'HCI_IDS', '21:57', '21:57 HCI & IDS'))) as r431c \gset
select t.ok('AU9 actual HCI & IDS 21:57 rounds to the AUTO 21:55: confirmation (APPLIED, AI), reported 21:57 kept (0014)',
  t.st(:'r431c', 0) = 'APPLIED' and t.ev('UJI BG 431') like '%HCI_IDS 21:55 AI%' and t.rep('UJI BG 431', 'HCI_IDS') = '19-12-2026 21:57', :'r431c');

select t.arrive_at('UJI BG 432', '21:00') as a432 \gset
select t.msg_for('UJI BG 432', '21:50 Alongside', jsonb_build_array(t.it('UJI BG 432', 'AS', '21:50', '21:50 Alongside'))) as r432 \gset
select t.msg_for('UJI BG 432', '22:15 Comm', jsonb_build_array(t.it('UJI BG 432', 'COMM', '22:15', '22:15 Comm'))) as r432b \gset
select t.msg_for('UJI BG 432', '22:03 HCI & IDS', jsonb_build_array(t.it('UJI BG 432', 'HCI_IDS', '22:03', '22:03 HCI & IDS'))) as r432c \gset
select t.ok('AU10 actual HCI & IDS 22:03 -> 22:05 replaces AUTO 21:55 (between A/S 21:50 and COMM 22:15), same row',
  t.st(:'r432c', 0) = 'APPLIED' and t.ev('UJI BG 432') = 'ARV 21:00 AI, AS 21:50 AI, HCI_IDS 22:05 AI, COMM 22:15 AI', t.ev('UJI BG 432') || ' ' || :'r432c');

select t.arrive_at('UJI BG 433', '21:00') as a433 \gset
select t.msg_for('UJI BG 433', '21:50 Alongside', jsonb_build_array(t.it('UJI BG 433', 'AS', '21:50', '21:50 Alongside'))) as r433 \gset
select t.audit_all() as au433 \gset
select t.msg_for('UJI BG 433', '21:58 HCI & IDS', jsonb_build_array(t.it('UJI BG 433', 'HCI_IDS', '21:58', '21:58 HCI & IDS'))) as r433b \gset
select t.ok('AU11 actual HCI & IDS 21:58 -> 22:00 would equal COMM AUTO 22:00: REVIEW (HCI_IDS_SESUDAH_COMM), nothing changed',
  t.st(:'r433b', 0) = 'REVIEW' and t.codes(t.full(:'r433b'), 0) = 'HCI_IDS_SESUDAH_COMM'
  and t.ev('UJI BG 433') = 'ARV 21:00 AI, AS 21:50 AI, HCI_IDS 21:55 AUTO, COMM 22:00 AUTO', t.full(:'r433b')::text);

-- One message with several events.
select t.arrive_at('UJI BG 434', '21:00') as a434 \gset
select t.msg_for('UJI BG 434', E'21:50 Alongside\n21:55 HCI & IDS\n22:10 Comm',
  jsonb_build_array(t.it('UJI BG 434', 'AS', '21:50', '21:50 Alongside'), t.it('UJI BG 434', 'HCI_IDS', '21:55', '21:55 HCI & IDS'),
                    t.it('UJI BG 434', 'COMM', '22:10', '22:10 Comm'))) as r434 \gset
select t.ok('AU12 one message A/S 21:50, HCI & IDS 21:55, COMM 22:10: all APPLIED (HCI & IDS confirmed, 0014); one row each',
  t.st(:'r434', 0) = 'APPLIED' and t.st(:'r434', 1) = 'APPLIED' and t.st(:'r434', 2) = 'APPLIED'
  and t.ev('UJI BG 434') = 'ARV 21:00 AI, AS 21:50 AI, HCI_IDS 21:55 AI, COMM 22:10 AI', t.ev('UJI BG 434') || ' ' || :'r434');
select t.msg_for('UJI BG 434', E'22:10 Comm\n21:50 Alongside\n21:55 HCI & IDS',
  jsonb_build_array(t.it('UJI BG 434', 'COMM', '22:10', '22:10 Comm'), t.it('UJI BG 434', 'AS', '21:50', '21:50 Alongside'),
                    t.it('UJI BG 434', 'HCI_IDS', '21:55', '21:55 HCI & IDS'))) as r434b \gset
select t.ok('AU13 the same report sent again in another order: all DUPLICATE, nothing changes',
  t.st(:'r434b', 0) = 'DUPLICATE' and t.st(:'r434b', 1) = 'DUPLICATE' and t.st(:'r434b', 2) = 'DUPLICATE'
  and t.ev('UJI BG 434') = 'ARV 21:00 AI, AS 21:50 AI, HCI_IDS 21:55 AI, COMM 22:10 AI', :'r434b');
select t.msg_for('UJI BG 434', E'21:50 Alongside\n21:55 HCI & IDS\n22:10 Comm',
  jsonb_build_array(t.it('UJI BG 434', 'AS', '21:50', '21:50 Alongside'))) as r434c \gset
select t.ok('AU14 the very same message again: kept once (already processed), nothing changes',
  (:'r434c'::jsonb ->> 'already_processed') = 'true' and (:'r434c'::jsonb ->> 'message_id') = (:'r434'::jsonb ->> 'message_id')
  and t.ev('UJI BG 434') = 'ARV 21:00 AI, AS 21:50 AI, HCI_IDS 21:55 AI, COMM 22:10 AI', :'r434c');

-- Review Queue: an approved reading replaces the AUTO one the same way.
select t.arrive_at('UJI BG 435', '21:00') as a435 \gset
select t.msg_for('UJI BG 435', '21:50 Alongside', jsonb_build_array(t.it('UJI BG 435', 'AS', '21:50', '21:50 Alongside'))) as r435 \gset
select t.ids('UJI BG 435') as ids435 \gset
select t.msg_for('UJI BG 435', '22:10 Comm', jsonb_build_array(t.it('UJI BG 435', 'COMM', '22:10', '22:10 Comm') || '{"confidence":"low"}')) as r435b \gset
select t.ok('AU15 a doubtful COMM 22:10 goes to Review; COMM AUTO 22:00 untouched meanwhile',
  t.st(:'r435b', 0) = 'REVIEW' and t.ev('UJI BG 435') like '%COMM 22:00 AUTO', t.full(:'r435b')::text);
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :C, false);
select public.resolve_review_task(t.open_review(t.full(:'r435b'), 0), 'APPROVE') as rv435 \gset
select t.ok('AU16 Review approve: COMM AUTO 22:00 replaced by 22:10 in the same row (AI), outcome REPLACED_AUTO',
  (:'rv435'::jsonb ->> 'outcome') = 'REPLACED_AUTO' and t.ids('UJI BG 435') = :'ids435'
  and t.ev('UJI BG 435') = 'ARV 21:00 AI, AS 21:50 AI, HCI_IDS 21:55 AUTO, COMM 22:10 AI', t.ev('UJI BG 435') || ' ' || :'rv435');
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);

-- Late report: the actual COMM arrives after A/S was corrected.
select t.arrive_at('UJI BG 436', '21:00') as a436 \gset
select t.msg_for('UJI BG 436', '21:50 Alongside', jsonb_build_array(t.it('UJI BG 436', 'AS', '21:50', '21:50 Alongside'))) as r436 \gset
select t.upd('UJI BG 436', 'AS', '22:00');
select t.msg_for('UJI BG 436', '22:20 Comm', jsonb_build_array(t.it('UJI BG 436', 'COMM', '22:20', '22:20 Comm'))) as r436b \gset
select t.ok('AU17 late COMM 22:20 after the A/S correction to 22:00: replaces COMM AUTO 22:10; HCI & IDS AUTO 22:05 stays',
  t.st(:'r436b', 0) = 'APPLIED' and t.ev('UJI BG 436') = 'ARV 21:00 AI, AS 22:00 AI, HCI_IDS 22:05 AUTO, COMM 22:20 AI', t.ev('UJI BG 436'));
select t.ok('AU18 message text kept as sent, receive time kept separately from the event time',
  t.raw(:'r430c') = E'[UJI] BG UJI BG 430\n19-12-2026\n22:10 Comm' and t.received(:'r430c') is not null
  and t.received(:'r430c') <> (select occurred_at from public.activity_events where id = t.event_id('UJI BG 430', 'COMM')));

-- ===== K. Correcting A/S =====
select t.arrive('UJI BG 404') as a404 \gset
select t.msg_for('UJI BG 404', '08:30 Alongside', jsonb_build_array(t.it('UJI BG 404', 'AS', '08:30', '08:30 Alongside'))) as r404 \gset
select t.ids('UJI BG 404') as ids404 \gset
select t.berthing('UJI BG 404') as b404 \gset
select t.upd('UJI BG 404', 'AS', '09:00');
select t.ok('K1 A/S 08:30 -> 09:00: HCI & IDS 09:05, COMM 09:10 (AUTO, before any actual report)',
  t.ev('UJI BG 404') = 'ARV 08:00 AI, AS 09:00 AI, HCI_IDS 09:05 AUTO, COMM 09:10 AUTO', t.ev('UJI BG 404'));
select t.upd('UJI BG 404', 'AS', '08:45');
select t.upd('UJI BG 404', 'AS', '09:00');
select t.upd('UJI BG 404', 'AS', '09:00');
select t.ok('K2 repeated corrections (09:00 -> 08:45 -> 09:00 -> 09:00) end consistent',
  t.ev('UJI BG 404') = 'ARV 08:00 AI, AS 09:00 AI, HCI_IDS 09:05 AUTO, COMM 09:10 AUTO', t.ev('UJI BG 404'));
select t.ok('K3 same rows (ids unchanged, no new rows), provenance AUTO, berthing number unchanged',
  t.ids('UJI BG 404') = :'ids404' and t.n('UJI BG 404', 'HCI_IDS') = 1 and t.n('UJI BG 404', 'COMM') = 1 and t.berthing('UJI BG 404') = :'b404' and :'b404' <> '-');
select t.upd('UJI BG 404', 'AS', '09:01');
select t.ok('K4 a corrected A/S is rounded up again: 09:01 -> 09:05, HCI & IDS 09:10, COMM 09:15',
  t.ev('UJI BG 404') = 'ARV 08:00 AI, AS 09:05 AI, HCI_IDS 09:10 AUTO, COMM 09:15 AUTO' and t.rep('UJI BG 404', 'AS') = '19-12-2026 09:01', t.ev('UJI BG 404'));
select t.upd('UJI BG 404', 'AS', '09:00');

-- After both were confirmed by messages (UJI BG 430: A/S 21:50, HCI & IDS 21:55 AI, COMM 22:10 AI). Owner decision
-- 24-12-2026 (0014): confirmed events are locked; the correction is allowed only while the order stays valid.
select t.audit_all() as au430k \gset
select t.expect_err_detail('K5 A/S 21:50 -> 21:58 (-> 22:00) after HCI & IDS 21:55 was confirmed: refused, the confirmed time is not moved',
  $q$select t.upd('UJI BG 430', 'AS', '21:58')$q$, 'AS_KOREKSI_KONFLIK', '%HCI & IDS 19-12-2026 21:55 (dari pesan)%');
select t.ok('K5b nothing changed (no partial change, no audit rows)',
  t.ev('UJI BG 430') = 'ARV 21:00 AI, AS 21:50 AI, HCI_IDS 21:55 AI, COMM 22:10 AI' and t.audit_all() = :au430k, t.ev('UJI BG 430'));
select t.upd('UJI BG 430', 'AS', '21:45');
select t.ok('K5c A/S -> 21:45 keeps the order: allowed; confirmed HCI & IDS 21:55 and COMM 22:10 stay (not recalculated)',
  t.ev('UJI BG 430') = 'ARV 21:00 AI, AS 21:45 AI, HCI_IDS 21:55 AI, COMM 22:10 AI', t.ev('UJI BG 430'));

-- Only the actual COMM came in; HCI & IDS is still AUTO and still follows A/S.
select t.arrive_at('UJI BG 437', '21:00') as a437 \gset
select t.msg_for('UJI BG 437', '21:50 Alongside', jsonb_build_array(t.it('UJI BG 437', 'AS', '21:50', '21:50 Alongside'))) as r437 \gset
select t.msg_for('UJI BG 437', '22:10 Comm', jsonb_build_array(t.it('UJI BG 437', 'COMM', '22:10', '22:10 Comm'))) as r437b \gset
select t.upd('UJI BG 437', 'AS', '21:58');
select t.ok('K6 A/S 21:50 -> 21:58 (-> 22:00) after the actual COMM: HCI & IDS AUTO -> 22:05, COMM 22:10 (actual) untouched',
  t.ev('UJI BG 437') = 'ARV 21:00 AI, AS 22:00 AI, HCI_IDS 22:05 AUTO, COMM 22:10 AI', t.ev('UJI BG 437'));
select t.audit_all() as au437 \gset
select t.expect_err('K6b A/S -> 22:03 (-> 22:05) would put HCI & IDS 22:10 on COMM 22:10: refused (AS_KOREKSI_KONFLIK)',
  $q$select t.upd('UJI BG 437', 'AS', '22:03')$q$, 'AS_KOREKSI_KONFLIK');
select t.ok('K6c nothing changed (no partial change, no audit rows)',
  t.ev('UJI BG 437') = 'ARV 21:00 AI, AS 22:00 AI, HCI_IDS 22:05 AUTO, COMM 22:10 AI' and t.audit_all() = :au437, t.ev('UJI BG 437'));

-- Hand-entered times: the correction is allowed while the order stays valid (owner, 24-12-2026).
select t.arrive('UJI BG 405') as a405 \gset
select t.add('UJI BG 405', 'AS', '08:30') is not null as ok405 \gset
select t.upd('UJI BG 405', 'COMM', '08:50');
select t.upd('UJI BG 405', 'HCI_IDS', '08:42');
select t.ok('K7 hand-edited COMM 08:50 and HCI & IDS 08:42 (-> 08:40) are MANUAL',
  t.ev('UJI BG 405') = 'ARV 08:00 AI, AS 08:30 MANUAL, HCI_IDS 08:40 MANUAL, COMM 08:50 MANUAL', t.ev('UJI BG 405'));
select t.upd('UJI BG 405', 'AS', '08:28');
select t.ok('K8 A/S 08:30 -> 08:28 rounds up to 08:30 again: nothing changes',
  t.ev('UJI BG 405') = 'ARV 08:00 AI, AS 08:30 MANUAL, HCI_IDS 08:40 MANUAL, COMM 08:50 MANUAL', t.ev('UJI BG 405'));
select t.expect_ok('K8b A/S -> 08:35 with manual HCI & IDS 08:40 and COMM 08:50: the order stays valid, so it is allowed', $q$select t.upd('UJI BG 405', 'AS', '08:35')$q$);
select t.ok('K8c manual HCI & IDS and COMM are not moved',
  t.ev('UJI BG 405') = 'ARV 08:00 AI, AS 08:35 MANUAL, HCI_IDS 08:40 MANUAL, COMM 08:50 MANUAL', t.ev('UJI BG 405'));
select t.audit_all() as au405 \gset
select t.expect_err_detail('K9 A/S -> 08:40 would put the manual HCI & IDS on A/S: refused; the reason names the manual event',
  $q$select t.upd('UJI BG 405', 'AS', '08:40')$q$, 'AS_KOREKSI_KONFLIK', '%HCI & IDS 19-12-2026 08:40 (manual)%');
select t.expect_err('K10 A/S -> 08:52 (-> 08:55) would put A/S after the manual events: refused', $q$select t.upd('UJI BG 405', 'AS', '08:52')$q$, 'AS_KOREKSI_KONFLIK');
select t.ok('K10b refused corrections changed nothing and left no audit rows',
  t.ev('UJI BG 405') = 'ARV 08:00 AI, AS 08:35 MANUAL, HCI_IDS 08:40 MANUAL, COMM 08:50 MANUAL' and t.audit_all() = :au405, t.ev('UJI BG 405'));

select t.arrive('UJI BG 406') as a406 \gset
select t.add('UJI BG 406', 'AS', '08:30') is not null as ok406 \gset
select t.upd('UJI BG 406', 'COMM', '08:50');
select t.upd('UJI BG 406', 'AS', '08:20');
select t.ok('K11 hand-edited COMM 08:50 stays when A/S is corrected to 08:20; HCI & IDS AUTO -> 08:25 (valid order: allowed)',
  t.ev('UJI BG 406') = 'ARV 08:00 AI, AS 08:20 MANUAL, HCI_IDS 08:25 AUTO, COMM 08:50 MANUAL', t.ev('UJI BG 406'));
select t.upd('UJI BG 406', 'AS', '08:40');
select t.ok('K12 A/S -> 08:40: HCI & IDS AUTO 08:45, manual COMM 08:50 untouched (allowed)',
  t.ev('UJI BG 406') = 'ARV 08:00 AI, AS 08:40 MANUAL, HCI_IDS 08:45 AUTO, COMM 08:50 MANUAL', t.ev('UJI BG 406'));
select t.expect_err('K13 A/S -> 08:45 would put HCI & IDS 08:50 on the manual COMM: refused', $q$select t.upd('UJI BG 406', 'AS', '08:45')$q$, 'AS_KOREKSI_KONFLIK');
select t.expect_ok('K14 the same A/S time again is not a conflict', $q$select t.upd('UJI BG 406', 'AS', '08:40')$q$);

select t.msg_for('UJI BG 404', '08:45 Alongside', jsonb_build_array(t.it('UJI BG 404', 'AS', '08:45', '08:45 Alongside'))) as r404b \gset
select t.ok('K15 a message with another A/S time goes to Review (KONFLIK); nothing is moved',
  t.st(:'r404b', 0) = 'REVIEW' and t.codes(t.full(:'r404b'), 0) = 'KONFLIK_DENGAN_DATA_TERSIMPAN'
  and t.ev('UJI BG 404') = 'ARV 08:00 AI, AS 09:00 AI, HCI_IDS 09:05 AUTO, COMM 09:10 AUTO', t.full(:'r404b')::text);

-- ===== A. Database guard =====
select t.arrive('UJI BG 401') as a401 \gset
select t.counts() as c401 \gset
select t.expect_err('A1 form: HCI & IDS without A/S is refused', $q$select t.add('UJI BG 401', 'HCI_IDS', '08:20')$q$, 'HCI_IDS_SEBELUM_AS');
select t.ok('A1b nothing recorded, no berthing number used', t.ev('UJI BG 401') = 'ARV 08:00 AI' and t.counts() = :'c401' and t.berthing('UJI BG 401') = '-', t.ev('UJI BG 401'));

select t.arrive('UJI BG 402') as a402 \gset
select t.add('UJI BG 402', 'AS', '08:30') is not null as ok402 \gset
select t.del('UJI BG 402', 'HCI_IDS');
select t.expect_err('A2 form: HCI & IDS earlier than A/S is refused', $q$select t.add('UJI BG 402', 'HCI_IDS', '08:25')$q$, 'HCI_IDS_SEBELUM_AS');
select t.expect_err('A2b form: HCI & IDS at the same minute as A/S is refused', $q$select t.add('UJI BG 402', 'HCI_IDS', '08:30')$q$, 'HCI_IDS_SEBELUM_AS');
select t.expect_err('A2c form: HCI & IDS 08:32 rounds to 08:30 = A/S: refused', $q$select t.add('UJI BG 402', 'HCI_IDS', '08:32')$q$, 'HCI_IDS_SEBELUM_AS');
select t.expect_err('A2d form: HCI & IDS at or after COMM is refused', $q$select t.add('UJI BG 402', 'HCI_IDS', '08:40')$q$, 'HCI_IDS_SESUDAH_COMM');
select t.add('UJI BG 402', 'HCI_IDS', '08:36') is not null as ok402b \gset
select t.ok('A3 form: HCI & IDS 08:36 after A/S and before COMM is recorded at 08:35 (MANUAL), reported 08:36',
  t.ev('UJI BG 402') = 'ARV 08:00 AI, AS 08:30 MANUAL, HCI_IDS 08:35 MANUAL, COMM 08:40 AUTO' and t.rep('UJI BG 402', 'HCI_IDS') = '19-12-2026 08:36', t.ev('UJI BG 402'));
select t.expect_err('A3b form: moving HCI & IDS to 08:29 (-> 08:30 = A/S) is refused', $q$select t.upd('UJI BG 402', 'HCI_IDS', '08:29')$q$, 'HCI_IDS_SEBELUM_AS');
select t.expect_err('A3c form: moving COMM to 08:36 (-> 08:35 = HCI & IDS) is refused', $q$select t.upd('UJI BG 402', 'COMM', '08:36')$q$, 'HCI_IDS_SESUDAH_COMM');
select t.ok('A3d refused moves changed nothing', t.ev('UJI BG 402') = 'ARV 08:00 AI, AS 08:30 MANUAL, HCI_IDS 08:35 MANUAL, COMM 08:40 AUTO', t.ev('UJI BG 402'));

select t.arrive('UJI BG 403') as a403 \gset
select t.msg_for('UJI BG 403', '08:30 Alongside', jsonb_build_array(t.it('UJI BG 403', 'AS', '08:30', '08:30 Alongside'))) as r403 \gset
select t.msg_for('UJI BG 403', E'08:35 HCI\n08:35 IDS', jsonb_build_array(t.it('UJI BG 403', 'HCI_IDS', '08:35', '08:35 HCI'), t.it('UJI BG 403', 'HCI_IDS', '08:35', '08:35 IDS'))) as r403b \gset
select t.ok('A4 "HCI" and "IDS" at A/S + 5 stay one event: the first confirms it (APPLIED, 0014), the second is DUPLICATE',
  t.st(:'r403b', 0) = 'APPLIED' and t.st(:'r403b', 1) = 'DUPLICATE' and t.n('UJI BG 403', 'HCI_IDS') = 1 and t.ev('UJI BG 403') like '%HCI_IDS 08:35 AI%', :'r403b');
select t.expect_err('A5 no separate code HCI', $q$select t.add('UJI BG 403', 'HCI', '08:36')$q$, 'EVENT_TYPE_INVALID');
select t.expect_err('A5b no separate code IDS', $q$select t.add('UJI BG 403', 'IDS', '08:36')$q$, 'EVENT_TYPE_INVALID');
select t.expect_err('A6 second HCI & IDS is refused', $q$select t.add('UJI BG 403', 'HCI_IDS', '08:36')$q$, 'EVENT_EXISTS');
select t.ok('A6b still one HCI & IDS', t.n('UJI BG 403', 'HCI_IDS') = 1);

-- ===== D. Message intake and Review =====
select t.arrive('UJI BG 408') as a408 \gset
select t.counts() as c408 \gset
select t.msg_for('UJI BG 408', '08:20 HCI', jsonb_build_array(t.it('UJI BG 408', 'HCI_IDS', '08:20', '08:20 HCI'))) as r408 \gset
select t.ok('D20 "HCI" before any A/S goes to Review (HCI_IDS_SEBELUM_AS), nothing recorded',
  t.st(:'r408', 0) = 'REVIEW' and t.codes(:'r408', 0) = 'HCI_IDS_SEBELUM_AS' and t.ev('UJI BG 408') = 'ARV 08:00 AI', :'r408');
select t.ok('D20b the reason says why, in words for the coordinator',
  (:'r408'::jsonb -> 'items' -> 0 -> 'reasons' -> 0 ->> 'detail') = 'A/S belum tercatat untuk aktivitas ini', :'r408');
select t.ok('D20c the review task stores the same reason', (select reasons from t.review_tasks_all() where id = t.open_review(:'r408', 0)) -> 0 ->> 'code' = 'HCI_IDS_SEBELUM_AS');
select t.msg_for('UJI BG 408', '08:21 IDS', jsonb_build_array(t.it('UJI BG 408', 'HCI_IDS', '08:21', '08:21 IDS'))) as r408b \gset
select t.ok('D21 "IDS" before any A/S goes to Review too', t.st(:'r408b', 0) = 'REVIEW' and t.codes(:'r408b', 0) = 'HCI_IDS_SEBELUM_AS' and t.n('UJI BG 408', 'HCI_IDS') = 0, :'r408b');
select t.ok('D25 refused HCI & IDS used no berthing number and added no row', t.counts() = :'c408' and t.berthing('UJI BG 408') = '-', t.counts());
select t.ok('D24 original message text stored unchanged', t.raw(:'r408') = E'[UJI] BG UJI BG 408\n19-12-2026\n08:20 HCI');
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :C, false);
select t.expect_err('D20d Review: approving HCI & IDS before A/S is refused', format('select public.resolve_review_task(%L, ''APPROVE'')', t.open_review(:'r408', 0)), 'HCI_IDS_SEBELUM_AS');
select t.ok('D20e review task still open after the refusal', t.open_review(:'r408', 0) is not null);
select t.expect_ok('D20f Review: Tolak still works', format('select public.resolve_review_task(%L, ''REJECT'', ''UJI ditolak: sebelum A/S'')', t.open_review(:'r408b', 0)));
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);

select t.arrive('UJI BG 409') as a409 \gset
select t.msg_for('UJI BG 409', E'08:35 HCI & IDS\n08:30 Alongside\n08:40 Comm',
  jsonb_build_array(t.it('UJI BG 409', 'HCI_IDS', '08:35', '08:35 HCI & IDS'), t.it('UJI BG 409', 'AS', '08:30', '08:30 Alongside'),
                    t.it('UJI BG 409', 'COMM', '08:40', '08:40 Comm'))) as r409 \gset
select t.ok('D22 HCI & IDS written above A/S: A/S recorded first, then HCI & IDS and COMM confirm A/S + 5 / + 10 (APPLIED, AI; 0014)',
  t.st(:'r409', 0) = 'APPLIED' and t.st(:'r409', 1) = 'APPLIED' and t.st(:'r409', 2) = 'APPLIED'
  and t.ev('UJI BG 409') = 'ARV 08:00 AI, AS 08:30 AI, HCI_IDS 08:35 AI, COMM 08:40 AI', t.ev('UJI BG 409') || ' ' || :'r409');
select t.ok('D22b answer keeps message order (index 0, 1, 2) and one HCI & IDS',
  (:'r409'::jsonb -> 'items' -> 0 ->> 'index') = '0' and (:'r409'::jsonb -> 'items' -> 2 ->> 'index') = '2' and t.n('UJI BG 409', 'HCI_IDS') = 1);

select t.arrive('UJI BG 410') as a410 \gset
select t.msg_for('UJI BG 410', '08:33 Comm', jsonb_build_array(t.it('UJI BG 410', 'COMM', '08:33', '08:33 Comm'))) as r410 \gset
select t.counts() as c410 \gset
select t.msg_for('UJI BG 410', '08:30 Alongside', jsonb_build_array(t.it('UJI BG 410', 'AS', '08:30', '08:30 Alongside'))) as r410b \gset
select t.ok('D23 A/S whose HCI & IDS (08:35) would not be before COMM 08:33 (-> 08:35) goes to Review (HCI_IDS_SESUDAH_COMM)',
  t.st(:'r410b', 0) = 'REVIEW' and t.codes(:'r410b', 0) = 'HCI_IDS_SESUDAH_COMM', :'r410b');
select t.ok('D23b ...and no A/S, no HCI & IDS, no berthing number were kept', t.counts() = :'c410' and t.berthing('UJI BG 410') = '-'
  and t.ev('UJI BG 410') = 'ARV 08:00 AI, COMM 08:35 AI', t.ev('UJI BG 410') || ' ' || t.counts());

-- ===== L. An explicit WhatsApp report locks the AUTO event (owner decision 24-12-2026, migration 0014) =====
reset role;
create or replace function t.ingest_at(p_text text, p_sent timestamptz, p_items jsonb) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  v := public.submit_incoming_message(p_text, 'PASTE', 'OTHER', p_sent, 'UJI GRUP', 'UJI PENGIRIM', true, null);
  return t.full(public.apply_message_extraction((v ->> 'id')::uuid, 'rules-v2', p_items));
end $$;
create or replace function t.audit_ev() returns integer language sql security definer set search_path = public as $$
  select count(*)::integer from public.audit_logs where table_name = 'activity_events' $$;
grant execute on all functions in schema t to anon, authenticated;
set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);
select t.arrive_at('UJI BG 440', '21:00') as a440 \gset
select t.msg_for('UJI BG 440', '21:50 Alongside', jsonb_build_array(t.it('UJI BG 440', 'AS', '21:50', '21:50 Alongside'))) as r440 \gset
select t.ids('UJI BG 440') as ids440 \gset
select t.msg_for('UJI BG 440', '22:00 Comm', jsonb_build_array(t.it('UJI BG 440', 'COMM', '22:00', '22:00 Comm'))) as r440b \gset
select t.ok('L1 explicit COMM 22:00 = AUTO 22:00: APPLIED, source AI, same row, message linked, audit AUTO 22:00 -> AI 22:00',
  t.st(:'r440b', 0) = 'APPLIED' and t.ev('UJI BG 440') = 'ARV 21:00 AI, AS 21:50 AI, HCI_IDS 21:55 AUTO, COMM 22:00 AI'
  and t.ids('UJI BG 440') = :'ids440' and t.msg_id('UJI BG 440', 'COMM') = (:'r440b'::jsonb ->> 'message_id')::uuid
  and t.last_audit('UJI BG 440', 'COMM') = 'AUTO 22:00 -> AI 22:00', t.ev('UJI BG 440') || ' ' || :'r440b');
select t.upd('UJI BG 440', 'AS', '21:45');
select t.ok('L2 A/S corrected to 21:45: unconfirmed HCI & IDS AUTO -> 21:50, confirmed COMM 22:00 stays (locked)',
  t.ev('UJI BG 440') = 'ARV 21:00 AI, AS 21:45 AI, HCI_IDS 21:50 AUTO, COMM 22:00 AI', t.ev('UJI BG 440'));
select t.audit_all() as au440 \gset
select t.expect_err_detail('L3 A/S -> 21:55 would put HCI & IDS AUTO 22:00 on the confirmed COMM 22:00: refused, reason names it',
  $q$select t.upd('UJI BG 440', 'AS', '21:55')$q$, 'AS_KOREKSI_KONFLIK', '%COMM 19-12-2026 22:00 (dari pesan)%');
select t.ok('L3b nothing changed, no audit rows', t.ev('UJI BG 440') = 'ARV 21:00 AI, AS 21:45 AI, HCI_IDS 21:50 AUTO, COMM 22:00 AI' and t.audit_all() = :au440, t.ev('UJI BG 440'));
select t.msg_for('UJI BG 440', '22:00 Commenced loading', jsonb_build_array(t.it('UJI BG 440', 'COMM', '22:00', '22:00 Commenced loading'))) as r440c \gset
select t.ok('L4 the same confirmation again: DUPLICATE, no new row, no audit row', t.st(:'r440c', 0) = 'DUPLICATE' and t.n('UJI BG 440', 'COMM') = 1 and t.audit_all() = :au440, :'r440c');
select t.msg_for('UJI BG 440', '22:05 Comm', jsonb_build_array(t.it('UJI BG 440', 'COMM', '22:05', '22:05 Comm'))) as r440d \gset
select t.ok('L5 a different report after the confirmation: REVIEW (KONFLIK), confirmed COMM 22:00 stays',
  t.st(:'r440d', 0) = 'REVIEW' and t.codes(t.full(:'r440d'), 0) like '%KONFLIK_DENGAN_DATA_TERSIMPAN%' and t.wita('UJI BG 440', 'COMM') = '19-12-2026 22:00', t.full(:'r440d')::text);
select t.ok('L5b the conflicting message is kept as sent, with an open review task', t.raw(:'r440d') = E'[UJI] BG UJI BG 440\n19-12-2026\n22:05 Comm' and t.open_review(t.full(:'r440d'), 0) is not null);

-- Equal time alone is not a confirmation: only an item read from a message (or approved in Review) confirms.
select t.arrive_at('UJI BG 441', '21:00') as a441 \gset
select t.add('UJI BG 441', 'AS', '21:50') is not null as ok441 \gset
select t.expect_err('L6 form: adding HCI & IDS 21:55 by hand next to the AUTO 21:55 is refused (EVENT_EXISTS), not a confirmation',
  $q$select t.add('UJI BG 441', 'HCI_IDS', '21:55')$q$, 'EVENT_EXISTS');
select t.upd('UJI BG 441', 'COMM', '22:00');
select t.msg_for('UJI BG 441', '22:30 Stop loading hujan', jsonb_build_array(t.it('UJI BG 441', 'STOP_LOADING', '22:30', '22:30 Stop loading hujan') || '{"reason":"hujan"}')) as r441 \gset
select t.ok('L6b saving the same COMM time and a message about another event confirm nothing: HCI & IDS and COMM stay AUTO',
  t.ev('UJI BG 441') like 'ARV 21:00 AI, AS 21:50 MANUAL, HCI_IDS 21:55 AUTO, COMM 22:00 AUTO%', t.ev('UJI BG 441'));
select t.msg_for('UJI BG 441', '21:55 HCI & IDS', jsonb_build_array(t.it('UJI BG 441', 'HCI_IDS', '21:55', '21:55 HCI & IDS') || '{"confidence":"low"}')) as r441b \gset
select t.ok('L7 a doubtful HCI & IDS 21:55 goes to Review; until approved the AUTO row stays AUTO', t.st(:'r441b', 0) = 'REVIEW' and t.ev('UJI BG 441') like '%HCI_IDS 21:55 AUTO%', t.full(:'r441b')::text);
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :C, false);
select public.resolve_review_task(t.open_review(t.full(:'r441b'), 0), 'APPROVE') as rv441 \gset
select t.ok('L7b Review approve at the AUTO time: outcome CONFIRMED_AUTO, source AI (locked), still one HCI & IDS',
  (:'rv441'::jsonb ->> 'outcome') = 'CONFIRMED_AUTO' and t.ev('UJI BG 441') like '%HCI_IDS 21:55 AI%' and t.n('UJI BG 441', 'HCI_IDS') = 1, :'rv441');
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);

-- Midnight and the date change (WITA): the confirmation is on 20-12, A/S on 19-12.
select t.arrive_at('UJI BG 442', '21:00') as a442 \gset
select t.msg_for('UJI BG 442', '23:50 Alongside', jsonb_build_array(t.it('UJI BG 442', 'AS', '23:50', '23:50 Alongside'))) as r442 \gset
select t.ingest_at(E'[UJI] BG UJI BG 442\n20-12-2026\n00:00 Comm', '2026-12-20 00:20+08',
  jsonb_build_array(t.it('UJI BG 442', 'COMM', '00:00', '00:00 Comm') || '{"date":"2026-12-20"}')) as r442b \gset
select t.ok('L8 A/S 19-12 23:50, COMM AUTO 20-12 00:00 confirmed by a message of 20-12: APPLIED, AI',
  t.st(:'r442b', 0) = 'APPLIED' and t.wita('UJI BG 442', 'COMM') = '20-12-2026 00:00' and t.ev('UJI BG 442') like '%COMM 00:00 AI', t.ev('UJI BG 442') || ' ' || :'r442b');
select t.upd('UJI BG 442', 'AS', '23:46');
select t.ok('L8b A/S -> 19-12 23:46 rounds up to 23:50: unchanged', t.wita('UJI BG 442', 'AS') = '19-12-2026 23:50' and t.wita('UJI BG 442', 'HCI_IDS') = '19-12-2026 23:55', t.ev('UJI BG 442'));
select t.upd('UJI BG 442', 'AS', '23:45');
select t.ok('L8c A/S -> 23:45: HCI & IDS AUTO follows (23:50), confirmed COMM 20-12 00:00 stays (locked across midnight)',
  t.wita('UJI BG 442', 'AS') = '19-12-2026 23:45' and t.wita('UJI BG 442', 'HCI_IDS') = '19-12-2026 23:50'
  and t.wita('UJI BG 442', 'COMM') = '20-12-2026 00:00' and t.ev('UJI BG 442') like '%COMM 00:00 AI', t.ev('UJI BG 442'));

-- ===== B. A chronology conflict created by the rounding goes to Review (owner decision 24-12-2026) =====
select t.arrive_at('UJI BG 445', '21:00') as a445 \gset
select t.msg_for('UJI BG 445', '21:51 Alongside', jsonb_build_array(t.it('UJI BG 445', 'AS', '21:51', '21:51 Alongside'))) as r445 \gset
select t.ok('B1 A/S 21:51 is recorded at 21:55 (up); HCI & IDS 22:00 and COMM 22:05 AUTO',
  t.ev('UJI BG 445') = 'ARV 21:00 AI, AS 21:55 AI, HCI_IDS 22:00 AUTO, COMM 22:05 AUTO', t.ev('UJI BG 445'));
select t.ids('UJI BG 445') as ids445 \gset
select t.audit_ev() as au445 \gset
select t.msg_for('UJI BG 445', '21:52 HCI & IDS', jsonb_build_array(t.it('UJI BG 445', 'HCI_IDS', '21:52', '21:52 HCI & IDS'))) as r445b \gset
select t.ok('B2 HCI & IDS 21:52 -> 21:50 comes before A/S 21:55: REVIEW (HCI_IDS_SEBELUM_AS), the reason lists the stored times',
  t.st(:'r445b', 0) = 'REVIEW' and t.codes(t.full(:'r445b'), 0) = 'HCI_IDS_SEBELUM_AS'
  and (t.full(:'r445b') -> 'items' -> 0 -> 'reasons' -> 0 ->> 'detail') like '%A/S 19-12-2026 21:55%', t.full(:'r445b')::text);
select t.ok('B2b refused as a whole: the valid events, their rows and the audit trail are unchanged',
  t.ev('UJI BG 445') = 'ARV 21:00 AI, AS 21:55 AI, HCI_IDS 22:00 AUTO, COMM 22:05 AUTO' and t.ids('UJI BG 445') = :'ids445' and t.audit_ev() = :au445,
  t.ev('UJI BG 445') || ' event audit +' || (t.audit_ev() - :au445));
select t.ok('B2c the original message is kept as sent, and the review task stores the reason',
  t.raw(:'r445b') = E'[UJI] BG UJI BG 445\n19-12-2026\n21:52 HCI & IDS'
  and (select reasons from t.review_tasks_all() where id = t.open_review(t.full(:'r445b'), 0)) -> 0 ->> 'code' = 'HCI_IDS_SEBELUM_AS');
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :C, false);
select t.expect_err('B2d Review: approving it unchanged is refused again (HCI_IDS_SEBELUM_AS); the task stays open',
  format('select public.resolve_review_task(%L, ''APPROVE'')', t.open_review(t.full(:'r445b'), 0)), 'HCI_IDS_SEBELUM_AS');
select t.ok('B2e review task still open', t.open_review(t.full(:'r445b'), 0) is not null);
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);
select t.arrive_at('UJI BG 446', '21:00') as a446 \gset
select t.msg_for('UJI BG 446', E'21:51 Alongside\n21:52 HCI & IDS',
  jsonb_build_array(t.it('UJI BG 446', 'AS', '21:51', '21:51 Alongside'), t.it('UJI BG 446', 'HCI_IDS', '21:52', '21:52 HCI & IDS'))) as r446 \gset
-- Owner decision 24-12-2026 (migration 0015): the whole message goes to Review, nothing of it is recorded
-- (dbtest_atomic_review.sql tests it in full). Without 0015 the readings are handled one by one.
select t.ok('B3 the same two lines in one message: with 0015 the whole message goes to Review (nothing recorded); without 0015 A/S 21:55 is recorded and HCI & IDS goes to Review',
  (t.full(:'r446') ->> 'status') = 'NEEDS_REVIEW' and t.st(:'r446', 1) = 'REVIEW' and t.codes(t.full(:'r446'), 1) = 'HCI_IDS_SEBELUM_AS'
  and case when to_regprocedure('public.resolve_message_review(uuid,jsonb,text)') is not null
    then t.st(:'r446', 0) = 'REVIEW' and (t.full(:'r446') ->> 'held_whole') = 'true' and t.ev('UJI BG 446') = 'ARV 21:00 AI'
    else t.st(:'r446', 0) = 'APPLIED' and t.ev('UJI BG 446') = 'ARV 21:00 AI, AS 21:55 AI, HCI_IDS 22:00 AUTO, COMM 22:05 AUTO' end,
  t.ev('UJI BG 446') || ' ' || t.full(:'r446')::text);

-- ===== E. Integrity and security =====
-- UJI BG 404: A/S 08:30 -> 09:00 -> 08:45 -> 09:00 -> 09:00 -> 09:05 -> 09:00: 5 real recalculations.
select t.ok('E1 audit trail recorded each recalculation of HCI & IDS and COMM (5 UPDATE rows each)',
  t.audit_updates('UJI BG 404', 'HCI_IDS') = 5 and t.audit_updates('UJI BG 404', 'COMM') = 5,
  t.audit_updates('UJI BG 404', 'HCI_IDS') || '/' || t.audit_updates('UJI BG 404', 'COMM'));
select t.expect_err('E2 the check function is not callable by app users', $q$select public._check_hci_chronology(null)$q$, 'permission denied');
select t.expect_err('E2b the rounding function is not callable by app users', $q$select public._jf_round_time('AS', now())$q$, 'permission denied');
select t.expect_err('E2c the AUTO replacement is not callable by app users', $q$select public._record_reported_event(null, 'COMM', now(), null, null, null, null)$q$, 'permission denied');
select t.expect_err('E3 direct insert of an event is still denied', format('insert into public.activity_events (activity_id, event_type, occurred_at, source) values (%L, ''HCI_IDS'', now(), ''MANUAL'')', t.act_id('UJI BG 404')), 'permission denied');
select t.expect_err('E3b direct update of the reported time is denied', format('update public.activity_events set source_occurred_at = now() where activity_id = %L', t.act_id('UJI BG 404')), 'permission denied');
reset role; insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000b2','creator2@x'), ('00000000-0000-0000-0000-0000000000d1','staff@x');
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000b2','activity_creator'), ('00000000-0000-0000-0000-0000000000d1','staff');
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
select t.expect_err('E4 another creator cannot correct this A/S', $q$select t.upd('UJI BG 404', 'AS', '09:30')$q$, 'FORBIDDEN');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', false);
select t.expect_err('E4b staff cannot add HCI & IDS', $q$select t.add('UJI BG 402', 'HCI_IDS', '08:38')$q$, 'FORBIDDEN');
select t.ok('E4c staff still reads the events and their reported time (RLS unchanged)',
  (select count(*) from public.activity_events where activity_id = t.act_id('UJI BG 402') and source_occurred_at is not null) >= 1);
reset role; set role anon;
select t.expect_err('E4d anon cannot record events', format('select public.add_activity_event(%L, ''COMM'', now())', t.act_id('UJI BG 402')), 'permission denied');
reset role;
select t.ok('E5 RLS on activity_events unchanged: enabled, the same 4 policies as before 0013 (and as on Preview)',
  (select relrowsecurity from pg_class where oid = 'public.activity_events'::regclass)
  and (select string_agg(policyname, ',' order by policyname) from pg_policies where tablename = 'activity_events')
      = 'events delete,events insert,events read,events update');
set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);

-- WITA midnight with rounding: A/S 23:58 -> 00:00 the next day.
set timezone = 'America/New_York';
select t.arrive('UJI BG 411') as a411 \gset
select t.add('UJI BG 411', 'AS', '23:58') is not null as ok411 \gset
select t.ok('E6 A/S 19-12 23:58 WITA -> 20-12 00:00 (up); HCI & IDS 00:05, COMM 00:10 on 20-12; reported 19-12 23:58',
  t.wita('UJI BG 411', 'AS') = '20-12-2026 00:00' and t.wita('UJI BG 411', 'HCI_IDS') = '20-12-2026 00:05' and t.wita('UJI BG 411', 'COMM') = '20-12-2026 00:10'
  and t.rep('UJI BG 411', 'AS') = '19-12-2026 23:58', t.ev('UJI BG 411'));
select t.upd('UJI BG 411', 'AS', '23:54');
select t.ok('E6b A/S corrected to 19-12 23:54 -> 23:55; HCI & IDS 20-12 00:00 and COMM 20-12 00:05 cross midnight',
  t.wita('UJI BG 411', 'AS') = '19-12-2026 23:55' and t.wita('UJI BG 411', 'HCI_IDS') = '20-12-2026 00:00' and t.wita('UJI BG 411', 'COMM') = '20-12-2026 00:05', t.ev('UJI BG 411'));
select t.upd('UJI BG 411', 'AS', '00:01', '2026-12-20');
select t.ok('E6c A/S 20-12 00:01 -> 00:05; HCI & IDS 00:10, COMM 00:15 (session time zone New York)',
  t.wita('UJI BG 411', 'AS') = '20-12-2026 00:05' and t.wita('UJI BG 411', 'HCI_IDS') = '20-12-2026 00:10' and t.wita('UJI BG 411', 'COMM') = '20-12-2026 00:15');
reset timezone;

-- Last guard: a direct write by the table owner, outside every function.
reset role;
insert into public.activity_events (activity_id, event_type, occurred_at, source) values (t.act_id('UJI BG 408'), 'HCI_IDS', t.at('08:50'), 'MANUAL');
select t.ok('E7 owner insert of HCI & IDS without A/S refused at commit (trigger)', t.n('UJI BG 408', 'HCI_IDS') = 0);
update public.activity_events set occurred_at = t.at('08:25') where id = t.event_id('UJI BG 402', 'HCI_IDS');
select t.ok('E7b owner update of HCI & IDS before A/S refused at commit (trigger)', t.wita('UJI BG 402', 'HCI_IDS') = '19-12-2026 08:35');
-- 09:20 keeps the order (COMM after HCI & IDS 09:05), but an AUTO COMM must be A/S + 10 (AUTO_TIDAK_SESUAI_AS).
update public.activity_events set occurred_at = t.at('09:20') where id = t.event_id('UJI BG 404', 'COMM');
select t.ok('E7c owner update of an AUTO COMM away from A/S + 10 refused at commit', t.wita('UJI BG 404', 'COMM') = '19-12-2026 09:10');
insert into public.activity_events (activity_id, event_type, occurred_at, source, reason) values (t.act_id('UJI BG 404'), 'STOP_LOADING', t.at('10:12'), 'MANUAL', 'UJI langsung');
select t.ok('E7d owner insert at 10:12 is rounded by the trigger to 10:10 (last guard)',
  (select to_char(occurred_at at time zone 'Asia/Makassar', 'HH24:MI') from public.activity_events where reason = 'UJI langsung') = '10:10');
select t.ok('E8 no activity has more than one HCI & IDS, none has HCI or IDS codes',
  not exists (select 1 from public.activity_events where event_type = 'HCI_IDS' group by activity_id having count(*) > 1)
  and not exists (select 1 from public.activity_events where event_type in ('HCI', 'IDS')));
select t.ok('E9 every stored HCI & IDS is after its A/S and before its COMM',
  not exists (select 1 from public.activity_events h
    left join public.activity_events s on s.activity_id = h.activity_id and s.event_type = 'AS'
    left join public.activity_events c on c.activity_id = h.activity_id and c.event_type = 'COMM'
    where h.event_type = 'HCI_IDS' and (s.id is null or h.occurred_at <= s.occurred_at or c.occurred_at <= h.occurred_at)));
select t.ok('E10 every event recorded by this suite is on a 5-minute step (the older 22:52 row became 22:55 in R11b)',
  (select count(*) from public.activity_events where (extract(minute from occurred_at)::int % 5 <> 0 or extract(second from occurred_at) <> 0)) = 0);
select t.ok('E11 every AUTO HCI & IDS / COMM equals its A/S + 5 / + 10',
  not exists (select 1 from public.activity_events x join public.activity_events s on s.activity_id = x.activity_id and s.event_type = 'AS'
    where x.source = 'AUTO' and ((x.event_type = 'HCI_IDS' and x.occurred_at <> s.occurred_at + interval '5 minutes')
      or (x.event_type = 'COMM' and x.occurred_at <> s.occurred_at + interval '10 minutes'))));

reset role;
select name || '|' || ok || '|' || detail from t.results order by n;
select count(*) filter (where ok) || '|' || count(*) filter (where not ok) || '|' || count(*) from t.results;
