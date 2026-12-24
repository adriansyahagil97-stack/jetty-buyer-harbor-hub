-- Rollback of proposed migration 0016 (Users & Permissions). Removes the three admin functions and the UPDATE
-- guard, and gives back the direct INSERT / DELETE on user_roles to authenticated exactly as before 0016
-- (still limited by the RLS policies "roles admin insert" / "roles admin delete"). Re-runnable.
-- Data: no row is deleted. Roles given or taken away through the page stay as they are; the audit rows
-- 'ROLE_GRANT' / 'ROLE_REVOKE' stay.

begin;

drop function if exists public.admin_role_history(integer);
drop function if exists public.admin_set_user_role(uuid, text, boolean, text);
drop function if exists public.admin_list_users();
drop trigger if exists protect_last_admin_update on public.user_roles;
drop function if exists public.protect_last_admin_update();
grant insert, delete on public.user_roles to authenticated;

commit;
