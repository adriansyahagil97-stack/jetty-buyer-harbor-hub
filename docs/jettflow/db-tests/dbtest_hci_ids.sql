-- Tests for business rule P4-4 (owner decision, 23-12-2026): HCI & IDS is ONE combined event with ONE time.
--   display "HCI & IDS", event code HCI_IDS, one line in the chronology, order A/S -> HCI & IDS -> COMM,
--   automatic time A/S + 5 minutes; never two events (HCI and IDS apart), never counted twice.
-- Throw-away database with 0000-0008 applied (0009-0012 optional). Test data only ("UJI ...", "[UJI] ...").
-- Run from the repository root:
--   psql -d <db> -q -t -A -f docs/jettflow/db-tests/dbtest_hci_ids.sql | grep -E '\|f\||^[0-9]+\|[0-9]+\|[0-9]+$'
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

set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);

-- ===== 1. A/S gives exactly one HCI & IDS at A/S + 5, then COMM at A/S + 10 =====
select t.arrive('UJI BG 301') as a1 \gset
select t.msg_for('UJI BG 301', '08:30 Alongside', jsonb_build_array(t.it('UJI BG 301', 'AS', '08:30', '08:30 Alongside'))) as r1 \gset
select t.ok('1a A/S 08:30 applied', t.st(:'r1', 0) = 'APPLIED', :'r1');
select t.ok('1b exactly one HCI & IDS, at 08:35 (A/S + 5), source AUTO; one COMM at 08:40',
  t.ev('UJI BG 301') = 'ARV 08:00 AI, AS 08:30 AI, HCI_IDS 08:35 AUTO, COMM 08:40 AUTO', t.ev('UJI BG 301'));
select t.ok('1c order A/S < HCI & IDS < COMM', t.ordered('UJI BG 301'));

-- ===== 2. "HCI" and "IDS" on two lines of one message, same time: still one event =====
select t.msg_for('UJI BG 301', E'08:35 HCI\n08:35 IDS',
  jsonb_build_array(t.it('UJI BG 301', 'HCI_IDS', '08:35', '08:35 HCI'), t.it('UJI BG 301', 'HCI_IDS', '08:35', '08:35 IDS'))) as r2 \gset
-- Owner decision 24-12-2026 (migration 0014): an explicit report at the AUTO time confirms it (source AI, locked).
select t.ok('2a the first line confirms the one stored HCI & IDS (APPLIED, AI), the second is its DUPLICATE (no review)',
  t.st(:'r2', 0) = 'APPLIED' and t.st(:'r2', 1) = 'DUPLICATE' and t.ev('UJI BG 301') like '%HCI_IDS 08:35 AI%', :'r2');
select t.ok('2b still exactly one HCI & IDS', t.n('UJI BG 301', 'HCI_IDS') = 1, t.ev('UJI BG 301'));

-- ===== 3. "HCI & IDS" reported again: duplicate, one event =====
select t.msg_for('UJI BG 301', '08:35 HCI & IDS', jsonb_build_array(t.it('UJI BG 301', 'HCI_IDS', '08:35', '08:35 HCI & IDS'))) as r3 \gset
select t.ok('3a "HCI & IDS" again: DUPLICATE', t.st(:'r3', 0) = 'DUPLICATE', :'r3');
select t.ok('3b still exactly one HCI & IDS', t.n('UJI BG 301', 'HCI_IDS') = 1);

-- ===== 4. one message with A/S, HCI & IDS and COMM: one of each =====
select t.arrive('UJI BG 302') as a4 \gset
select t.msg_for('UJI BG 302', E'08:30 Alongside\n08:35 HCI & IDS\n08:40 Commenced Loading',
  jsonb_build_array(t.it('UJI BG 302', 'AS', '08:30', '08:30 Alongside'), t.it('UJI BG 302', 'HCI_IDS', '08:35', '08:35 HCI & IDS'),
    t.it('UJI BG 302', 'COMM', '08:40', '08:40 Commenced Loading'))) as r4 \gset
select t.ok('4a A/S APPLIED; HCI & IDS and COMM confirm the automatic ones (APPLIED, AI; 0014)',
  t.st(:'r4', 0) = 'APPLIED' and t.st(:'r4', 1) = 'APPLIED' and t.st(:'r4', 2) = 'APPLIED'
  and t.ev('UJI BG 302') = 'ARV 08:00 AI, AS 08:30 AI, HCI_IDS 08:35 AI, COMM 08:40 AI', :'r4');
select t.ok('4b one HCI & IDS, one COMM, in order', t.n('UJI BG 302', 'HCI_IDS') = 1 and t.n('UJI BG 302', 'COMM') = 1 and t.ordered('UJI BG 302'), t.ev('UJI BG 302'));

-- ===== 5. a different time for HCI or IDS is a conflict for a person, never a second event =====
-- Since 0013 every time is rounded to the nearest 5 minutes (A/S up) before it is compared (owner decision
-- 24-12-2026). Until then 5a used "08:37" and 5b "08:36" as "a different time"; both now round to the stored
-- 08:35, so they are the same time: DUPLICATE, nothing changes. The original intent (a really different time is a
-- conflict, never a second event) is kept by 5d and 5e with times that do not round to 08:35.
select t.msg_for('UJI BG 301', '08:37 HCI', jsonb_build_array(t.it('UJI BG 301', 'HCI_IDS', '08:37', '08:37 HCI'))) as r5 \gset
select t.ok('5a "08:37 HCI" while 08:35 is stored: 08:37 rounds to 08:35, so DUPLICATE (0013 rounding)',
  t.st(:'r5', 0) = 'DUPLICATE', t.full(:'r5')::text);
select t.msg_for('UJI BG 301', E'08:35 HCI\n08:36 IDS',
  jsonb_build_array(t.it('UJI BG 301', 'HCI_IDS', '08:35', '08:35 HCI'), t.it('UJI BG 301', 'HCI_IDS', '08:36', '08:36 IDS'))) as r6 \gset
select t.ok('5b HCI 08:35 and IDS 08:36 in one message: both round to 08:35, both DUPLICATE (0013 rounding)',
  t.st(:'r6', 0) = 'DUPLICATE' and t.st(:'r6', 1) = 'DUPLICATE', :'r6');
select t.msg_for('UJI BG 301', '08:38 HCI', jsonb_build_array(t.it('UJI BG 301', 'HCI_IDS', '08:38', '08:38 HCI'))) as r5d \gset
select t.ok('5d "08:38 HCI" (rounds to 08:40) while 08:35 is stored and confirmed by a message: REVIEW, KONFLIK_DENGAN_DATA_TERSIMPAN',
  t.st(:'r5d', 0) = 'REVIEW' and t.codes(t.full(:'r5d'), 0) like '%KONFLIK_DENGAN_DATA_TERSIMPAN%', t.full(:'r5d')::text);
select t.msg_for('UJI BG 301', E'08:35 HCI\n08:39 IDS',
  jsonb_build_array(t.it('UJI BG 301', 'HCI_IDS', '08:35', '08:35 HCI'), t.it('UJI BG 301', 'HCI_IDS', '08:39', '08:39 IDS'))) as r6e \gset
select t.ok('5e HCI 08:35 and IDS 08:39 (rounds to 08:40) in one message: HCI DUPLICATE, IDS REVIEW (one time only)',
  t.st(:'r6e', 0) = 'DUPLICATE' and t.st(:'r6e', 1) = 'REVIEW', :'r6e');
select t.ok('5c still exactly one HCI & IDS at 08:35', t.n('UJI BG 301', 'HCI_IDS') = 1 and t.ev('UJI BG 301') like '%HCI_IDS 08:35%', t.ev('UJI BG 301'));

-- ===== 6. the database never stores HCI and IDS as two event types =====
select t.expect_err('6a a second HCI & IDS by hand is refused (EVENT_EXISTS)',
  format('select public.add_activity_event(%L, %L, %L)', t.act_id('UJI BG 301'), 'HCI_IDS', '2026-12-19 08:36+08'), 'EVENT_EXISTS');
select t.expect_err('6b event type "HCI" alone is refused', format('select public.add_activity_event(%L, %L, %L)', t.act_id('UJI BG 301'), 'HCI', '2026-12-19 08:36+08'), 'EVENT_TYPE_INVALID');
select t.expect_err('6c event type "IDS" alone is refused', format('select public.add_activity_event(%L, %L, %L)', t.act_id('UJI BG 301'), 'IDS', '2026-12-19 08:36+08'), 'EVENT_TYPE_INVALID');
reset role;
select t.expect_err('6d the table itself refuses an "IDS" row (check constraint), even for the owner',
  format('insert into public.activity_events (activity_id, event_type, occurred_at, source) values (%L, %L, %L, %L)', t.act_id('UJI BG 301'), 'IDS', '2026-12-19 08:36+08', 'MANUAL'), 'check');
set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);

-- ===== 7. correcting A/S moves the automatic HCI & IDS and COMM along; still one each, still in order =====
-- UJI BG 303: no report of HCI & IDS / COMM, so both are still AUTO.
select t.arrive('UJI BG 303') as a7 \gset
select t.msg_for('UJI BG 303', '08:30 Alongside', jsonb_build_array(t.it('UJI BG 303', 'AS', '08:30', '08:30 Alongside'))) as r7 \gset
select public.update_activity_event(t.event_id('UJI BG 303', 'AS'), '2026-12-19 08:45+08');
select t.ok('7a A/S 08:30 -> 08:45: HCI & IDS 08:50, COMM 08:55, one each',
  t.ev('UJI BG 303') = 'ARV 08:00 AI, AS 08:45 AI, HCI_IDS 08:50 AUTO, COMM 08:55 AUTO', t.ev('UJI BG 303'));
select t.ok('7b order A/S < HCI & IDS < COMM after the correction', t.ordered('UJI BG 303'));
-- UJI BG 302: HCI & IDS and COMM were confirmed by the message in 4 (0014): they are locked.
select t.expect_err('7c A/S -> 08:45 would put A/S after the confirmed HCI & IDS 08:35: refused',
  format('select public.update_activity_event(%L, %L)', t.event_id('UJI BG 302', 'AS'), '2026-12-19 08:45+08'), 'AS_KOREKSI_KONFLIK');
select public.update_activity_event(t.event_id('UJI BG 302', 'AS'), '2026-12-19 08:25+08');
select t.ok('7d A/S -> 08:25 keeps the order: allowed, confirmed HCI & IDS 08:35 and COMM 08:40 not moved',
  t.ev('UJI BG 302') = 'ARV 08:00 AI, AS 08:25 AI, HCI_IDS 08:35 AI, COMM 08:40 AI' and t.ordered('UJI BG 302'), t.ev('UJI BG 302'));

-- ===== 8. in all test data: never more than one HCI & IDS per activity, never an HCI or IDS row =====
reset role;
select t.ok('8a no activity has more than one HCI & IDS', not exists (
  select 1 from public.activity_events where event_type = 'HCI_IDS' group by activity_id having count(*) > 1));
select t.ok('8b no event stored as "HCI" or "IDS"', not exists (select 1 from public.activity_events where event_type in ('HCI', 'IDS')));
select t.ok('8c every review proposal for these lines uses the one code HCI_IDS', not exists (
  select 1 from public.review_tasks where proposed_item ->> 'event_type' in ('HCI', 'IDS')));

select n, name, ok, detail from t.results where not ok order by n;
select count(*) filter (where ok) || '|' || count(*) filter (where not ok) || '|' || count(*) from t.results;
