-- 1. Sign-up no longer grants the admin role. The first admin is assigned through a trusted path.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, coalesce(new.email, ''), coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;
  return new;
end $$;

-- 2. Role helpers answer only about the caller, unless the caller is an admin.
create or replace function public.has_role(_user_id uuid, _role public.app_role) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
    and (_user_id = auth.uid()
      or exists (select 1 from public.user_roles where user_id = auth.uid() and role = 'admin'))
$$;
create or replace function public.has_any_role(_user_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id)
    and (_user_id = auth.uid()
      or exists (select 1 from public.user_roles where user_id = auth.uid() and role = 'admin'))
$$;
create or replace function public.is_operator(_user_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role in ('admin','coordinator','activity_creator'))
    and (_user_id = auth.uid()
      or exists (select 1 from public.user_roles where user_id = auth.uid() and role = 'admin'))
$$;
create or replace function public.is_reviewer(_user_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role in ('admin','coordinator'))
    and (_user_id = auth.uid()
      or exists (select 1 from public.user_roles where user_id = auth.uid() and role = 'admin'))
$$;

-- 3. Editing an activity needs a current role: its creator while still an operator, or a coordinator.
create or replace function public.can_edit_activity(_activity_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.activities a where a.id = _activity_id
    and ((a.created_by = auth.uid() and public.is_operator(auth.uid()))
      or public.has_role(auth.uid(), 'coordinator')))
$$;

alter policy "activities edit" on public.activities
  using ((created_by = (select auth.uid()) and (select public.is_operator((select auth.uid()))))
    or (select public.has_role((select auth.uid()), 'coordinator')))
  with check ((created_by = (select auth.uid()) and (select public.is_operator((select auth.uid()))))
    or (select public.has_role((select auth.uid()), 'coordinator')));

-- 4. Activity functions honour the same rule as the "activities edit" policy.
create or replace function public.fill_activity_gaps(p_activity_id uuid, p_tb_name text, p_berthing_code text)
returns void language plpgsql security definer set search_path = public as $$
declare v_m text[];
begin
  if auth.uid() is null or not public.is_operator(auth.uid()) then raise exception 'FORBIDDEN'; end if;
  if not public.can_edit_activity(p_activity_id) then raise exception 'FORBIDDEN'; end if;
  v_m := regexp_match(coalesce(p_berthing_code, ''), '^\s*[A-Za-z]+\s*-\s*(\d{1,2})\s*-\s*(\d+)');
  update public.activities set
    tb_name = coalesce(tb_name, nullif(trim(coalesce(p_tb_name, '')), '')),
    berthing_month = case when berthing_code is null and v_m is not null then v_m[1]::int else berthing_month end,
    berthing_sequence = case when berthing_code is null and v_m is not null then v_m[2]::int else berthing_sequence end,
    berthing_code = coalesce(berthing_code, nullif(trim(coalesce(p_berthing_code, '')), '')),
    updated_at = now()
  where id = p_activity_id
    and ((tb_name is null and nullif(trim(coalesce(p_tb_name, '')), '') is not null)
      or (berthing_code is null and nullif(trim(coalesce(p_berthing_code, '')), '') is not null));
end $$;

create or replace function public.record_jetty_move(p_activity_id uuid, p_jetty_id uuid, p_moved_at timestamptz, p_message_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_current uuid;
begin
  if auth.uid() is null or not public.is_operator(auth.uid()) then raise exception 'FORBIDDEN'; end if;
  select current_jetty_id into v_current from public.activities where id = p_activity_id for update;
  if not found then raise exception 'ACTIVITY_NOT_FOUND'; end if;
  if not public.can_edit_activity(p_activity_id) then raise exception 'FORBIDDEN'; end if;
  if v_current is not distinct from p_jetty_id then return false; end if;
  insert into public.activity_jetty_history (activity_id, jetty_id, moved_at, message_id, created_by)
  values (p_activity_id, p_jetty_id, coalesce(p_moved_at, now()), p_message_id, auth.uid());
  update public.activities set current_jetty_id = p_jetty_id,
    arrival_jetty_id = coalesce(arrival_jetty_id, p_jetty_id), updated_at = now() where id = p_activity_id;
  return true;
end $$;

create or replace function public.save_cargo(p_activity_id uuid, p_cob_raw text, p_message_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_version integer;
begin
  if auth.uid() is null or not public.is_operator(auth.uid()) then raise exception 'FORBIDDEN'; end if;
  perform 1 from public.activities where id = p_activity_id for update;
  if not found then raise exception 'ACTIVITY_NOT_FOUND'; end if;
  if not public.can_edit_activity(p_activity_id) then raise exception 'FORBIDDEN'; end if;
  select coalesce(max(version), 0) + 1 into v_version from public.activity_cargo_data where activity_id = p_activity_id;
  update public.activity_cargo_data set is_current = false where activity_id = p_activity_id and is_current;
  insert into public.activity_cargo_data (activity_id, cob_raw, version, message_id, created_by)
  values (p_activity_id, p_cob_raw, v_version, p_message_id, auth.uid());
end $$;

create or replace function public.save_draft_survey(p_activity_id uuid, p_fwd text, p_md text, p_aft text, p_message_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_version integer;
begin
  if auth.uid() is null or not public.is_operator(auth.uid()) then raise exception 'FORBIDDEN'; end if;
  perform 1 from public.activities where id = p_activity_id for update;
  if not found then raise exception 'ACTIVITY_NOT_FOUND'; end if;
  if not public.can_edit_activity(p_activity_id) then raise exception 'FORBIDDEN'; end if;
  select coalesce(max(version), 0) + 1 into v_version from public.activity_draft_surveys where activity_id = p_activity_id;
  update public.activity_draft_surveys set is_current = false where activity_id = p_activity_id and is_current;
  insert into public.activity_draft_surveys (activity_id, fwd_raw, md_raw, aft_raw, version, message_id, created_by)
  values (p_activity_id, p_fwd, p_md, p_aft, v_version, p_message_id, auth.uid());
end $$;