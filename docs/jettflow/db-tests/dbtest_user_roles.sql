-- Tests for migration 0016 (Users & Permissions, owner decision 24-12-2026, option B): only an Administrator
-- lists accounts and gives or takes away Coordinator, Activity Creator and Staff; never Administrator; a
-- reason is required; the browser cannot write user_roles directly; the last Administrator keeps the role;
-- every change is in the audit trail with who, whom, the roles before and after, when and why.
-- Throw-away database with 0000-0010, 0012-0015 and 0016 applied (as Preview + 0016). Test data only.
-- Run from the repository root:
--   psql -d <db> -q -t -A -f docs/jettflow/db-tests/dbtest_user_roles.sql | grep -E '\|f(alse)?\||^[0-9]+\|[0-9]+\|[0-9]+$'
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
grant execute on all functions in schema t to anon, authenticated;

-- ---------- accounts (as the database owner, like sign-up does)
\set A '''a0000000-0000-4000-8000-000000000001'''
\set C '''a0000000-0000-4000-8000-000000000002'''
\set K '''a0000000-0000-4000-8000-000000000003'''
\set S '''a0000000-0000-4000-8000-000000000004'''
\set N '''a0000000-0000-4000-8000-000000000005'''
\set U '''a0000000-0000-4000-8000-000000000006'''
\set Z '''a0000000-0000-4000-8000-0000000000ff'''
reset role;
delete from public.user_roles where user_id in (:A, :C, :K, :S, :N, :U);
delete from auth.users where id in (:A, :C, :K, :S, :N, :U);
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  (:A, 'uji-admin@example.test', now(), '{"full_name":"[UJI] Admin"}'),
  (:C, 'uji-koordinator@example.test', now(), '{"full_name":"[UJI] Koordinator"}'),
  (:K, 'uji-creator@example.test', now(), '{"full_name":"[UJI] Creator"}'),
  (:S, 'uji-staff@example.test', now(), '{"full_name":"[UJI] Staff"}'),
  (:N, 'uji-baru@example.test', now(), '{"full_name":"[UJI] Baru"}'),
  (:U, 'uji-belum@example.test', null, '{"full_name":"[UJI] Belum Konfirmasi"}');
insert into public.user_roles (user_id, role) values (:A, 'admin'), (:C, 'coordinator'), (:K, 'activity_creator'), (:S, 'staff');
-- Only this test's Administrator, so "last Administrator" is exact.
delete from public.user_roles where role = 'admin' and user_id <> :A;
select t.ok('U0 setup: 6 accounts, profiles made by sign-up trigger',
  (select count(*) from public.profiles where id in (:A, :C, :K, :S, :N, :U)) = 6);

-- ---------- U1 privileges
select t.ok('U1a anon cannot execute admin_list_users', not has_function_privilege('anon', 'public.admin_list_users()', 'execute'));
select t.ok('U1b anon cannot execute admin_set_user_role', not has_function_privilege('anon', 'public.admin_set_user_role(uuid,text,boolean,text)', 'execute'));
select t.ok('U1c anon cannot execute admin_role_history', not has_function_privilege('anon', 'public.admin_role_history(integer)', 'execute'));
select t.ok('U1d authenticated cannot execute the guard function', not has_function_privilege('authenticated', 'public.protect_last_admin_update()', 'execute'));
select t.ok('U1e authenticated: user_roles SELECT only',
  has_table_privilege('authenticated', 'public.user_roles', 'select')
  and not has_table_privilege('authenticated', 'public.user_roles', 'insert')
  and not has_table_privilege('authenticated', 'public.user_roles', 'update')
  and not has_table_privilege('authenticated', 'public.user_roles', 'delete'));
select t.ok('U1f anon: no write on user_roles',
  not has_table_privilege('anon', 'public.user_roles', 'insert') and not has_table_privilege('anon', 'public.user_roles', 'delete'));
select t.ok('U1g the three functions are SECURITY DEFINER with a fixed search_path',
  (select count(*) from pg_proc where proname in ('admin_list_users', 'admin_set_user_role', 'admin_role_history')
     and prosecdef and proconfig::text like '%search_path=public%') = 3);
select t.ok('U1h RLS still on, user_roles policies unchanged (3)',
  (select relrowsecurity from pg_class where oid = 'public.user_roles'::regclass)
  and (select count(*) from pg_policies where tablename = 'user_roles') = 3);

-- ---------- U2 anon and non-administrators are refused
set role anon; select set_config('request.jwt.claim.sub', '', false);
select t.expect_err('U2a anon list', 'select * from public.admin_list_users()', 'permission denied');
select t.expect_err('U2b anon set', format('select public.admin_set_user_role(%L, ''staff'', true, ''alasan uji'')', :N), 'permission denied');
reset role; set role authenticated;
select set_config('request.jwt.claim.sub', :C, false);
select t.expect_err('U2c coordinator list', 'select * from public.admin_list_users()', 'FORBIDDEN');
select t.expect_err('U2d coordinator set', format('select public.admin_set_user_role(%L, ''staff'', true, ''alasan uji'')', :N), 'FORBIDDEN');
select t.expect_err('U2e coordinator history', 'select * from public.admin_role_history()', 'FORBIDDEN');
select set_config('request.jwt.claim.sub', :K, false);
select t.expect_err('U2f activity creator set (no Coordinator power)', format('select public.admin_set_user_role(%L, ''coordinator'', true, ''alasan uji'')', :K), 'FORBIDDEN');
select t.expect_err('U2g activity creator list', 'select * from public.admin_list_users()', 'FORBIDDEN');
select set_config('request.jwt.claim.sub', :S, false);
select t.expect_err('U2h staff set', format('select public.admin_set_user_role(%L, ''coordinator'', true, ''alasan uji'')', :S), 'FORBIDDEN');
select t.expect_err('U2i staff list', 'select * from public.admin_list_users()', 'FORBIDDEN');
select t.expect_err('U2j staff history', 'select * from public.admin_role_history()', 'FORBIDDEN');
select set_config('request.jwt.claim.sub', :N, false);
select t.expect_err('U2k account without role set', format('select public.admin_set_user_role(%L, ''coordinator'', true, ''alasan uji'')', :N), 'FORBIDDEN');
select set_config('request.jwt.claim.sub', :Z, false);
select t.expect_err('U2l unknown signed-in id', 'select * from public.admin_list_users()', 'FORBIDDEN');

-- ---------- U3 direct table writes are refused, even for the Administrator
select set_config('request.jwt.claim.sub', :A, false);
select t.expect_err('U3a admin direct INSERT', format('insert into public.user_roles (user_id, role) values (%L, ''coordinator'')', :N), 'permission denied');
select t.expect_err('U3b admin direct DELETE', format('delete from public.user_roles where user_id = %L', :S), 'permission denied');
select t.expect_err('U3c admin direct UPDATE', format('update public.user_roles set role = ''admin'' where user_id = %L', :S), 'permission denied');
select set_config('request.jwt.claim.sub', :S, false);
select t.expect_err('U3d staff direct INSERT of admin for self', format('insert into public.user_roles (user_id, role) values (%L, ''admin'')', :S), 'permission denied');
select t.expect_err('U3e staff writes audit_logs', 'insert into public.audit_logs (table_name, action) values (''user_roles'', ''ROLE_GRANT'')', 'permission denied');
select t.ok('U3f staff reads only own role rows (RLS unchanged)',
  (select count(*) from public.user_roles) = 1 and (select bool_and(user_id = :S) from public.user_roles));

-- ---------- U4 list (Administrator)
select set_config('request.jwt.claim.sub', :A, false);
select t.ok('U4a admin lists all 6 test accounts',
  (select count(*) from public.admin_list_users() where user_id in (:A, :C, :K, :S, :N, :U)) = 6);
select t.ok('U4b roles and names are right',
  (select roles from public.admin_list_users() where user_id = :C) = '{coordinator}'
  and (select roles from public.admin_list_users() where user_id = :N) = '{}'
  and (select full_name from public.admin_list_users() where user_id = :K) = '[UJI] Creator');
select t.ok('U4c unconfirmed email is shown as such',
  (select email_confirmed from public.admin_list_users() where user_id = :U) = false
  and (select email_confirmed from public.admin_list_users() where user_id = :N) = true);
select t.ok('U4d admin reads all role rows (RLS unchanged)', (select count(*) from public.user_roles where user_id in (:A, :C, :K, :S)) = 4);

-- ---------- U5 refused inputs
select t.expect_err('U5a give admin', format('select public.admin_set_user_role(%L, ''admin'', true, ''alasan uji'')', :N), 'ROLE_NOT_ALLOWED');
select t.expect_err('U5b take admin from self', format('select public.admin_set_user_role(%L, ''admin'', false, ''alasan uji'')', :A), 'ROLE_NOT_ALLOWED');
select t.expect_err('U5c unknown role', format('select public.admin_set_user_role(%L, ''superuser'', true, ''alasan uji'')', :N), 'ROLE_NOT_ALLOWED');
select t.expect_err('U5d null role', format('select public.admin_set_user_role(%L, null, true, ''alasan uji'')', :N), 'ROLE_NOT_ALLOWED');
select t.expect_err('U5e role with different case', format('select public.admin_set_user_role(%L, ''Admin'', true, ''alasan uji'')', :N), 'ROLE_NOT_ALLOWED');
select t.expect_err('U5f null action', format('select public.admin_set_user_role(%L, ''staff'', null, ''alasan uji'')', :N), 'ACTION_INVALID');
select t.expect_err('U5g no reason', format('select public.admin_set_user_role(%L, ''staff'', true, null)', :N), 'REASON_REQUIRED');
select t.expect_err('U5h blank reason', format('select public.admin_set_user_role(%L, ''staff'', true, ''   '')', :N), 'REASON_REQUIRED');
select t.expect_err('U5i reason too short', format('select public.admin_set_user_role(%L, ''staff'', true, '' ok '')', :N), 'REASON_REQUIRED');
select t.expect_err('U5j reason too long', format('select public.admin_set_user_role(%L, ''staff'', true, %L)', :N, repeat('x', 301)), 'REASON_TOO_LONG');
select t.expect_err('U5k unknown account', format('select public.admin_set_user_role(%L, ''staff'', true, ''alasan uji'')', :Z), 'USER_NOT_FOUND');
select t.expect_err('U5l unconfirmed account gets no role', format('select public.admin_set_user_role(%L, ''staff'', true, ''alasan uji'')', :U), 'USER_NOT_CONFIRMED');
reset role;
select t.ok('U5m nothing written by refused calls',
  not exists (select 1 from public.user_roles where user_id in (:N, :U))
  and not exists (select 1 from public.audit_logs where action in ('ROLE_GRANT', 'ROLE_REVOKE')));

-- ---------- U6 give and take away, with audit
set role authenticated; select set_config('request.jwt.claim.sub', :A, false);
select t.ok('U6a give Coordinator: changed, before {} after {coordinator}',
  (select r ->> 'changed' = 'true' and r -> 'roles_before' = '[]' and r -> 'roles' = '["coordinator"]'
   from (select public.admin_set_user_role(:N, 'coordinator', true, '  [UJI] uji Review  ') r) x));
reset role;
select t.ok('U6b one ROLE_GRANT row: actor, target, before, after, role, trimmed reason, time',
  (select count(*) = 1
     and bool_and(actor_id = :A and row_id = :N::text and table_name = 'user_roles'
                  and old_data -> 'roles' = '[]' and new_data -> 'roles' = '["coordinator"]'
                  and new_data ->> 'role' = 'coordinator' and new_data ->> 'reason' = '[UJI] uji Review'
                  and created_at > now() - interval '1 minute')
   from public.audit_logs where action = 'ROLE_GRANT'));
select t.ok('U6c the row trigger also logged the INSERT with the same actor',
  exists (select 1 from public.audit_logs where table_name = 'user_roles' and action = 'INSERT'
            and new_data ->> 'user_id' = :N and new_data ->> 'role' = 'coordinator' and actor_id = :A));
set role authenticated; select set_config('request.jwt.claim.sub', :N, false);
select t.ok('U6d the new Coordinator is a reviewer now', public.is_reviewer(:N));
select set_config('request.jwt.claim.sub', :A, false);
select t.ok('U6e same role again: no change',
  (select public.admin_set_user_role(:N, 'coordinator', true, 'alasan uji') ->> 'changed') = 'false');
select t.ok('U6f take away a role not held: no change',
  (select public.admin_set_user_role(:N, 'staff', false, 'alasan uji') ->> 'changed') = 'false');
reset role;
select t.ok('U6g no audit row for a call without change', (select count(*) from public.audit_logs where action in ('ROLE_GRANT', 'ROLE_REVOKE')) = 1);
set role authenticated; select set_config('request.jwt.claim.sub', :A, false);
select t.ok('U6h give Staff as a second role: after {coordinator,staff}',
  (select public.admin_set_user_role(:N, 'staff', true, 'peran tambahan') -> 'roles') = '["coordinator", "staff"]');
select t.ok('U6i take away Coordinator: before {coordinator,staff} after {staff}',
  (select r -> 'roles_before' = '["coordinator", "staff"]' and r -> 'roles' = '["staff"]'
   from (select public.admin_set_user_role(:N, 'coordinator', false, 'uji selesai') r) x));
select set_config('request.jwt.claim.sub', :N, false);
select t.ok('U6j after the take-away the account is no reviewer', not public.is_reviewer(:N));
reset role;
select t.ok('U6k ROLE_REVOKE row has before and after',
  (select count(*) = 1 and bool_and(old_data -> 'roles' = '["coordinator", "staff"]' and new_data -> 'roles' = '["staff"]'
                                     and new_data ->> 'reason' = 'uji selesai' and actor_id = :A)
   from public.audit_logs where action = 'ROLE_REVOKE'));
select t.ok('U6l the row trigger logged the DELETE with the actor',
  exists (select 1 from public.audit_logs where table_name = 'user_roles' and action = 'DELETE'
            and old_data ->> 'user_id' = :N and old_data ->> 'role' = 'coordinator' and actor_id = :A));
-- Take-away works for an unconfirmed account (only giving needs a confirmed email).
insert into public.user_roles (user_id, role) values (:U, 'staff');
set role authenticated; select set_config('request.jwt.claim.sub', :A, false);
select t.ok('U6m take a role from an unconfirmed account',
  (select public.admin_set_user_role(:U, 'staff', false, 'akun belum aktif') ->> 'changed') = 'true');
select t.ok('U6n an Administrator may hold another role too (not the admin role itself)',
  (select public.admin_set_user_role(:A, 'coordinator', true, 'uji peran ganda') -> 'roles') = '["admin", "coordinator"]'
  and (select public.admin_set_user_role(:A, 'coordinator', false, 'uji peran ganda') -> 'roles') = '["admin"]');

-- ---------- U7 history (Administrator)
select t.ok('U7a history: 6 changes, newest first, with names',
  (select count(*) from public.admin_role_history()) = 6
  and (select action || ':' || role || ':' || target_name || ':' || actor_name from public.admin_role_history() limit 1)
      = 'ROLE_REVOKE:coordinator:[UJI] Admin:[UJI] Admin');
select t.ok('U7b history row has before and after',
  exists (select 1 from public.admin_role_history() where target_id = :N and action = 'ROLE_REVOKE'
            and roles_before = '{coordinator,staff}' and roles_after = '{staff}' and reason = 'uji selesai'));
select t.ok('U7c history limit is bounded', (select count(*) from public.admin_role_history(1)) = 1
  and (select count(*) from public.admin_role_history(-5)) = 1);

-- ---------- U8 the last Administrator keeps the role (also against the database owner)
reset role;
select t.expect_err('U8a DELETE the last admin row', format('delete from public.user_roles where user_id = %L and role = ''admin''', :A), 'LAST_ADMIN');
select t.expect_err('U8b UPDATE the last admin to staff', format('update public.user_roles set role = ''staff'' where user_id = %L and role = ''admin''', :A), 'LAST_ADMIN');
select t.expect_err('U8c UPDATE the last admin row to another account', format('update public.user_roles set user_id = %L where user_id = %L and role = ''admin''', :N, :A), 'LAST_ADMIN');
select t.expect_err('U8d delete the account of the last admin', format('delete from auth.users where id = %L', :A), 'LAST_ADMIN');
create or replace function t.with_second_admin() returns boolean language plpgsql as $$
begin
  insert into public.user_roles (user_id, role) values ('a0000000-0000-4000-8000-000000000002', 'admin');
  update public.user_roles set role = 'staff' where user_id = 'a0000000-0000-4000-8000-000000000001' and role = 'admin';
  raise exception 'UNDO';
exception when others then
  return sqlerrm = 'UNDO';
end $$;
select t.ok('U8e with a second admin, the guard lets the change through', t.with_second_admin());
select t.ok('U8f the Administrator still has the role', public.has_role(:A, 'admin') and (select count(*) from public.user_roles where role = 'admin') = 1);

-- ---------- summary: passed | failed | total
select count(*) filter (where ok) || '|' || count(*) filter (where not ok) || '|' || count(*) from t.results;
select n || '|' || name || '|' || ok || '|' || detail from t.results where not ok order by n;
