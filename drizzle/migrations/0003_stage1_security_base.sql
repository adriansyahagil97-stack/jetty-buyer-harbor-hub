-- 1. Table permissions: remove the wide backend defaults, re-grant exactly what the foundation intended.
revoke all on all tables in schema public from anon, authenticated;

grant select on public.profiles to authenticated;
grant update (full_name) on public.profiles to authenticated;
grant select, insert, delete on public.user_roles to authenticated;
grant select, insert, update on public.buyers, public.jetties to authenticated;
grant select, update on public.app_settings to authenticated;
grant select, insert on public.incoming_messages, public.ai_extractions to authenticated;
grant update (processing_status, processing_error, processed_at) on public.incoming_messages to authenticated;
grant select on public.activities, public.audit_logs to authenticated;
grant update (bg_name, tb_name, status, data_status, berthing_code, berthing_month, berthing_sequence, updated_at) on public.activities to authenticated;
grant select, insert, update on public.planned_arrivals, public.pending_barge_data, public.review_tasks to authenticated;
grant select, insert on public.planned_arrival_history, public.activity_remarks, public.activity_temperatures, public.activity_message_links to authenticated;
grant select, insert, update, delete on public.activity_events to authenticated;
grant select on public.activity_jetty_history, public.activity_cargo_data, public.activity_draft_surveys to authenticated;

-- 2. An incoming message's original content can never change after it is stored.
create or replace function public.protect_message_original() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.id is distinct from old.id
    or new.raw_text is distinct from old.raw_text
    or new.source_type is distinct from old.source_type
    or new.received_at is distinct from old.received_at
    or new.submitted_by is distinct from old.submitted_by then
    raise exception 'MESSAGE_IMMUTABLE' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.protect_message_original() from public, anon, authenticated;

create trigger protect_message_original
  before update on public.incoming_messages
  for each row execute function public.protect_message_original();

-- 3. Change history is read by Administrator and Coordinator only.
alter policy "audit read" on public.audit_logs
  using ((select public.is_reviewer((select auth.uid()))));

-- 4. Administrator may edit any activity, like a Coordinator.
create or replace function public.can_edit_activity(_activity_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.activities a where a.id = _activity_id
    and ((a.created_by = auth.uid() and public.is_operator(auth.uid()))
      or public.has_role(auth.uid(), 'coordinator')
      or public.has_role(auth.uid(), 'admin')))
$$;

alter policy "activities edit" on public.activities
  using ((created_by = (select auth.uid()) and (select public.is_operator((select auth.uid()))))
    or (select public.has_role((select auth.uid()), 'coordinator'))
    or (select public.has_role((select auth.uid()), 'admin')))
  with check ((created_by = (select auth.uid()) and (select public.is_operator((select auth.uid()))))
    or (select public.has_role((select auth.uid()), 'coordinator'))
    or (select public.has_role((select auth.uid()), 'admin')));