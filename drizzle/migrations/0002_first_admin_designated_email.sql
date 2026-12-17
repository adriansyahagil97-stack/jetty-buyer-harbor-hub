-- Decides whether an account qualifies as the first Administrator: the designated address, verified.
create or replace function public.is_first_admin_candidate(_email text, _confirmed_at timestamptz) returns boolean
language sql immutable set search_path = public as $$
  select _confirmed_at is not null and lower(trim(coalesce(_email, ''))) = 'adriansyahagil97@gmail.com'
$$;
revoke execute on function public.is_first_admin_candidate(text, timestamptz) from public, anon, authenticated;
grant execute on function public.is_first_admin_candidate(text, timestamptz) to service_role;

-- Runs when an account is created or its email becomes verified.
create or replace function public.grant_first_admin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_first_admin_candidate(new.email, new.email_confirmed_at) then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.email_confirmed_at is not null then
    return new;
  end if;
  perform pg_advisory_xact_lock(471100);
  if not exists (select 1 from public.user_roles where role = 'admin') then
    insert into public.user_roles (user_id, role) values (new.id, 'admin') on conflict do nothing;
  end if;
  return new;
end $$;
revoke execute on function public.grant_first_admin() from public, anon, authenticated;

create trigger on_auth_user_verified_first_admin
  after insert or update of email_confirmed_at on auth.users
  for each row execute function public.grant_first_admin();