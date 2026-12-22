-- Tests for migration 0009 (only admin and coordinator read review_tasks).
-- Run on a throw-away database with harness.sql and 0000-0009 applied. All names are test data ("UJI ...").
-- Every check runs as the database role PostgREST uses (anon / authenticated + JWT sub), so RLS applies.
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
create or replace function t.ingest(p_text text, p_items jsonb) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  v := public.submit_incoming_message(p_text, 'PASTE', 'OTHER', '2026-12-19 12:00+08', 'UJI GRUP', 'UJI PENGIRIM', true, null);
  return t.full(public.apply_message_extraction((v ->> 'id')::uuid, 'test', p_items));
end $$;
create or replace function t.item(p_type text, p_time text, p_evidence text, p_extra jsonb default '{}') returns jsonb
language sql as $$
  select jsonb_build_object('event_type', p_type, 'time', p_time, 'date', '2026-12-19', 'confidence', 'high', 'evidence', p_evidence) || p_extra $$;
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
insert into public.buyers (code, name) values ('BBA','PT. BERAU BARA ABADI'), ('BC','PT. BERAU COAL') on conflict do nothing;
insert into public.jetties (code, number, name) values ('J1',1,'JETTY 1'), ('J2',2,'JETTY 2') on conflict do nothing;
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-0000000009a1','uji-admin@example.test'),
 ('00000000-0000-0000-0000-0000000009c1','uji-coord@example.test'),
 ('00000000-0000-0000-0000-0000000009e1','uji-creator@example.test'),
 ('00000000-0000-0000-0000-0000000009f1','uji-staff@example.test'),
 ('00000000-0000-0000-0000-000000000901','uji-norole@example.test');
insert into public.user_roles (user_id, role) values
 ('00000000-0000-0000-0000-0000000009a1','admin'), ('00000000-0000-0000-0000-0000000009c1','coordinator'),
 ('00000000-0000-0000-0000-0000000009e1','activity_creator'), ('00000000-0000-0000-0000-0000000009f1','staff');
\i docs/jettflow/proposed-migrations/0004b_seed_december_2026_berthing.sql

\set A '''00000000-0000-0000-0000-0000000009a1'''
\set C '''00000000-0000-0000-0000-0000000009c1'''
\set K '''00000000-0000-0000-0000-0000000009e1'''
\set S '''00000000-0000-0000-0000-0000000009f1'''
\set N '''00000000-0000-0000-0000-000000000901'''

-- ===== 0. catalog: exactly one permissive SELECT/ALL policy, and it checks is_reviewer =====
select t.ok('catalog: one permissive SELECT/ALL policy on review_tasks',
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'review_tasks'
     and permissive = 'PERMISSIVE' and cmd in ('SELECT','ALL')) = 1);
select t.ok('catalog: that policy is "review read", role authenticated, is_reviewer',
  exists (select 1 from pg_policies where tablename = 'review_tasks' and policyname = 'review read'
            and cmd = 'SELECT' and roles = '{authenticated}' and qual like '%is_reviewer%' and qual not like '%has_any_role%'));
select t.ok('catalog: RLS enabled on review_tasks', (select relrowsecurity from pg_class where oid = 'public.review_tasks'::regclass));
select t.ok('catalog: anon has no privilege on review_tasks',
  not has_table_privilege('anon', 'public.review_tasks', 'select,insert,update,delete'));
select t.ok('catalog: authenticated has SELECT only (writes unchanged since 0006)',
  has_table_privilege('authenticated', 'public.review_tasks', 'select')
  and not has_table_privilege('authenticated', 'public.review_tasks', 'insert,update,delete'));

-- ===== 1. an Activity Creator sends messages; two go to review (normal workflow still works) =====
set role authenticated; select set_config('request.jwt.claim.sub', :K, false);
select t.ingest(E'[UJI] JETTY 1\n19-12-2026\n10:15 Stop Loading hujan',
  jsonb_build_array(t.item('STOP_LOADING', '10:15', '10:15 Stop Loading hujan', '{"jetty":"1","reason":"hujan"}'))) as m1 \gset
select t.ingest(E'[UJI] TB UJI TB 92\nBG UJI BG 92\n19-12-2026\n09:10 Arrival',
  jsonb_build_array(t.item('ARV', '09:10', '09:10 Arrival', '{"bg":"UJI BG 92","tb":"UJI TB 92"}'))) as m2 \gset
select t.ok('creator workflow: submitting still works and the result says "to review"',
  (:'m1'::jsonb ->> 'reviews')::int = 1 and (:'m2'::jsonb ->> 'reviews')::int = 1, :'m1');
select (:'m1'::jsonb -> 'items' -> 0 ->> 'review_task_id') as task1 \gset
reset role;
select t.ok('setup (owner view): 2 open review tasks exist', (select count(*) from public.review_tasks where status = 'OPEN') = 2);

-- ===== 2. Activity Creator: denied =====
set role authenticated; select set_config('request.jwt.claim.sub', :K, false);
select t.ok('Activity Creator: count(*) = 0', (select count(*) from public.review_tasks) = 0);
select t.ok('Activity Creator: task id not returned', not exists (select 1 from public.review_tasks where id = :'task1'));
select t.ok('Activity Creator: no contents (reasons/proposed_item)', (select count(reasons) + count(proposed_item) from public.review_tasks) = 0);
select t.ok('Activity Creator: join from incoming_messages hides tasks',
  (select count(r.id) from public.incoming_messages m left join public.review_tasks r on r.message_id = m.id) = 0);
select t.expect_err('Activity Creator: cannot decide', format('select public.resolve_review_task(%L, %L, null, null, null)', :'task1', 'REJECT'), 'FORBIDDEN');
select t.expect_err('Activity Creator: cannot write directly', format('update public.review_tasks set status = %L', 'RESOLVED'), 'permission denied');

-- ===== 3. Staff: denied =====
select set_config('request.jwt.claim.sub', :S, false);
select t.ok('Staff: count(*) = 0', (select count(*) from public.review_tasks) = 0);
select t.ok('Staff: task id not returned', not exists (select 1 from public.review_tasks where id = :'task1'));
select t.ok('Staff: filter on status returns nothing', (select count(*) from public.review_tasks where status = 'OPEN') = 0);
select t.ok('Staff: join from incoming_messages hides tasks',
  (select count(r.id) from public.incoming_messages m left join public.review_tasks r on r.message_id = m.id) = 0);
select t.expect_err('Staff: cannot decide', format('select public.resolve_review_task(%L, %L, null, null, null)', :'task1', 'REJECT'), 'FORBIDDEN');
select t.expect_err('Staff: cannot insert', 'insert into public.review_tasks (message_id, reasons) select id, ''[]'' from public.incoming_messages limit 1', 'permission denied');

-- ===== 4. Signed in without a role: denied =====
select set_config('request.jwt.claim.sub', :N, false);
select t.ok('No role: count(*) = 0', (select count(*) from public.review_tasks) = 0);

-- ===== 5. Anonymous: denied =====
reset role; set role anon; select set_config('request.jwt.claim.sub', '', false);
select t.expect_err('Anonymous: SELECT denied', 'select count(*) from public.review_tasks', 'permission denied');
select t.expect_err('Anonymous: id lookup denied', format('select 1 from public.review_tasks where id = %L', :'task1'), 'permission denied');

-- ===== 6. Coordinator: allowed, and can still decide =====
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :C, false);
select t.ok('Coordinator: sees both open tasks', (select count(*) from public.review_tasks where status = 'OPEN') = 2);
select t.ok('Coordinator: sees contents and the message (Review Queue query)',
  (select count(*) from public.review_tasks r join public.incoming_messages m on m.id = r.message_id
    where r.status = 'OPEN' and jsonb_array_length(r.reasons) > 0 and m.raw_text like '[UJI]%') = 2);
select public.resolve_review_task(:'task1', 'REJECT', '[UJI] ditolak oleh coordinator', null, null) as dec1 \gset
select t.ok('Coordinator: decision works', :'dec1'::jsonb ->> 'status' = 'REJECTED', :'dec1');
select t.ok('Coordinator: decided history readable',
  exists (select 1 from public.review_tasks where id = :'task1' and status = 'REJECTED' and decision = 'REJECT'));

-- ===== 7. Admin: allowed =====
select set_config('request.jwt.claim.sub', :A, false);
select t.ok('Admin: sees all tasks (open + decided)', (select count(*) from public.review_tasks) = 2);
select t.ok('Admin: open count for ReviewBell = 1', (select count(*) from public.review_tasks where status = 'OPEN') = 1);

-- ===== 8. after a decision, non-reviewers still see nothing =====
select set_config('request.jwt.claim.sub', :S, false);
select t.ok('Staff after decision: count(*) = 0', (select count(*) from public.review_tasks) = 0);
select set_config('request.jwt.claim.sub', :K, false);
select t.ok('Creator after decision: count(*) = 0', (select count(*) from public.review_tasks) = 0);

-- ===== 9. a role removed later loses access at once =====
reset role;
delete from public.user_roles where user_id = :C::uuid and role = 'coordinator';
insert into public.user_roles (user_id, role) values (:C::uuid, 'staff');
set role authenticated; select set_config('request.jwt.claim.sub', :C, false);
select t.ok('Former coordinator now staff: count(*) = 0', (select count(*) from public.review_tasks) = 0);

reset role;
select n, name, ok, detail from t.results where not ok order by n;
select count(*) filter (where ok) || '|' || count(*) filter (where not ok) || '|' || count(*) from t.results;
