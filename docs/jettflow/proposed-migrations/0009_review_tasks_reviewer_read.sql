-- 0009: only Administrators and Coordinators may read the Review Queue (review_tasks).
--
-- Problem (Lovable Advanced Security Scan, "Anyone with a staff account can see review tasks"):
-- the SELECT policy "review read" from 0000 allows has_any_role(auth.uid()), so Staff and Activity
-- Creators can read every review task (reasons, proposed readings, decisions, notes) straight through
-- the API, even though the app only shows the Review Center to admin and coordinator. Hiding the menu
-- does not stop a direct query.
--
-- Fix: the one SELECT policy on review_tasks now uses is_reviewer(auth.uid()) (admin or coordinator,
-- defined in 0001), the same check that already guards review decisions (resolve_review_task).
-- Postgres combines permissive policies with OR, so the migration refuses to finish if any other policy
-- that can grant SELECT (FOR SELECT or FOR ALL, permissive) exists on the table.
--
-- Unchanged: writes. authenticated has no INSERT/UPDATE/DELETE grant on review_tasks since 0006; tasks
-- are created by apply_message_extraction / ingest_device_push and decided by resolve_review_task, all
-- SECURITY DEFINER with their own role checks. The inert "review insert"/"review update" policies are
-- left as they are. No other table, function or policy is touched.
--
-- Safe to run more than once. Rollback: 0009_review_tasks_reviewer_read_down.sql (reopens the finding).
-- Requires 0000-0001 (is_reviewer); written against 0000-0008.

begin;

-- RLS must be on; anon must have no table privilege at all.
alter table public.review_tasks enable row level security;
revoke all on public.review_tasks from anon;
revoke all on public.review_tasks from public;

-- Replace the read policy.
drop policy if exists "review read" on public.review_tasks;
create policy "review read" on public.review_tasks
  for select to authenticated
  using ((select public.is_reviewer((select auth.uid()))));

-- Guard against OR-combination: no other permissive policy may grant SELECT.
do $$
declare
  v_extra text;
begin
  select string_agg(policyname, ', ') into v_extra
  from pg_policies
  where schemaname = 'public' and tablename = 'review_tasks'
    and permissive = 'PERMISSIVE' and cmd in ('SELECT', 'ALL')
    and policyname <> 'review read';
  if v_extra is not null then
    raise exception 'REVIEW_TASKS_EXTRA_SELECT_POLICY: %', v_extra;
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'review_tasks' and policyname = 'review read'
      and cmd = 'SELECT' and roles = '{authenticated}' and qual like '%is_reviewer%'
  ) then
    raise exception 'REVIEW_TASKS_READ_POLICY_NOT_APPLIED';
  end if;

  if has_table_privilege('anon', 'public.review_tasks', 'select') then
    raise exception 'REVIEW_TASKS_ANON_SELECT_STILL_GRANTED';
  end if;
end $$;

commit;
