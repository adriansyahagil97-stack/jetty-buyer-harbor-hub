-- Proposed migration 0017: least privilege for role history and e-mail addresses (owner decision 24-12-2026,
-- after the read-only review of 0016).
--
--   * audit_logs: the single policy "audit read" (admin + coordinator read every row) becomes two:
--       "audit read operational"  admin + coordinator, every table EXCEPT user_roles;
--       "audit read admin"        admin, every row.
--     A Coordinator keeps the whole operational audit trail (activities, events, remarks, review decisions,
--     master data, settings) and no longer sees any row about user_roles (ROLE_GRANT, ROLE_REVOKE, INSERT,
--     DELETE). The /users history uses admin_role_history (0016, Administrator only), not this policy.
--   * profiles, columns: SELECT only on (id, full_name, created_at). The column email cannot be read, filtered
--     or ordered through the API by anyone; an Administrator sees addresses through admin_list_users /
--     admin_role_history (0016). The app takes the signed-in person's own address from the login session.
--     The column UPDATE (full_name) grant is not touched.
--   * profiles, rows: "profiles read" becomes own row OR admin / coordinator (they show the names of who
--     decided a review). Staff and Activity Creator read only their own profile.
--
-- Sign-up is unchanged: handle_new_user runs as the table owner and still stores the address.
-- Order of release: the app that no longer asks for profiles.email must be live BEFORE this migration
-- (the older app asks for it and would be refused). No row is changed. Re-runnable.
-- Rollback: 0017_audit_profile_least_privilege_down.sql.

begin;

-- ---------- audit_logs
drop policy if exists "audit read" on public.audit_logs;
drop policy if exists "audit read operational" on public.audit_logs;
drop policy if exists "audit read admin" on public.audit_logs;
create policy "audit read operational" on public.audit_logs for select to authenticated
  using ((select public.is_reviewer((select auth.uid()))) and table_name <> 'user_roles');
create policy "audit read admin" on public.audit_logs for select to authenticated
  using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));

-- ---------- profiles: columns
revoke select on public.profiles from anon, authenticated;
grant select (id, full_name, created_at) on public.profiles to authenticated;

-- ---------- profiles: rows
drop policy if exists "profiles read" on public.profiles;
create policy "profiles read" on public.profiles for select to authenticated
  using ((id = (select auth.uid())) or (select public.is_reviewer((select auth.uid()))));

commit;
