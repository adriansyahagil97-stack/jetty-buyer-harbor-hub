-- Rollback of 0009. WARNING: this reopens the finding "Anyone with a staff account can see review tasks"
-- (every user with any role can read the Review Queue again). Use only if 0009 breaks the Review Queue
-- for admin or coordinator, and re-apply 0009 once the cause is fixed.
-- Restores exactly the 0000 policy. anon stays without table privileges (it never had any after 0003).
begin;
drop policy if exists "review read" on public.review_tasks;
create policy "review read" on public.review_tasks
  for select to authenticated
  using ((select public.has_any_role((select auth.uid()))));
commit;
