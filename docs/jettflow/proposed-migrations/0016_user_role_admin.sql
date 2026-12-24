-- Proposed migration 0016: Users & Permissions (owner decision 24-12-2026, option B).
-- An Administrator gives or takes away the roles Coordinator, Activity Creator and Staff from the app, and
-- every change is in the audit trail with who, whom, the roles before and after, when and why.
--
--   * admin_list_users(): every account with its roles and whether its email is confirmed. Administrator only.
--   * admin_set_user_role(user, role, grant, reason): one role on or off for one account. Administrator only;
--     the role must be coordinator, activity_creator or staff (never admin); a reason is required; a role is
--     only given to an account whose email is confirmed. Writes one audit row 'ROLE_GRANT' / 'ROLE_REVOKE'
--     with the roles before and after (the row trigger audit_user_roles still writes its INSERT / DELETE row).
--   * admin_role_history(limit): the role changes with names, newest first. Administrator only.
--   * The browser can no longer insert or delete user_roles rows directly (it could, for an Administrator,
--     since migration 0000): every change goes through admin_set_user_role, so the rules above cannot be
--     skipped by calling the table API. Reading is unchanged (own roles; an Administrator reads all).
--   * The last Administrator cannot lose the role: protect_last_admin (0000) already refuses the DELETE; the
--     new trigger protect_last_admin_update refuses an UPDATE that would move or change it.
--
-- No row is changed by this migration. RLS policies are kept as they are. Re-runnable. Rollback:
-- 0016_user_role_admin_down.sql.

begin;

-- ---------- direct writes from the browser: off
revoke insert, update, delete on public.user_roles from anon, authenticated;

-- ---------- last Administrator: also on UPDATE
create or replace function public.protect_last_admin_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.role = 'admin' and (new.role <> 'admin' or new.user_id <> old.user_id)
     and not exists (select 1 from public.user_roles where role = 'admin' and id <> old.id) then
    raise exception 'LAST_ADMIN';
  end if;
  return new;
end $$;
revoke execute on function public.protect_last_admin_update() from public, anon, authenticated;
drop trigger if exists protect_last_admin_update on public.user_roles;
create trigger protect_last_admin_update before update on public.user_roles
  for each row execute function public.protect_last_admin_update();

-- ---------- list of accounts (Administrator only)
create or replace function public.admin_list_users()
returns table (user_id uuid, email text, full_name text, roles text[], email_confirmed boolean,
               created_at timestamptz, last_sign_in_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not public.has_role(v_uid, 'admin') then raise exception 'FORBIDDEN'; end if;
  return query
    select u.id,
           coalesce(nullif(p.email, ''), u.email, '')::text,
           coalesce(p.full_name, '')::text,
           coalesce((select array_agg(r.role::text order by r.role) from public.user_roles r where r.user_id = u.id),
                    '{}'::text[]),
           u.email_confirmed_at is not null,
           u.created_at,
           u.last_sign_in_at
    from auth.users u
    left join public.profiles p on p.id = u.id
    order by lower(coalesce(nullif(p.full_name, ''), u.email, '')), u.id;
end $$;
revoke execute on function public.admin_list_users() from public, anon;
grant execute on function public.admin_list_users() to authenticated;

-- ---------- one role on or off (Administrator only)
create or replace function public.admin_set_user_role(p_user_id uuid, p_role text, p_grant boolean, p_reason text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_confirmed timestamptz;
  v_has boolean;
  v_before text[];
  v_after text[];
begin
  if v_uid is null or not public.has_role(v_uid, 'admin') then raise exception 'FORBIDDEN'; end if;
  -- The Administrator role is never given or taken away here.
  if coalesce(p_role, '') not in ('coordinator', 'activity_creator', 'staff') then raise exception 'ROLE_NOT_ALLOWED'; end if;
  if p_grant is null then raise exception 'ACTION_INVALID'; end if;
  if v_reason is null or length(v_reason) < 3 then raise exception 'REASON_REQUIRED'; end if;
  if length(v_reason) > 300 then raise exception 'REASON_TOO_LONG'; end if;

  select u.email_confirmed_at into v_confirmed from auth.users u where u.id = p_user_id;
  if not found then raise exception 'USER_NOT_FOUND'; end if;
  if p_grant and v_confirmed is null then raise exception 'USER_NOT_CONFIRMED'; end if;

  -- One change at a time per account, so "before" and "after" are exact.
  perform pg_advisory_xact_lock(hashtextextended('jf.user_roles:' || p_user_id::text, 0));
  select coalesce(array_agg(r.role::text order by r.role), '{}'::text[]) into v_before
  from public.user_roles r where r.user_id = p_user_id;
  v_has := p_role = any(v_before);

  if p_grant = v_has then
    -- Nothing to change: no row and no audit entry.
    return jsonb_build_object('changed', false, 'user_id', p_user_id, 'role', p_role, 'roles', to_jsonb(v_before));
  end if;

  if p_grant then
    insert into public.user_roles (user_id, role) values (p_user_id, p_role::public.app_role);
  else
    delete from public.user_roles where user_id = p_user_id and role = p_role::public.app_role;
  end if;

  select coalesce(array_agg(r.role::text order by r.role), '{}'::text[]) into v_after
  from public.user_roles r where r.user_id = p_user_id;

  -- clock_timestamp: two changes in one transaction still have their own time and order.
  insert into public.audit_logs (table_name, row_id, action, old_data, new_data, actor_id, created_at)
  values ('user_roles', p_user_id::text, case when p_grant then 'ROLE_GRANT' else 'ROLE_REVOKE' end,
          jsonb_build_object('user_id', p_user_id, 'roles', to_jsonb(v_before)),
          jsonb_build_object('user_id', p_user_id, 'roles', to_jsonb(v_after), 'role', p_role, 'reason', v_reason),
          v_uid, clock_timestamp());

  return jsonb_build_object('changed', true, 'user_id', p_user_id, 'role', p_role,
                            'roles_before', to_jsonb(v_before), 'roles', to_jsonb(v_after));
end $$;
revoke execute on function public.admin_set_user_role(uuid, text, boolean, text) from public, anon;
grant execute on function public.admin_set_user_role(uuid, text, boolean, text) to authenticated;

-- ---------- role change history with names (Administrator only)
create or replace function public.admin_role_history(p_limit integer default 50)
returns table (id uuid, created_at timestamptz, action text, role text, reason text, roles_before text[],
               roles_after text[], target_id uuid, target_name text, target_email text, actor_id uuid,
               actor_name text, actor_email text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not public.has_role(v_uid, 'admin') then raise exception 'FORBIDDEN'; end if;
  return query
    select a.id, a.created_at, a.action,
           (a.new_data ->> 'role')::text,
           (a.new_data ->> 'reason')::text,
           coalesce(array(select jsonb_array_elements_text(a.old_data -> 'roles')), '{}'::text[]),
           coalesce(array(select jsonb_array_elements_text(a.new_data -> 'roles')), '{}'::text[]),
           t.id, coalesce(t.full_name, '')::text, coalesce(t.email, '')::text,
           a.actor_id, coalesce(ac.full_name, '')::text, coalesce(ac.email, '')::text
    from public.audit_logs a
    left join public.profiles t on t.id::text = a.row_id
    left join public.profiles ac on ac.id = a.actor_id
    where a.table_name = 'user_roles' and a.action in ('ROLE_GRANT', 'ROLE_REVOKE')
    order by a.created_at desc, a.id
    limit least(greatest(coalesce(p_limit, 50), 1), 200);
end $$;
revoke execute on function public.admin_role_history(integer) from public, anon;
grant execute on function public.admin_role_history(integer) to authenticated;

commit;
