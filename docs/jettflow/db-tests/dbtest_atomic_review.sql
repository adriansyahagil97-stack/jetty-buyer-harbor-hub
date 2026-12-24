-- Tests for migration 0015 (owner decision 24-12-2026, business rule BR-T-15): a WhatsApp message with
-- several event reports that, after the 5-minute time rule, breaks the order (A/S -> HCI & IDS -> COMM,
-- nothing before ARV) goes to Review AS A WHOLE: nothing of it is recorded, the message stays as sent, every
-- reading and the reason are kept, and the Review decides the whole message in one call: all approved
-- readings are recorded together or none of them, no duplicate rows, the decision is in the audit trail.
-- Throw-away database with 0000-0010, 0013 and 0015 applied (0011, 0012, 0014 optional). Test data only.
-- Run from the repository root:
--   psql -d <db> -q -t -A -f docs/jettflow/db-tests/dbtest_atomic_review.sql | grep -E '\|f(alse)?\||^[0-9]+\|[0-9]+\|[0-9]+$'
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


-- Helpers for this suite (owner views, only to check what was stored).
create or replace function t.audit_ev() returns integer language sql security definer set search_path = public as $$
  select count(*)::integer from public.audit_logs where table_name = 'activity_events' $$;
create or replace function t.group_of(p jsonb) returns uuid language sql security definer set search_path = public as $$
  select review_group from public.review_tasks where message_id = (p ->> 'message_id')::uuid and review_group is not null limit 1 $$;
create or replace function t.tasks(p jsonb) returns text language sql security definer set search_path = public as $$
  select coalesce(string_agg(coalesce(item_index::text, '-') || ':' || status || ':' || coalesce(decision, '-'), ',' order by item_index), '')
  from public.review_tasks where message_id = (p ->> 'message_id')::uuid $$;
create or replace function t.task_id(p jsonb, i integer) returns uuid language sql security definer set search_path = public as $$
  select id from public.review_tasks where message_id = (p ->> 'message_id')::uuid and item_index = i $$;
create or replace function t.msg_status(p jsonb) returns text language sql security definer set search_path = public as $$
  select processing_status from public.incoming_messages where id = (p ->> 'message_id')::uuid $$;
-- Decisions for a whole message: p_map = {"<item index>": {"decision": ..., "item": {...}}, ...}.
create or replace function t.dec(p jsonb, p_map jsonb) returns jsonb language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('task_id', r.id) || (p_map -> r.item_index::text) order by r.item_index), '[]'::jsonb)
  from public.review_tasks r where r.message_id = (p ->> 'message_id')::uuid and r.review_group is not null and p_map ? r.item_index::text $$;
create or replace function t.resolve_msg(p jsonb, p_map jsonb, p_note text default null) returns jsonb language sql as $$
  select public.resolve_message_review((p ->> 'message_id')::uuid, t.dec(p, p_map), p_note) $$;
create or replace function t.ingest_at(p_text text, p_sent timestamptz, p_items jsonb) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  v := public.submit_incoming_message(p_text, 'PASTE', 'OTHER', p_sent, 'UJI GRUP', 'UJI PENGIRIM', true, null);
  return t.full(public.apply_message_extraction((v ->> 'id')::uuid, 'rules-v2', p_items));
end $$;
grant execute on all functions in schema t to anon, authenticated;
\set AS_ '{"0":{"decision":"APPROVE"},"1":{"decision":"APPROVE"}}'

set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);

-- ===== M1. The owner case: one message with A/S 21:51 and HCI & IDS 21:52 =====
select t.arrive_at('UJI BG 450', '21:00') as a450 \gset
select t.counts() as c450 \gset
select t.audit_ev() as ae450 \gset
select t.msg_for('UJI BG 450', E'21:51 Alongside\n21:52 HCI & IDS',
  jsonb_build_array(t.it('UJI BG 450', 'AS', '21:51', '21:51 Alongside'), t.it('UJI BG 450', 'HCI_IDS', '21:52', '21:52 HCI & IDS'))) as r450 \gset
select t.ok('M1 A/S 21:51 (-> 21:55) and HCI & IDS 21:52 (-> 21:50) in one message: the whole message goes to Review (NEEDS_REVIEW, held_whole)',
  t.full(:'r450') ->> 'status' = 'NEEDS_REVIEW' and (t.full(:'r450') ->> 'held_whole') = 'true'
  and t.st(:'r450', 0) = 'REVIEW' and t.st(:'r450', 1) = 'REVIEW' and (t.full(:'r450') ->> 'applied') = '0', t.full(:'r450')::text);
select t.ok('M1b A/S is NOT recorded: no A/S, no AUTO HCI & IDS / COMM, no berthing number used, no event row, no event audit row',
  t.ev('UJI BG 450') = 'ARV 21:00 AI' and t.berthing('UJI BG 450') = '-' and t.counts() = :'c450' and t.audit_ev() = :ae450,
  t.ev('UJI BG 450') || ' ' || t.counts());
select t.ok('M1c the conflict reason is kept on HCI & IDS (HCI_IDS_SEBELUM_AS, names A/S 21:55); A/S says why it is held and what it would have done',
  t.codes(t.full(:'r450'), 1) = 'HCI_IDS_SEBELUM_AS' and (t.full(:'r450') -> 'items' -> 1 -> 'reasons' -> 0 ->> 'detail') like '%A/S 19-12-2026 21:55%'
  and t.codes(t.full(:'r450'), 0) = 'PESAN_DITAHAN_UTUH' and (t.full(:'r450') -> 'items' -> 0 -> 'reasons' -> 0 ->> 'detail') like '%19-12-2026 21:55%'
  and (t.full(:'r450') -> 'items' -> 0 ->> 'held_status') = 'APPLIED', t.full(:'r450')::text);
select t.ok('M1d two open review tasks of one group, each with its reading (proposed_item) and reason; the task of A/S points at the activity',
  t.tasks(:'r450') = '0:OPEN:-,1:OPEN:-' and t.group_of(:'r450') is not null
  and (select count(distinct review_group) = 1 and bool_and(proposed_item ->> 'event_type' in ('AS', 'HCI_IDS')) and bool_and(jsonb_array_length(reasons) > 0)
       from t.review_tasks_all() where message_id = (:'r450'::jsonb ->> 'message_id')::uuid)
  and (select activity_id from t.review_tasks_all() where id = t.task_id(:'r450', 0)) = t.act_id('UJI BG 450'));
select t.ok('M1e message text kept as sent', t.raw(:'r450') = E'[UJI] BG UJI BG 450\n19-12-2026\n21:51 Alongside\n21:52 HCI & IDS');
select t.ok('M1f the result shown to non-reviewers has no reasons and no held details (0010 list)',
  (select processing_outcome from public.incoming_messages where id = (:'r450'::jsonb ->> 'message_id')::uuid)::text not like '%reasons%'
  and (select processing_outcome from public.incoming_messages where id = (:'r450'::jsonb ->> 'message_id')::uuid)::text not like '%held%');
select t.ok('M1g an Activity Creator does not see the review tasks (RLS unchanged)',
  (select count(*) from public.review_tasks where message_id = (:'r450'::jsonb ->> 'message_id')::uuid) = 0);
select public.apply_message_extraction((:'r450'::jsonb ->> 'message_id')::uuid, 'rules-v2',
  jsonb_build_array(t.it('UJI BG 450', 'AS', '21:51', '21:51 Alongside'))) as r450x \gset
select t.ok('M1h the same message handed in again: already processed, no new task, nothing recorded',
  (:'r450x'::jsonb ->> 'already_processed') = 'true' and t.tasks(:'r450') = '0:OPEN:-,1:OPEN:-' and t.ev('UJI BG 450') = 'ARV 21:00 AI');

-- ===== M2. The group can only be decided as a whole =====
select t.expect_err('M2 an Activity Creator cannot decide it', format('select t.resolve_msg(%L, %L)', :'r450', :'AS_'), 'FORBIDDEN');
reset role; set role anon;
select t.expect_err('M2b anon cannot call it', format('select public.resolve_message_review(%L, ''[]'')', :'r450'::jsonb ->> 'message_id'), 'permission denied');
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :C, false);
select t.expect_err('M2c Review: deciding one task of the group alone is refused (REVIEW_PESAN_UTUH)',
  format('select public.resolve_review_task(%L, ''REJECT'', ''UJI satu saja'')', t.task_id(:'r450', 1)), 'REVIEW_PESAN_UTUH');
-- Layer 1: app users have no write grant on review_tasks (since 0006). Layer 2 (0015): a trigger refuses a
-- write to a group outside the group functions, even by the table owner.
select t.expect_err('M2d a direct table update of one task of the group is refused (no write grant)',
  format('update public.review_tasks set status = ''REJECTED'' where id = %L', t.task_id(:'r450', 1)), 'permission denied');
select t.expect_err('M2e a direct insert of a task with a made-up group is refused (no write grant)',
  format('insert into public.review_tasks (message_id, reasons, review_group) values (%L, ''[]'', gen_random_uuid())', :'r450'::jsonb ->> 'message_id'), 'permission denied');
reset role;
select t.expect_err('M2f even the table owner cannot decide one task of the group directly (trigger: REVIEW_PESAN_UTUH)',
  format('update public.review_tasks set status = ''REJECTED'' where id = %L', t.task_id(:'r450', 1)), 'REVIEW_PESAN_UTUH');
select t.expect_err('M2f2 ...nor move a task out of its group', format('update public.review_tasks set review_group = null where id = %L', t.task_id(:'r450', 1)), 'REVIEW_PESAN_UTUH');
select t.expect_err('M2f3 ...nor make up a group', format('insert into public.review_tasks (message_id, reasons, review_group) values (%L, ''[]'', gen_random_uuid())', :'r450'::jsonb ->> 'message_id'), 'REVIEW_PESAN_UTUH');
set role authenticated; select set_config('request.jwt.claim.sub', :C, false);
select t.expect_err('M2g the internal decision function is not callable by app users',
  format('select public._resolve_review_task_core(%L, ''APPROVE'', null, null, null, true)', t.task_id(:'r450', 0)), 'permission denied');
select t.expect_err('M2h a decision for only one of the two readings is refused (REVIEW_PESAN_TIDAK_LENGKAP)',
  format('select t.resolve_msg(%L, ''{"0":{"decision":"APPROVE"}}'')', :'r450'), 'REVIEW_PESAN_TIDAK_LENGKAP');
select t.expect_err('M2i the same task twice is refused',
  format('select public.resolve_message_review(%L, %L)', :'r450'::jsonb ->> 'message_id',
    jsonb_build_array(jsonb_build_object('task_id', t.task_id(:'r450', 0), 'decision', 'APPROVE'),
                      jsonb_build_object('task_id', t.task_id(:'r450', 0), 'decision', 'APPROVE'))), 'REVIEW_PESAN_TIDAK_LENGKAP');
select t.expect_err('M2j a task of another message is refused',
  format('select public.resolve_message_review(%L, %L)', :'r450'::jsonb ->> 'message_id',
    t.dec(:'r450', :'AS_') || jsonb_build_array(jsonb_build_object('task_id', gen_random_uuid(), 'decision', 'REJECT'))), 'REVIEW_PESAN_TIDAK_LENGKAP');
select t.expect_err('M2k Ubah or Tolak without a note is refused (NOTE_REQUIRED)',
  format('select t.resolve_msg(%L, ''{"0":{"decision":"APPROVE"},"1":{"decision":"REJECT"}}'')', :'r450'), 'NOTE_REQUIRED');
select t.expect_err('M2l Ubah without the corrected reading is refused (ITEM_REQUIRED)',
  format('select t.resolve_msg(%L, ''{"0":{"decision":"APPROVE"},"1":{"decision":"EDIT"}}'', ''UJI'')', :'r450'), 'ITEM_REQUIRED');

-- ===== M3. All or nothing =====
select t.audit_ev() as ae450b \gset
select t.expect_err('M3 approving both unchanged: refused again (HCI_IDS_SEBELUM_AS), the error says nothing was recorded',
  format('select t.resolve_msg(%L, %L)', :'r450', :'AS_'), 'HCI_IDS_SEBELUM_AS');
select t.ok('M3b nothing recorded: A/S was tried first but is undone too; tasks still open; no berthing number; no event audit row',
  t.ev('UJI BG 450') = 'ARV 21:00 AI' and t.tasks(:'r450') = '0:OPEN:-,1:OPEN:-' and t.berthing('UJI BG 450') = '-' and t.audit_ev() = :ae450b,
  t.ev('UJI BG 450') || ' ' || t.tasks(:'r450'));
select t.resolve_msg(:'r450', jsonb_build_object('0', jsonb_build_object('decision', 'APPROVE'),
  '1', jsonb_build_object('decision', 'EDIT', 'item', jsonb_build_object('event_type', 'HCI_IDS', 'time', '22:00', 'date', '2026-12-19'))),
  'UJI HCI & IDS dikoreksi ke 22:00') as rv450 \gset
select t.ok('M3c approve A/S + Ubah HCI & IDS to 22:00: recorded together (A/S 21:55, HCI & IDS 22:00, COMM AUTO 22:05)',
  (:'rv450'::jsonb ->> 'status') = 'RESOLVED' and t.ev('UJI BG 450') like 'ARV 21:00 AI, AS 21:55 AI, HCI_IDS 22:00 %, COMM 22:05 AUTO', t.ev('UJI BG 450') || ' ' || :'rv450');
select t.ok('M3d one row each (no duplicate), berthing number given once, both tasks decided (APPROVE / EDIT) and linked to their events',
  t.n('UJI BG 450', 'AS') = 1 and t.n('UJI BG 450', 'HCI_IDS') = 1 and t.n('UJI BG 450', 'COMM') = 1 and t.berthing('UJI BG 450') <> '-'
  and t.tasks(:'r450') = '0:RESOLVED:APPROVE,1:RESOLVED:EDIT'
  and (select bool_and(resolved_event_id is not null and final_item is not null and resolution_note = 'UJI HCI & IDS dikoreksi ke 22:00')
       from t.review_tasks_all() where message_id = (:'r450'::jsonb ->> 'message_id')::uuid), t.tasks(:'r450'));
select t.ok('M3e the message is processed now', t.msg_status(:'r450') = 'PROCESSED', t.msg_status(:'r450'));
reset role;
select t.ok('M3f audit trail: one group decision row (who, decisions, note, results) and the decision on each task',
  (select count(*) from public.audit_logs where table_name = 'review_groups' and row_id = t.group_of(:'r450')::text and action = 'RESOLVE'
     and actor_id = '00000000-0000-0000-0000-0000000000c1' and new_data ->> 'note' = 'UJI HCI & IDS dikoreksi ke 22:00'
     and jsonb_array_length(new_data -> 'decisions') = 2) = 1
  and (select count(*) from public.audit_logs where table_name = 'review_tasks' and action = 'UPDATE'
     and row_id in (select id::text from public.review_tasks where review_group = t.group_of(:'r450'))
     and new_data ->> 'status' = 'RESOLVED') = 2);
select t.ok('M3g audit trail of the events: A/S inserted by the decision, no event row written by the refused tries',
  (select count(*) from public.audit_logs where table_name = 'activity_events' and action = 'INSERT' and row_id = t.event_id('UJI BG 450', 'AS')::text) = 1);
set role authenticated; select set_config('request.jwt.claim.sub', :C, false);
select t.expect_err('M3h deciding it again is refused (REVIEW_ALREADY_DECIDED)', format('select t.resolve_msg(%L, %L)', :'r450', :'AS_'), 'REVIEW_ALREADY_DECIDED');

-- ===== M4. Tolak everything =====
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);
select t.arrive_at('UJI BG 451', '21:00') as a451 \gset
select t.msg_for('UJI BG 451', E'21:51 Alongside\n21:52 HCI & IDS',
  jsonb_build_array(t.it('UJI BG 451', 'AS', '21:51', '21:51 Alongside'), t.it('UJI BG 451', 'HCI_IDS', '21:52', '21:52 HCI & IDS'))) as r451 \gset
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :C, false);
select t.resolve_msg(:'r451', '{"0":{"decision":"REJECT"},"1":{"decision":"REJECT"}}', 'UJI pesan salah ketik') as rv451 \gset
select t.ok('M4 Tolak both: nothing recorded, both REJECTED, message processed',
  t.ev('UJI BG 451') = 'ARV 21:00 AI' and t.tasks(:'r451') = '0:REJECTED:REJECT,1:REJECTED:REJECT' and t.msg_status(:'r451') = 'PROCESSED', t.tasks(:'r451'));

-- ===== M5. ARV, A/S and a conflicting HCI & IDS in one message =====
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);
select t.counts() as c452 \gset
select t.ingest(E'[UJI] JETTY 1 BBA\nBG UJI BG 452\n19-12-2026\n21:00 Arrival at Jetty\n21:51 Alongside\n21:52 HCI & IDS',
  jsonb_build_array(t.item('ARV', '21:00', '21:00 Arrival at Jetty', '{"bg":"UJI BG 452"}'),
                    t.it('UJI BG 452', 'AS', '21:51', '21:51 Alongside'), t.it('UJI BG 452', 'HCI_IDS', '21:52', '21:52 HCI & IDS'))) as r452 \gset
select t.ok('M5 ARV + A/S + conflicting HCI & IDS: not even the arrival is recorded (no activity, no row, no number)',
  t.act_id('UJI BG 452') is null and t.counts() = :'c452' and t.tasks(:'r452') = '0:OPEN:-,1:OPEN:-,2:OPEN:-', t.counts() || ' ' || t.tasks(:'r452'));
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :C, false);
select t.resolve_msg(:'r452', '{"0":{"decision":"APPROVE"},"1":{"decision":"APPROVE"},"2":{"decision":"REJECT"}}', 'UJI HCI & IDS tidak jelas') as rv452 \gset
select t.ok('M5b approve ARV and A/S, Tolak HCI & IDS: the activity is created and A/S recorded on it (HCI & IDS / COMM AUTO)',
  t.ev('UJI BG 452') = 'ARV 21:00 AI, AS 21:55 AI, HCI_IDS 22:00 AUTO, COMM 22:05 AUTO'
  and (select resolved_activity_id from t.review_tasks_all() where id = t.task_id(:'r452', 1)) = t.act_id('UJI BG 452'), t.ev('UJI BG 452') || ' ' || :'rv452');

-- ===== M6. One reading that cannot be recorded undoes the whole decision =====
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);
select t.arrive_at('UJI BG 453', '21:00') as a453 \gset
select t.msg_for('UJI BG 453', E'21:51 Alongside\n21:52 HCI & IDS\n22:30 Comm',
  jsonb_build_array(t.it('UJI BG 453', 'AS', '21:51', '21:51 Alongside'), t.it('UJI BG 453', 'HCI_IDS', '21:52', '21:52 HCI & IDS'),
                    t.it('UJI BG 453', 'COMM', '22:30', '22:30 Comm'))) as r453 \gset
select t.ok('M6 COMM 22:30 that would be fine is held too (PESAN_DITAHAN_UTUH); nothing recorded',
  t.codes(t.full(:'r453'), 2) = 'PESAN_DITAHAN_UTUH' and t.ev('UJI BG 453') = 'ARV 21:00 AI', t.full(:'r453')::text);
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :C, false);
select t.expect_err('M6b A/S approved, HCI & IDS rejected, COMM changed to an invalid time: refused (TIME_REQUIRED)',
  format('select t.resolve_msg(%L, %L, ''UJI coba'')', :'r453', '{"0":{"decision":"APPROVE"},"1":{"decision":"REJECT"},"2":{"decision":"EDIT","item":{"event_type":"COMM","time":"25:99","date":"2026-12-19"}}}'),
  'TIME_REQUIRED');
select t.ok('M6c ...and A/S (applied first) and the rejection were undone: nothing recorded, all three tasks open',
  t.ev('UJI BG 453') = 'ARV 21:00 AI' and t.tasks(:'r453') = '0:OPEN:-,1:OPEN:-,2:OPEN:-', t.ev('UJI BG 453') || ' ' || t.tasks(:'r453'));
select t.resolve_msg(:'r453', '{"0":{"decision":"APPROVE"},"1":{"decision":"REJECT"},"2":{"decision":"APPROVE"}}', 'UJI HCI & IDS ditolak') as rv453 \gset
select t.ok('M6d a valid decision: A/S 21:55, HCI & IDS AUTO 22:00, COMM 22:30 from the message',
  t.ev('UJI BG 453') = 'ARV 21:00 AI, AS 21:55 AI, HCI_IDS 22:00 AUTO, COMM 22:30 AI', t.ev('UJI BG 453'));

-- ===== M7. The order of recording inside the decision does not matter =====
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);
select t.arrive_at('UJI BG 454', '21:00') as a454 \gset
select t.msg_for('UJI BG 454', '21:51 Alongside', jsonb_build_array(t.it('UJI BG 454', 'AS', '21:51', '21:51 Alongside'))) as r454a \gset
select t.msg_for('UJI BG 454', E'21:52 HCI & IDS\n22:20 Comm',
  jsonb_build_array(t.it('UJI BG 454', 'HCI_IDS', '21:52', '21:52 HCI & IDS'), t.it('UJI BG 454', 'COMM', '22:20', '22:20 Comm'))) as r454 \gset
select t.ok('M7 HCI & IDS 21:52 (-> 21:50, before the stored A/S 21:55) with COMM 22:20: held whole, COMM AUTO 22:05 untouched',
  t.full(:'r454') ->> 'held_whole' = 'true' and t.ev('UJI BG 454') = 'ARV 21:00 AI, AS 21:55 AI, HCI_IDS 22:00 AUTO, COMM 22:05 AUTO', t.full(:'r454')::text);
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :C, false);
select t.resolve_msg(:'r454', '{"0":{"decision":"EDIT","item":{"event_type":"HCI_IDS","time":"22:10","date":"2026-12-19"}},"1":{"decision":"APPROVE"}}', 'UJI HCI & IDS 22:10') as rv454 \gset
select t.ok('M7b HCI & IDS 22:10 is only valid once COMM 22:20 is in: recorded together (tried again after COMM)',
  t.ev('UJI BG 454') = 'ARV 21:00 AI, AS 21:55 AI, HCI_IDS 22:10 AI, COMM 22:20 AI' and t.n('UJI BG 454', 'COMM') = 1, t.ev('UJI BG 454') || ' ' || :'rv454');

-- ===== M8. A reading already recorded is kept as a duplicate, never a second row =====
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);
select t.arrive_at('UJI BG 455', '21:00') as a455 \gset
select t.msg_for('UJI BG 455', '21:51 Alongside', jsonb_build_array(t.it('UJI BG 455', 'AS', '21:51', '21:51 Alongside'))) as r455a \gset
select t.msg_for('UJI BG 455', E'21:51 Alongside\n21:52 HCI & IDS',
  jsonb_build_array(t.it('UJI BG 455', 'AS', '21:51', '21:51 Alongside'), t.it('UJI BG 455', 'HCI_IDS', '21:52', '21:52 HCI & IDS'))) as r455 \gset
select t.ok('M8 the A/S already recorded is held with the message ("duplikat")',
  t.full(:'r455') ->> 'held_whole' = 'true' and (t.full(:'r455') -> 'items' -> 0 ->> 'held_status') = 'DUPLICATE'
  and (t.full(:'r455') -> 'items' -> 0 -> 'reasons' -> 0 ->> 'detail') like '%duplikat%', t.full(:'r455')::text);
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :C, false);
select t.audit_ev() as ae455 \gset
select t.resolve_msg(:'r455', '{"0":{"decision":"APPROVE"},"1":{"decision":"EDIT","item":{"event_type":"HCI_IDS","time":"22:00","date":"2026-12-19"}}}', 'UJI HCI & IDS 22:00') as rv455 \gset
select t.ok('M8b approving the A/S again: outcome DUPLICATE, still one A/S row (no insert); HCI & IDS 22:00',
  t.n('UJI BG 455', 'AS') = 1 and t.ev('UJI BG 455') like 'ARV 21:00 AI, AS 21:55 AI, HCI_IDS 22:00 %, COMM 22:05 AUTO'
  and exists (select 1 from jsonb_array_elements(:'rv455'::jsonb -> 'results') x where x ->> 'outcome' = 'DUPLICATE')
  and (select count(*) from public.activity_events where activity_id = t.act_id('UJI BG 455') and event_type = 'AS') = 1, :'rv455');

-- ===== M9. What does not change =====
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);
select t.msg_for('UJI BG 455', '21:52 HCI & IDS', jsonb_build_array(t.it('UJI BG 455', 'HCI_IDS', '21:52', '21:52 HCI & IDS'))) as r455b \gset
select t.ok('M9 a message with ONE reading that conflicts: as before, a single review task without a group',
  t.st(:'r455b', 0) = 'REVIEW' and t.group_of(:'r455b') is null and (t.full(:'r455b') ? 'held_whole') = false, t.full(:'r455b')::text);
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :C, false);
select t.expect_ok('M9b ...and it is decided alone with resolve_review_task as before',
  format('select public.resolve_review_task(%L, ''REJECT'', ''UJI ditolak'')', t.task_id(:'r455b', 0)));
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);
select t.arrive_at('UJI BG 456', '21:00') as a456 \gset
select t.msg_for('UJI BG 456', E'21:51 Alongside\n22:30 Stop loading hujan',
  jsonb_build_array(t.it('UJI BG 456', 'AS', '21:51', '21:51 Alongside'), t.it('UJI BG 456', 'STOP_LOADING', '22:30', '22:30 Stop loading hujan') || '{"reason":"hujan","confidence":"low"}')) as r456 \gset
select t.ok('M9c several readings, one only doubtful (no chronology conflict): per reading as before (A/S APPLIED, Stop to Review, no group)',
  t.st(:'r456', 0) = 'APPLIED' and t.st(:'r456', 1) = 'REVIEW' and t.group_of(:'r456') is null and t.ev('UJI BG 456') like 'ARV 21:00 AI, AS 21:55 AI%', t.full(:'r456')::text);
select t.arrive_at('UJI BG 458', '21:00') as a458 \gset
select t.msg_for('UJI BG 458', E'21:51 Alongside\n21:57 HCI & IDS\n22:02 Comm',
  jsonb_build_array(t.it('UJI BG 458', 'AS', '21:51', '21:51 Alongside'), t.it('UJI BG 458', 'HCI_IDS', '21:57', '21:57 HCI & IDS'),
                    t.it('UJI BG 458', 'COMM', '22:02', '22:02 Comm'))) as r458 \gset
select t.ok('M9e ...here HCI & IDS 21:57 rounds to 21:55 = A/S 21:55: a conflict, so the whole message is held',
  t.full(:'r458') ->> 'held_whole' = 'true' and t.ev('UJI BG 458') = 'ARV 21:00 AI', t.full(:'r458')::text);
select t.arrive_at('UJI BG 459', '21:00') as a459 \gset
select t.msg_for('UJI BG 459', E'21:51 Alongside\n22:01 HCI & IDS\n22:12 Comm',
  jsonb_build_array(t.it('UJI BG 459', 'AS', '21:51', '21:51 Alongside'), t.it('UJI BG 459', 'HCI_IDS', '22:01', '22:01 HCI & IDS'),
                    t.it('UJI BG 459', 'COMM', '22:12', '22:12 Comm'))) as r459 \gset
-- HCI & IDS 22:01 -> 22:00 = the AUTO time: with 0014 a confirmation (APPLIED, AI), without 0014 a duplicate (AUTO).
select t.ok('M9f A/S 21:51, HCI & IDS 22:01, COMM 22:12 (valid after rounding): all recorded at once, no group',
  t.st(:'r459', 0) = 'APPLIED' and t.st(:'r459', 2) = 'APPLIED' and t.group_of(:'r459') is null
  and ((t.st(:'r459', 1) = 'APPLIED' and t.ev('UJI BG 459') = 'ARV 21:00 AI, AS 21:55 AI, HCI_IDS 22:00 AI, COMM 22:10 AI')
    or (pg_get_functiondef('public._record_reported_event(uuid,text,timestamptz,text,integer,text,uuid)'::regprocedure) not like '%CONFIRMED_AUTO%'
        and t.st(:'r459', 1) = 'DUPLICATE' and t.ev('UJI BG 459') = 'ARV 21:00 AI, AS 21:55 AI, HCI_IDS 22:00 AUTO, COMM 22:10 AI')), t.ev('UJI BG 459') || ' ' || t.full(:'r459')::text);

-- ===== M10. Midnight and the date change (WITA) =====
select t.arrive_at('UJI BG 457', '23:00') as a457 \gset
select t.msg_for('UJI BG 457', E'23:56 Alongside\n23:57 HCI & IDS',
  jsonb_build_array(t.it('UJI BG 457', 'AS', '23:56', '23:56 Alongside'), t.it('UJI BG 457', 'HCI_IDS', '23:57', '23:57 HCI & IDS'))) as r457 \gset
select t.ok('M10 A/S 19-12 23:56 (-> 20-12 00:00) with HCI & IDS 23:57 (-> 23:55): held whole, nothing on either day',
  t.full(:'r457') ->> 'held_whole' = 'true' and t.ev('UJI BG 457') = 'ARV 23:00 AI'
  and (t.full(:'r457') -> 'items' -> 0 -> 'reasons' -> 0 ->> 'detail') like '%20-12-2026 00:00%', t.full(:'r457')::text);
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :C, false);
select t.resolve_msg(:'r457', '{"0":{"decision":"APPROVE"},"1":{"decision":"EDIT","item":{"event_type":"HCI_IDS","time":"00:05","date":"2026-12-20"}}}', 'UJI HCI & IDS 20-12 00:05') as rv457 \gset
select t.ok('M10b decided: A/S 20-12 00:00, HCI & IDS 20-12 00:05, COMM AUTO 20-12 00:10',
  t.wita('UJI BG 457', 'AS') = '20-12-2026 00:00' and t.wita('UJI BG 457', 'HCI_IDS') = '20-12-2026 00:05' and t.wita('UJI BG 457', 'COMM') = '20-12-2026 00:10',
  t.ev('UJI BG 457') || ' ' || :'rv457');

-- ===== M11. Global checks =====
reset role;
select t.ok('M11 no activity has two A/S, two HCI & IDS or two COMM',
  not exists (select 1 from public.activity_events where event_type in ('AS', 'HCI_IDS', 'COMM') group by activity_id, event_type having count(*) > 1));
select t.ok('M11b every task of a group was decided in one call (no group half open)',
  not exists (select 1 from public.review_tasks where review_group is not null group by review_group
              having count(*) filter (where status = 'OPEN') not in (0, count(*))));
select t.ok('M11c every stored HCI & IDS is after its A/S and before its COMM',
  not exists (select 1 from public.activity_events h
    left join public.activity_events s on s.activity_id = h.activity_id and s.event_type = 'AS'
    left join public.activity_events c on c.activity_id = h.activity_id and c.event_type = 'COMM'
    where h.event_type = 'HCI_IDS' and (s.id is null or h.occurred_at <= s.occurred_at or c.occurred_at <= h.occurred_at)));
select t.ok('M11d RLS on review_tasks unchanged: enabled, the same policies as before 0015',
  (select relrowsecurity from pg_class where oid = 'public.review_tasks'::regclass)
  and (select string_agg(policyname, ',' order by policyname) from pg_policies where tablename = 'review_tasks') = 'review insert,review read,review update',
  (select string_agg(policyname, ',' order by policyname) from pg_policies where tablename = 'review_tasks'));

reset role;
select name || '|' || ok || '|' || detail from t.results order by n;
select count(*) filter (where ok) || '|' || count(*) filter (where not ok) || '|' || count(*) from t.results;
