-- Rollback of proposed migration 0017. Puts back exactly what was there before:
--   * audit_logs: one policy "audit read" = is_reviewer (admin + coordinator read every row);
--   * profiles: SELECT on the whole table for authenticated (all columns, email included);
--   * profiles: "profiles read" = own row OR any role (has_any_role).
-- The column UPDATE (full_name) grant is not touched. No row is changed. Re-runnable.
-- Release order for a rollback: roll back the database first, then (if wanted) the app; the newer app works
-- with both.

begin;

drop policy if exists "audit read operational" on public.audit_logs;
drop policy if exists "audit read admin" on public.audit_logs;
drop policy if exists "audit read" on public.audit_logs;
create policy "audit read" on public.audit_logs for select to authenticated
  using ((select public.is_reviewer((select auth.uid()))));

-- Revoking the table privilege also removes the column SELECT grants of 0017.
revoke select on public.profiles from authenticated;
grant select on public.profiles to authenticated;

drop policy if exists "profiles read" on public.profiles;
create policy "profiles read" on public.profiles for select to authenticated
  using ((id = (select auth.uid())) or (select public.has_any_role((select auth.uid()))));

commit;
