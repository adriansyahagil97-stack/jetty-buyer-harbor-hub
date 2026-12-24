-- Tests for migration 0017 (owner decision 24-12-2026): role changes in the audit trail are for the
-- Administrator only, the Coordinator keeps the whole operational audit trail, and no e-mail address can be
-- read through the API. Scenarios A1-A6 and E1-E7 (database part) of the read-only review.
-- Throw-away database with 0000-0010, 0012-0016 and 0017 applied. Test data only.
-- Run from the repository root:
--   psql -d <db> -q -t -A -f docs/jettflow/db-tests/dbtest_least_privilege.sql | grep -E '\|f(alse)?\||^[0-9]+\|[0-9]+\|[0-9]+$'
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
-- How many rows the caller sees for a query (runs with the caller's rights).
create or replace function t.n(p_sql text) returns bigint language plpgsql as $$
declare v bigint; begin execute 'select count(*) from (' || p_sql || ') q' into v; return v; end $$;
grant execute on all functions in schema t to anon, authenticated;

\set A '''b0000000-0000-4000-8000-000000000001'''
\set C '''b0000000-0000-4000-8000-000000000002'''
\set K '''b0000000-0000-4000-8000-000000000003'''
\set S '''b0000000-0000-4000-8000-000000000004'''
\set N '''b0000000-0000-4000-8000-000000000005'''
\set Z '''b0000000-0000-4000-8000-000000000006'''
\set ACT '''b0000000-0000-4000-8000-0000000000a1'''
reset role;
-- ---------- accounts: sign-up path (E6)
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  (:A, 'lp-admin@example.test', now(), '{"full_name":"[UJI] LP Admin"}'),
  (:C, 'lp-koordinator@example.test', now(), '{"full_name":"[UJI] LP Koordinator"}'),
  (:K, 'lp-creator@example.test', now(), '{"full_name":"[UJI] LP Creator"}'),
  (:S, 'lp-staff@example.test', now(), '{"full_name":"[UJI] LP Staff"}'),
  (:N, 'lp-baru@example.test', now(), '{"full_name":"[UJI] LP Baru"}'),
  (:Z, 'lp-tanpa-peran@example.test', now(), '{"full_name":"[UJI] LP Tanpa Peran"}');
select t.ok('E6 sign-up still stores name and address in profiles',
  (select count(*) from public.profiles where id in (:A, :C, :K, :S, :N, :Z) and email like 'lp-%@example.test' and full_name like '[UJI] LP %') = 6);
insert into public.user_roles (user_id, role) values (:A, 'admin'), (:C, 'coordinator'), (:K, 'activity_creator'), (:S, 'staff');

-- ---------- audit rows: one role change through 0016 and operational rows of one activity
set role authenticated; select set_config('request.jwt.claim.sub', :A, false);
select t.ok('setup: admin gives Staff to N through admin_set_user_role',
  (select public.admin_set_user_role(:N, 'staff', true, 'uji least privilege') ->> 'changed') = 'true');
reset role;
insert into public.audit_logs (table_name, row_id, action, new_data, actor_id) values
  ('activities', :ACT, 'INSERT', jsonb_build_object('id', :ACT, 'bg_name', '[UJI] LP BG'), :A),
  ('activity_events', gen_random_uuid()::text, 'INSERT', jsonb_build_object('activity_id', :ACT, 'event_type', 'ARV'), :C),
  ('activity_remarks', gen_random_uuid()::text, 'UPDATE', jsonb_build_object('activity_id', :ACT), :K),
  ('review_groups', gen_random_uuid()::text, 'RESOLVE', jsonb_build_object('activity_id', :ACT), :C);
drop table if exists t.lp_expect;
create table t.lp_expect as
  select (select count(*) from public.audit_logs) total,
         (select count(*) from public.audit_logs where table_name = 'user_roles') roles,
         (select count(*) from public.audit_logs where row_id = :ACT or new_data ->> 'activity_id' = :ACT or old_data ->> 'activity_id' = :ACT) act;
grant select on t.lp_expect to authenticated;
select t.ok('setup: role audit rows exist (ROLE_GRANT + INSERT)',
  (select count(*) from public.audit_logs where table_name = 'user_roles' and row_id = :N and action = 'ROLE_GRANT') = 1
  and exists (select 1 from public.audit_logs where table_name = 'user_roles' and action = 'INSERT' and new_data ->> 'user_id' = :N));

-- ---------- A1 / A4: the Coordinator sees nothing about user_roles, whatever the filter
set role authenticated; select set_config('request.jwt.claim.sub', :C, false);
select t.ok('A1a coordinator: no user_roles row', t.n('select 1 from public.audit_logs where table_name = ''user_roles''') = 0);
select t.ok('A1b coordinator: no ROLE_GRANT / ROLE_REVOKE', t.n('select 1 from public.audit_logs where action like ''ROLE_%''') = 0);
select t.ok('A1c coordinator: no INSERT/DELETE about roles', t.n(format('select 1 from public.audit_logs where new_data ->> ''user_id'' = %L or old_data ->> ''user_id'' = %L', :N, :N)) = 0);
select t.ok('A4a filter by the account id', t.n(format('select 1 from public.audit_logs where row_id = %L', :N)) = 0);
select t.ok('A4b OR filter mixing user_roles with an operational table', t.n(format('select 1 from public.audit_logs where table_name = ''user_roles'' or row_id = %L', :ACT)) = 1);
select t.ok('A4c case and pattern tricks', t.n('select 1 from public.audit_logs where table_name ilike ''USER_ROLES'' or table_name like ''user\_%''') = 0);
select t.ok('A4d whole-row text search', t.n('select 1 from public.audit_logs a where to_jsonb(a)::text like ''%ROLE_GRANT%'' or to_jsonb(a)::text like ''%uji least privilege%''') = 0);
select t.ok('A4e aggregate over all rows equals total minus role rows',
  (select count(*) from public.audit_logs) = (select total - roles from t.lp_expect));
select t.ok('A4f subquery / exists', not exists (select 1 from public.audit_logs where table_name = 'user_roles'));
select t.expect_err('A4g history function', 'select * from public.admin_role_history()', 'FORBIDDEN');
select t.expect_err('A4h user list function (would show addresses)', 'select * from public.admin_list_users()', 'FORBIDDEN');

-- ---------- A2 / A3: the operational audit trail of the Coordinator is unchanged
select t.ok('A2 change log of one activity (same filter as the app): every row',
  t.n(format('select 1 from public.audit_logs where row_id = %L or new_data ->> ''activity_id'' = %L or old_data ->> ''activity_id'' = %L', :ACT, :ACT, :ACT))
  = (select act from t.lp_expect));
select t.ok('A3 activities, events, remarks and review decisions are readable',
  t.n('select distinct table_name from public.audit_logs where table_name in (''activities'', ''activity_events'', ''activity_remarks'', ''review_groups'')') = 4);

-- ---------- A5 Administrator sees everything
select set_config('request.jwt.claim.sub', :A, false);
select t.ok('A5a admin: every audit row', (select count(*) from public.audit_logs) = (select total from t.lp_expect));
select t.ok('A5b admin: user_roles rows', t.n('select 1 from public.audit_logs where table_name = ''user_roles''') = (select roles from t.lp_expect));
select t.ok('A5c admin: role history on /users', exists (select 1 from public.admin_role_history() where target_id = :N and reason = 'uji least privilege'));

-- ---------- A6 Staff, Activity Creator, no role, anon: no audit row
select set_config('request.jwt.claim.sub', :S, false);
select t.ok('A6a staff: 0 audit rows', (select count(*) from public.audit_logs) = 0);
select set_config('request.jwt.claim.sub', :K, false);
select t.ok('A6b activity creator: 0 audit rows', (select count(*) from public.audit_logs) = 0);
select set_config('request.jwt.claim.sub', :N, false);
select t.ok('A6c staff given by 0016: 0 audit rows', (select count(*) from public.audit_logs) = 0);
reset role; set role anon; select set_config('request.jwt.claim.sub', '', false);
select t.expect_err('A6d anon', 'select count(*) from public.audit_logs', 'permission denied');
reset role;

-- ---------- E1 no address through the API, for any role
create or replace function t.email_denied(p_who text, p_uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_uid, false);
  perform t.expect_err(p_who || ' select email', 'select email from public.profiles', 'permission denied');
  perform t.expect_err(p_who || ' select *', 'select * from public.profiles', 'permission denied');
  perform t.expect_err(p_who || ' filter on email', 'select id from public.profiles where email like ''%@%''', 'permission denied');
  perform t.expect_err(p_who || ' order by email', 'select id from public.profiles order by email', 'permission denied');
  perform t.expect_err(p_who || ' whole row', 'select to_jsonb(p) from public.profiles p', 'permission denied');
  perform t.expect_err(p_who || ' own address', format('select email from public.profiles where id = %L', p_uid), 'permission denied');
end $$;
grant execute on function t.email_denied(text, text) to authenticated;
set role authenticated;
select t.email_denied('E1 staff', :S);
select t.email_denied('E1 creator', :K);
select t.email_denied('E1 coordinator', :C);
select t.email_denied('E1 admin', :A);
select t.email_denied('E1 staff given by 0016', :N);
select t.email_denied('E1 no role', :Z);
reset role; set role anon;
select t.expect_err('E1 anon profiles', 'select id from public.profiles', 'permission denied');
reset role;

-- ---------- E2 rows and names
set role authenticated;
select set_config('request.jwt.claim.sub', :S, false);
select t.ok('E2a staff reads only own profile (id, name)', t.n('select id, full_name from public.profiles') = 1
  and (select full_name from public.profiles) = '[UJI] LP Staff');
select set_config('request.jwt.claim.sub', :K, false);
select t.ok('E2b activity creator reads only own profile', t.n('select id from public.profiles') = 1
  and (select bool_and(id = :K) from public.profiles));
select set_config('request.jwt.claim.sub', :N, false);
select t.ok('E2c account given Staff through 0016: only own profile', t.n('select id from public.profiles') = 1);
select set_config('request.jwt.claim.sub', :Z, false);
select t.ok('E2g account without role: only own profile', t.n('select id from public.profiles') = 1
  and (select bool_and(id = :Z) from public.profiles));
select set_config('request.jwt.claim.sub', :C, false);
select t.ok('E2d coordinator reads every name (for review history), without address',
  t.n(format('select full_name from public.profiles where id in (%L, %L, %L, %L, %L, %L)', :A, :C, :K, :S, :N, :Z)) = 6);
select set_config('request.jwt.claim.sub', :A, false);
select t.ok('E2e admin reads every name', t.n(format('select id from public.profiles where id in (%L, %L, %L, %L, %L)', :A, :C, :K, :S, :N)) = 5);
select t.ok('E2f admin sees addresses only through admin_list_users',
  (select email from public.admin_list_users() where user_id = :S) = 'lp-staff@example.test');
reset role;

-- ---------- E7 (database part): what the older and the newer app ask for
set role authenticated; select set_config('request.jwt.claim.sub', :S, false);
select t.expect_err('E7a older app query (email, full_name of own profile) is refused',
  format('select email, full_name from public.profiles where id = %L', :S), 'permission denied');
select t.ok('E7b newer app query (full_name of own profile) works',
  (select full_name from public.profiles where id = :S) = '[UJI] LP Staff');
select set_config('request.jwt.claim.sub', :C, false);
select t.ok('E7c newer review history query (id, full_name of deciders) works',
  t.n(format('select id, full_name from public.profiles where id in (%L, %L)', :A, :C)) = 2);
reset role;

-- ---------- other rights unchanged
select t.ok('X1 profiles: UPDATE (full_name) column grant unchanged',
  has_column_privilege('authenticated', 'public.profiles', 'full_name', 'update')
  and not has_column_privilege('authenticated', 'public.profiles', 'email', 'update'));
select t.ok('X2 profiles: SELECT only id, full_name, created_at',
  has_column_privilege('authenticated', 'public.profiles', 'id', 'select')
  and has_column_privilege('authenticated', 'public.profiles', 'full_name', 'select')
  and has_column_privilege('authenticated', 'public.profiles', 'created_at', 'select')
  and not has_column_privilege('authenticated', 'public.profiles', 'email', 'select')
  and not has_table_privilege('anon', 'public.profiles', 'select'));
select t.ok('X3 RLS still on for audit_logs and profiles',
  (select bool_and(relrowsecurity) from pg_class where oid in ('public.audit_logs'::regclass, 'public.profiles'::regclass)));
select t.ok('X4 audit_logs: no write grant for app users',
  not has_table_privilege('authenticated', 'public.audit_logs', 'insert')
  and not has_table_privilege('authenticated', 'public.audit_logs', 'update')
  and not has_table_privilege('authenticated', 'public.audit_logs', 'delete'));

-- ---------- summary: passed | failed | total
select count(*) filter (where ok) || '|' || count(*) filter (where not ok) || '|' || count(*) from t.results;
select n || '|' || name || '|' || ok || '|' || detail from t.results where not ok order by n;
