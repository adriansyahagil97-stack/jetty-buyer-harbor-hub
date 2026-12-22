-- Tests for migration 0006 (Review Queue decisions). Run on a throw-away database with 0000–0006 applied.
-- All barge and tug names here are test data ("UJI ...").
\set ON_ERROR_STOP 0
\pset pager off
create schema if not exists t;
drop table if exists t.results;
create table t.results (n serial, name text, ok boolean, detail text);
grant usage on schema t to authenticated; grant all on t.results to authenticated; grant usage on sequence t.results_n_seq to authenticated;
create or replace function t.ok(p_name text, p_ok boolean, p_detail text default '') returns void language sql as $$ insert into t.results(name, ok, detail) values (p_name, coalesce(p_ok,false), p_detail) $$;
create or replace function t.expect_err(p_name text, p_sql text, p_expect text) returns void language plpgsql as $$
begin
  execute p_sql;
  insert into t.results(name, ok, detail) values (p_name, false, 'no error raised');
exception when others then
  insert into t.results(name, ok, detail) values (p_name, position(lower(p_expect) in lower(sqlerrm)) > 0, sqlerrm);
end $$;
create or replace function t.ingest(p_text text, p_items jsonb, p_sent_at timestamptz default '2026-12-19 12:00+08', p_channel text default 'PASTE') returns jsonb
language plpgsql as $$
declare v jsonb;
begin
  v := public.submit_incoming_message(p_text, p_channel, 'OTHER', p_sent_at, 'UJI GRUP', 'UJI PENGIRIM', true, null);
  return t.full(public.apply_message_extraction((v ->> 'id')::uuid, 'test', p_items));
end $$;
create or replace function t.item(p_type text, p_time text, p_evidence text, p_extra jsonb default '{}') returns jsonb
language sql as $$
  select jsonb_build_object('event_type', p_type, 'time', p_time, 'date', '2026-12-19', 'confidence', 'high', 'evidence', p_evidence) || p_extra
$$;
create or replace function t.task_of(p jsonb, i integer) returns uuid language sql as $$ select (p -> 'items' -> i ->> 'review_task_id')::uuid $$;
create or replace function t.resolve(p_task uuid, p_decision text, p_note text default null, p_activity uuid default null, p_item jsonb default null) returns jsonb
language sql as $$ select public.resolve_review_task(p_task, p_decision, p_note, p_activity, p_item) $$;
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
grant execute on all functions in schema t to authenticated;

reset role;
insert into public.buyers (code, name) values ('BBA','PT. BERAU BARA ABADI'), ('BC','PT. BERAU COAL');
insert into public.jetties (code, number, name) values ('J1',1,'JETTY 1'), ('J2',2,'JETTY 2');
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-0000000000a1','admin@x'), ('00000000-0000-0000-0000-0000000000b1','creator1@x'),
 ('00000000-0000-0000-0000-0000000000c1','coord@x'), ('00000000-0000-0000-0000-0000000000d1','staff@x');
insert into public.user_roles (user_id, role) values
 ('00000000-0000-0000-0000-0000000000a1','admin'), ('00000000-0000-0000-0000-0000000000b1','activity_creator'),
 ('00000000-0000-0000-0000-0000000000c1','coordinator'), ('00000000-0000-0000-0000-0000000000d1','staff');
\i docs/jettflow/proposed-migrations/0004b_seed_december_2026_berthing.sql

\set A '''00000000-0000-0000-0000-0000000000a1'''
\set K1 '''00000000-0000-0000-0000-0000000000b1'''
\set C '''00000000-0000-0000-0000-0000000000c1'''
\set S '''00000000-0000-0000-0000-0000000000d1'''

-- ===== messages from an operator: one recorded, four doubtful =====
set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);
select t.ingest(E'[UJI] JETTY 1\nBBA\nTB UJI TB 01\nBG UJI BG 01\n19-12-2026\n08:00 Arrival at Jetty',
  jsonb_build_array(t.item('ARV', '08:00', '08:00 Arrival at Jetty', '{"bg":"UJI BG 01","tb":"UJI TB 01","buyer":"BBA","jetty":"1"}'))) as r1 \gset
select id as act from public.activities where bg_norm = 'UJI BG 01' \gset
select t.ingest(E'[UJI] BG UJI BG 01\n19-12-2026\n08:30 Alongside',
  jsonb_build_array(t.item('AS', '08:30', '08:30 Alongside', '{"bg":"UJI BG 01"}'))) as r2 \gset
select t.ingest(E'[UJI] JETTY 1\n19-12-2026\n10:15 Stop Loading hujan',
  jsonb_build_array(t.item('STOP_LOADING', '10:15', '10:15 Stop Loading hujan', '{"jetty":"1","reason":"hujan"}'))) as nobarge \gset
select t.ingest(E'[UJI] BG UJI BG 01\n19-12-2026\n09:00 Alongside',
  jsonb_build_array(t.item('AS', '09:00', '09:00 Alongside', '{"bg":"UJI BG 01"}'))) as conflict \gset
select t.ingest(E'[UJI] BG UJI BG 01\n11:00 Continue Loading Gunung ke 2',
  jsonb_build_array(t.item('CONTINUE_LOADING', '11:00', '11:00 Continue Loading Gunung ke 2', '{"bg":"UJI BG 01","gunung":2,"date":null}')),
  null, 'SHARE') as undated \gset
select t.ingest(E'[UJI] TB UJI TB 02\nBG UJI BG 02\n19-12-2026\n09:10 Arrival',
  jsonb_build_array(t.item('ARV', '09:10', '09:10 Arrival', '{"bg":"UJI BG 02","tb":"UJI TB 02"}'))) as nocompany \gset
select t.task_of(:'nobarge'::jsonb, 0) as t_nobarge, t.task_of(:'conflict'::jsonb, 0) as t_conflict,
       t.task_of(:'undated'::jsonb, 0) as t_undated, t.task_of(:'nocompany'::jsonb, 0) as t_nocompany \gset
select t.ok('setup: four items wait in the queue',
  (select count(*) from t.review_tasks_all() where status = 'OPEN') = 4
  and :'t_nobarge' <> '' and :'t_conflict' <> '' and :'t_undated' <> '' and :'t_nocompany' <> '');

-- ===== who may decide =====
select t.expect_err('Activity Creator cannot decide', format('select t.resolve(%L, %L)', :'t_nobarge', 'APPROVE'), 'FORBIDDEN');
select set_config('request.jwt.claim.sub', :S, false);
select t.expect_err('Staff cannot decide', format('select t.resolve(%L, %L)', :'t_nobarge', 'APPROVE'), 'FORBIDDEN');
select set_config('request.jwt.claim.sub', :A, false);
select t.expect_err('the queue cannot be edited directly', format('update public.review_tasks set status = %L where id = %L', 'RESOLVED', :'t_nobarge'), 'permission denied');
select t.expect_err('unknown decision refused', format('select t.resolve(%L, %L)', :'t_nobarge', 'MAYBE'), 'DECISION_INVALID');

-- ===== Setujui =====
select t.resolve(:'t_nobarge', 'APPROVE', null, :'act') as d1 \gset
select t.ok('approve: Stop Loading recorded on the chosen activity, from the message',
  (:'d1'::jsonb ->> 'status') = 'RESOLVED'
  and (select count(*) from public.activity_events e join public.incoming_messages m on m.id = e.message_id
       where e.activity_id = :'act' and e.event_type = 'STOP_LOADING' and e.reason = 'hujan' and e.source = 'AI'
       and e.occurred_at = '2026-12-19 10:15+08' and m.raw_text like '%10:15 Stop Loading hujan%') = 1, :'d1');
select t.ok('approve: decision kept with who and when',
  (select decision = 'APPROVE' and resolved_by = :A::uuid and resolved_at is not null and resolved_activity_id = :'act'::uuid
     and resolved_event_id is not null and final_item ->> 'time' = '10:15' from public.review_tasks where id = :'t_nobarge'));
select t.ok('message is processed once nothing is open',
  (select processing_status = 'PROCESSED' from public.incoming_messages where id = (:'nobarge'::jsonb ->> 'message_id')::uuid));
select t.expect_err('a decided item cannot be decided again', format('select t.resolve(%L, %L, %L)', :'t_nobarge', 'REJECT', 'salah'), 'REVIEW_ALREADY_DECIDED');

-- ===== the rules still decide =====
select t.expect_err('approve a second A/S: refused by the rules, nothing overwritten', format('select t.resolve(%L, %L)', :'t_conflict', 'APPROVE'), 'EVENT_EXISTS');
select t.ok('after the refusal: item still open, A/S still 08:30',
  (select status = 'OPEN' from public.review_tasks where id = :'t_conflict')
  and (select occurred_at = '2026-12-19 08:30+08' from public.activity_events where activity_id = :'act' and event_type = 'AS'));

-- ===== Tolak =====
select t.expect_err('reject needs a reason', format('select t.resolve(%L, %L, %L)', :'t_conflict', 'REJECT', ' '), 'NOTE_REQUIRED');
select t.resolve(:'t_conflict', 'REJECT', 'A/S 08:30 sudah benar, pesan ini salah ketik') as d2 \gset
select t.ok('reject: closed with the reason, no data changed',
  (select status = 'REJECTED' and decision = 'REJECT' and resolution_note like 'A/S 08:30%' from public.review_tasks where id = :'t_conflict')
  and (select count(*) from public.activity_events where activity_id = :'act' and event_type = 'AS') = 1);

-- ===== Ubah =====
select t.expect_err('undated message without send time: approve asks for the date', format('select t.resolve(%L, %L)', :'t_undated', 'APPROVE'), 'DATE_REQUIRED');
select t.expect_err('edit needs a reason', format('select t.resolve(%L, %L, null, null, %L)', :'t_undated', 'EDIT',
  '{"event_type":"CONTINUE_LOADING","time":"11:00","date":"2026-12-19","gunung":2}'), 'NOTE_REQUIRED');
select t.expect_err('edit: a time in the future is refused', format('select t.resolve(%L, %L, %L, null, %L)', :'t_undated', 'EDIT', 'tanggal dari grup',
  '{"event_type":"CONTINUE_LOADING","time":"11:00","date":"2099-12-19","gunung":2}'), 'TIME_IN_FUTURE');
select t.expect_err('edit: Continue without Gunung refused by the rules', format('select t.resolve(%L, %L, %L, %L, %L)', :'t_undated', 'EDIT', 'tanggal dari grup', :'act',
  '{"event_type":"CONTINUE_LOADING","time":"11:00","date":"2026-12-19"}'), 'GUNUNG');
select t.resolve(:'t_undated', 'EDIT', 'Tanggal 19-12 sesuai grup', :'act',
  '{"event_type":"CONTINUE_LOADING","time":"11:00","date":"2026-12-19","gunung":2}') as d3 \gset
select t.ok('edit: Continue recorded with the corrected date, evidence still the message words',
  (:'d3'::jsonb ->> 'status') = 'RESOLVED'
  and (select count(*) from public.activity_events where activity_id = :'act' and event_type = 'CONTINUE_LOADING'
       and gunung = 2 and occurred_at = '2026-12-19 11:00+08' and source_text = '11:00 Continue Loading Gunung ke 2') = 1, :'d3');
select t.ok('edit: original reading and final values both kept',
  (select decision = 'EDIT' and proposed_item ->> 'date' is null and final_item ->> 'date' = '2026-12-19' from public.review_tasks where id = :'t_undated'));

select t.expect_err('edit ARV without a company', format('select t.resolve(%L, %L, %L, null, %L)', :'t_nocompany', 'EDIT', 'perusahaan dari surat',
  '{"event_type":"ARV","time":"09:10","date":"2026-12-19","bg":"UJI BG 02","tb":"UJI TB 02","jetty":"2"}'), 'BUYER_REQUIRED');
select id as bc from public.buyers where code = 'BC' \gset
select t.resolve(:'t_nocompany', 'EDIT', 'Perusahaan BC sesuai nominasi', null,
  jsonb_build_object('event_type','ARV','time','09:10','date','2026-12-19','bg','UJI BG 02','tb','UJI TB 02','jetty','2','buyer_id', :'bc')) as d4 \gset
select t.ok('edit ARV: activity created through the normal rules',
  (select count(*) from public.activities a join public.jetties j on j.id = a.current_jetty_id
   where a.bg_norm = 'UJI BG 02' and a.buyer_id = :'bc'::uuid and j.number = 2 and a.arrival_at = '2026-12-19 09:10+08') = 1, :'d4');

-- ===== Coordinator may decide too =====
select set_config('request.jwt.claim.sub', :K1, false);
select t.ingest(E'[UJI] JETTY 1\n19-12-2026\n12:00 Completed Loading',
  jsonb_build_array(t.item('COMP', '12:00', '12:00 Completed Loading', '{"jetty":"1"}'))) as comp \gset
select set_config('request.jwt.claim.sub', :C, false);
select t.resolve(t.task_of(:'comp'::jsonb, 0), 'APPROVE', null, :'act') as d5 \gset
select t.ok('Coordinator approves: COMP recorded', (:'d5'::jsonb ->> 'status') = 'RESOLVED'
  and (select count(*) from public.activity_events where activity_id = :'act' and event_type = 'COMP') = 1, :'d5');

-- ===== audit trail =====
reset role;
select t.ok('every decision is in the audit log with the decider, before and after',
  (select count(*) from public.audit_logs where table_name = 'review_tasks' and action = 'UPDATE'
     and old_data ->> 'status' = 'OPEN' and new_data ->> 'status' in ('RESOLVED','REJECTED')
     and actor_id in (:A::uuid, :C::uuid)) = 5);

select n, name, ok, detail from t.results where not ok order by n;
select count(*) filter (where ok) || '|' || count(*) filter (where not ok) || '|' || count(*) from t.results;
