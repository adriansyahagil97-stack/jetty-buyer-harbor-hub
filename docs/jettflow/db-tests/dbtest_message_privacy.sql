-- Tests for migration 0010 (review details in incoming messages only for admin and coordinator, R-1).
-- Run on a throw-away database with harness.sql and 0000-0010 applied. All names are test data ("UJI ...").
-- Checks run as the database roles PostgREST uses (anon / authenticated + JWT sub), so privileges and RLS apply.
\set ON_ERROR_STOP 0
\pset pager off
create schema if not exists t;
drop table if exists t.results;
create table t.results (n serial, name text, ok boolean, detail text);
grant usage on schema t to anon, authenticated; grant all on t.results to anon, authenticated;
grant usage on sequence t.results_n_seq to anon, authenticated;
create or replace function t.ok(p_name text, p_ok boolean, p_detail text default '') returns void language sql as $$
  insert into t.results(name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function t.expect_err(p_name text, p_sql text, p_expect text) returns void language plpgsql as $$
begin
  execute p_sql;
  insert into t.results(name, ok, detail) values (p_name, false, 'no error raised');
exception when others then
  insert into t.results(name, ok, detail) values (p_name, position(lower(p_expect) in lower(sqlerrm)) > 0, sqlerrm);
end $$;
create or replace function t.submit(p_text text) returns uuid language sql as $$
  select (public.submit_incoming_message(p_text, 'PASTE', 'OTHER', '2026-12-19 12:00+08', 'UJI GRUP', 'UJI PENGIRIM', true, null) ->> 'id')::uuid $$;
create or replace function t.item(p_type text, p_time text, p_evidence text, p_extra jsonb default '{}') returns jsonb
language sql as $$
  select jsonb_build_object('event_type', p_type, 'time', p_time, 'date', '2026-12-19', 'confidence', 'high', 'evidence', p_evidence) || p_extra $$;
-- True when a JSON value carries any review detail.
create or replace function t.has_review_details(p jsonb) returns boolean language sql immutable as $$
  select p::text like '%review_task_id%' or p::text like '%"reasons"%' or p::text like '%candidate%' $$;
-- Owner view, only to compare with what users get.
create or replace function t.stored(p_id uuid) returns jsonb language sql volatile security definer set search_path = public as $$
  select processing_result from public.incoming_messages where id = p_id $$;
grant execute on all functions in schema t to anon, authenticated;

reset role;
insert into public.buyers (code, name) values ('BBA','PT. BERAU BARA ABADI'), ('BC','PT. BERAU COAL') on conflict do nothing;
insert into public.jetties (code, number, name) values ('J1',1,'JETTY 1'), ('J2',2,'JETTY 2') on conflict do nothing;
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-0000000010a1','uji-admin@example.test'),
 ('00000000-0000-0000-0000-0000000010c1','uji-coord@example.test'),
 ('00000000-0000-0000-0000-0000000010e1','uji-creator@example.test'),
 ('00000000-0000-0000-0000-0000000010f1','uji-staff@example.test'),
 ('00000000-0000-0000-0000-000000001001','uji-norole@example.test');
insert into public.user_roles (user_id, role) values
 ('00000000-0000-0000-0000-0000000010a1','admin'), ('00000000-0000-0000-0000-0000000010c1','coordinator'),
 ('00000000-0000-0000-0000-0000000010e1','activity_creator'), ('00000000-0000-0000-0000-0000000010f1','staff');
\i docs/jettflow/proposed-migrations/0004b_seed_december_2026_berthing.sql

\set A '''00000000-0000-0000-0000-0000000010a1'''
\set C '''00000000-0000-0000-0000-0000000010c1'''
\set K '''00000000-0000-0000-0000-0000000010e1'''
\set S '''00000000-0000-0000-0000-0000000010f1'''
\set N '''00000000-0000-0000-0000-000000001001'''

-- ===== 0. catalog =====
select t.ok('catalog: authenticated cannot read processing_result',
  not has_column_privilege('authenticated', 'public.incoming_messages', 'processing_result', 'select'));
select t.ok('catalog: authenticated reads processing_outcome, raw_text, chat_label, sender_label',
  has_column_privilege('authenticated', 'public.incoming_messages', 'processing_outcome', 'select')
  and has_column_privilege('authenticated', 'public.incoming_messages', 'raw_text', 'select')
  and has_column_privilege('authenticated', 'public.incoming_messages', 'chat_label', 'select')
  and has_column_privilege('authenticated', 'public.incoming_messages', 'sender_label', 'select'));
select t.ok('catalog: anon reads nothing of incoming_messages',
  not has_table_privilege('anon', 'public.incoming_messages', 'select')
  and not has_column_privilege('anon', 'public.incoming_messages', 'processing_outcome', 'select'));
select t.ok('catalog: authenticated cannot write processing_outcome or processing_result',
  not has_column_privilege('authenticated', 'public.incoming_messages', 'processing_outcome', 'update')
  and not has_column_privilege('authenticated', 'public.incoming_messages', 'processing_result', 'update'));
select t.ok('catalog: core function is not callable by users',
  not has_function_privilege('authenticated', 'public._apply_message_extraction_core(uuid, text, jsonb)', 'execute')
  and not has_function_privilege('anon', 'public._apply_message_extraction_core(uuid, text, jsonb)', 'execute'));
select t.ok('catalog: filter function is not callable by users',
  not has_function_privilege('authenticated', 'public._intake_result_without_review(jsonb)', 'execute'));
select t.ok('catalog: RLS policies on incoming_messages unchanged (same 3 policies)',
  (select string_agg(policyname, ',' order by policyname) from pg_policies where tablename = 'incoming_messages')
    = 'messages insert,messages read,messages update status');
select t.ok('catalog: outcome trigger in place',
  exists (select 1 from pg_trigger where tgrelid = 'public.incoming_messages'::regclass and tgname = 'sync_processing_outcome'));

-- ===== 1. Activity Creator workflow: send messages (one recorded, one to review) =====
set role authenticated; select set_config('request.jwt.claim.sub', :K, false);
select t.submit(E'[UJI] JETTY 1\nBBA\nTB UJI TB 93\nBG UJI BG 93\n19-12-2026\n08:00 Arrival at Jetty') as m_ok \gset
select public.apply_message_extraction(:'m_ok', 'test',
  jsonb_build_array(t.item('ARV', '08:00', '08:00 Arrival at Jetty', '{"bg":"UJI BG 93","tb":"UJI TB 93","buyer":"BBA","jetty":"1"}'))) as r_ok \gset
select t.ok('creator: recorded message answer keeps the recorded facts (item identical to the stored one)',
  :'r_ok'::jsonb ->> 'applied' = '1' and :'r_ok'::jsonb -> 'items' -> 0 ->> 'status' = 'APPLIED'
  and :'r_ok'::jsonb -> 'items' -> 0 ? 'activity_id' and :'r_ok'::jsonb -> 'items' -> 0 ? 'occurred_at'
  and :'r_ok'::jsonb -> 'items' -> 0 = t.stored(:'m_ok') -> 'items' -> 0, :'r_ok');

select t.submit(E'[UJI] JETTY 1\n19-12-2026\n10:15 Stop Loading hujan') as m_rev \gset
select public.apply_message_extraction(:'m_rev', 'test',
  jsonb_build_array(t.item('STOP_LOADING', '10:15', '10:15 Stop Loading hujan', '{"jetty":"1","reason":"hujan"}'))) as r_rev \gset
select t.ok('creator: answer says "1 to review" (workflow intact)',
  :'r_rev'::jsonb ->> 'reviews' = '1' and :'r_rev'::jsonb ->> 'status' = 'NEEDS_REVIEW'
  and :'r_rev'::jsonb -> 'items' -> 0 ->> 'status' = 'REVIEW' and :'r_rev'::jsonb -> 'items' -> 0 ->> 'event_type' = 'STOP_LOADING', :'r_rev');
select t.ok('creator: answer has no review_task_id, no reasons, no candidate', not t.has_review_details(:'r_rev'::jsonb), :'r_rev');
select t.ok('creator: REVIEW item has no proposed time or candidate activity',
  not (:'r_rev'::jsonb -> 'items' -> 0 ? 'occurred_at') and not (:'r_rev'::jsonb -> 'items' -> 0 ? 'activity_id'), :'r_rev');
select public.apply_message_extraction(:'m_rev', 'test', '[]') as r_again \gset
select t.ok('creator: asking again (already processed) is filtered too',
  :'r_again'::jsonb ->> 'already_processed' = 'true' and not t.has_review_details(:'r_again'::jsonb), :'r_again');
reset role;
select t.ok('stored result is complete (traceability): review_task_id and reasons kept',
  t.stored(:'m_rev') -> 'items' -> 0 ? 'review_task_id' and jsonb_array_length(t.stored(:'m_rev') -> 'items' -> 0 -> 'reasons') > 0);
select t.ok('original message unchanged', (select raw_text = E'[UJI] JETTY 1\n19-12-2026\n10:15 Stop Loading hujan' from public.incoming_messages where id = :'m_rev'));

-- a message handled by the Administrator; the creator then asks for its result by id
set role authenticated; select set_config('request.jwt.claim.sub', :A, false);
select t.submit(E'[UJI] TB UJI TB 94\nBG UJI BG 94\n19-12-2026\n09:10 Arrival') as m_adm \gset
select public.apply_message_extraction(:'m_adm', 'test',
  jsonb_build_array(t.item('ARV', '09:10', '09:10 Arrival', '{"bg":"UJI BG 94","tb":"UJI TB 94"}'))) as r_adm \gset
select t.ok('admin: answer keeps review_task_id and reasons', :'r_adm'::jsonb -> 'items' -> 0 ? 'review_task_id'
  and jsonb_array_length(:'r_adm'::jsonb -> 'items' -> 0 -> 'reasons') > 0, :'r_adm');
select set_config('request.jwt.claim.sub', :K, false);
select public.apply_message_extraction(:'m_adm', 'test', '[]') as r_peek \gset
select t.ok('creator: someone else''s processed message by id gives no review details', not t.has_review_details(:'r_peek'::jsonb), :'r_peek');

-- ===== 2. Activity Creator: direct reads =====
select t.expect_err('creator: select processing_result denied', 'select processing_result from public.incoming_messages', 'permission denied');
select t.expect_err('creator: select * denied (no way around the column rule)', 'select * from public.incoming_messages', 'permission denied');
select t.expect_err('creator: whole-row read denied', 'select m from public.incoming_messages m', 'permission denied');
select t.expect_err('creator: to_jsonb(row) denied', 'select to_jsonb(m) from public.incoming_messages m', 'permission denied');
select t.ok('creator: processing_outcome readable and free of review details',
  (select count(*) from public.incoming_messages) = 3
  and not exists (select 1 from public.incoming_messages where t.has_review_details(processing_outcome)));
select t.ok('creator: original texts and sources still readable (traceability)',
  (select count(*) from public.incoming_messages where raw_text like '[UJI]%' and chat_label = 'UJI GRUP' and sender_label = 'UJI PENGIRIM') = 3);
select t.expect_err('creator: full result RPC denied', format('select public.get_message_processing_result(%L)', :'m_rev'), 'FORBIDDEN');
select t.expect_err('creator: core function denied', format('select public._apply_message_extraction_core(%L, %L, %L)', :'m_rev', 'x', '[]'), 'permission denied');
select t.expect_err('creator: cannot write processing_outcome', format('update public.incoming_messages set processing_outcome = %L where id = %L', '{}', :'m_rev'), 'permission denied');

-- ===== 3. Staff =====
select set_config('request.jwt.claim.sub', :S, false);
select t.expect_err('staff: select processing_result denied', 'select processing_result from public.incoming_messages', 'permission denied');
select t.expect_err('staff: filter on processing_result denied', 'select id from public.incoming_messages where processing_result::text like ''%review%''', 'permission denied');
select t.expect_err('staff: select * denied', 'select * from public.incoming_messages', 'permission denied');
select t.ok('staff: processing_outcome has no review details',
  (select count(*) from public.incoming_messages) = 3
  and not exists (select 1 from public.incoming_messages where t.has_review_details(processing_outcome)));
select t.expect_err('staff: full result RPC denied', format('select public.get_message_processing_result(%L)', :'m_rev'), 'FORBIDDEN');
select t.expect_err('staff: apply denied', format('select public.apply_message_extraction(%L, %L, %L)', :'m_rev', 'x', '[]'), 'FORBIDDEN');

-- ===== 4. no role / anonymous =====
select set_config('request.jwt.claim.sub', :N, false);
select t.ok('no role: 0 messages', (select count(*) from public.incoming_messages) = 0);
select t.expect_err('no role: full result RPC denied', format('select public.get_message_processing_result(%L)', :'m_rev'), 'FORBIDDEN');
reset role; set role anon; select set_config('request.jwt.claim.sub', '', false);
select t.expect_err('anon: processing_outcome denied', 'select processing_outcome from public.incoming_messages', 'permission denied');
select t.expect_err('anon: full result RPC denied', format('select public.get_message_processing_result(%L)', :'m_rev'), 'permission denied');
select t.expect_err('anon: apply denied', format('select public.apply_message_extraction(%L, %L, %L)', :'m_rev', 'x', '[]'), 'permission denied');

-- ===== 5. Coordinator and Admin keep full access =====
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :C, false);
select public.get_message_processing_result(:'m_rev') as c_full \gset
select t.ok('coordinator: full result with review_task_id and reasons', :'c_full'::jsonb -> 'items' -> 0 ? 'review_task_id'
  and jsonb_array_length(:'c_full'::jsonb -> 'items' -> 0 -> 'reasons') > 0, :'c_full');
select public.apply_message_extraction(:'m_rev', 'test', '[]') as c_again \gset
select t.ok('coordinator: apply answer (already processed) is complete', :'c_again'::jsonb -> 'items' -> 0 ? 'review_task_id', :'c_again');
select t.ok('coordinator: reads review tasks with reasons (Review Queue)',
  (select count(*) from public.review_tasks where message_id in (:'m_rev', :'m_adm') and jsonb_array_length(reasons) > 0) = 2);
select set_config('request.jwt.claim.sub', :A, false);
select t.ok('admin: full result RPC works', public.get_message_processing_result(:'m_adm') -> 'items' -> 0 ? 'review_task_id');
select t.expect_err('admin: unknown message id', format('select public.get_message_processing_result(%L)', '00000000-0000-0000-0000-00000000dead'), 'MESSAGE_NOT_FOUND');

-- ===== 6. outcome cannot drift from the stored result =====
reset role;
update public.incoming_messages set processing_outcome = '{"forged":true,"review_task_id":"x"}' where id = :'m_rev';
select t.ok('owner write to processing_outcome is recomputed by the trigger',
  (select processing_outcome = public._intake_result_without_review(processing_result) from public.incoming_messages where id = :'m_rev'));
select t.ok('every row: outcome = filtered stored result',
  not exists (select 1 from public.incoming_messages where processing_outcome is distinct from public._intake_result_without_review(processing_result)));

-- ===== 7. operator status update (pipeline markFailed) still works and keeps the outcome in step =====
set role authenticated; select set_config('request.jwt.claim.sub', :K, false);
select t.submit(E'[UJI] pesan gagal dibaca') as m_fail \gset
update public.incoming_messages set processing_status = 'FAILED', processing_error = '[UJI] gagal' where id = :'m_fail';
reset role;
select t.ok('creator markFailed works; outcome stays null with no result',
  (select processing_status = 'FAILED' and processing_outcome is null from public.incoming_messages where id = :'m_fail'));

reset role;
select n, name, ok, detail from t.results where not ok order by n;
select count(*) filter (where ok) || '|' || count(*) filter (where not ok) || '|' || count(*) from t.results;
