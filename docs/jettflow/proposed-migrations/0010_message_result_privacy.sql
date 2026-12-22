-- 0010: Review details stay with admin and coordinator, also through incoming messages (R-1 after 0009).
--
-- Problem: after 0009 only reviewers read review_tasks, but the same details are also kept in
-- incoming_messages.processing_result (per item: review_task_id, reasons, proposed time, candidate
-- activity). Every user with a role can read that column, and apply_message_extraction returns the
-- stored result to any operator who asks for a message that was already processed. So Staff and
-- Activity Creators still received review task ids and review reasons.
--
-- Fix, without changing what is stored (processing_result stays complete for traceability and audit):
--   1. New column processing_outcome: the same result without review details. It is computed by a
--      trigger from processing_result on every insert and update, so nobody can write it by hand.
--      For REVIEW items it keeps only index, status and event_type. For APPLIED and DUPLICATE items it
--      keeps index, status, event_type, occurred_at, activity_id and event_id (these are recorded
--      facts that every role can already read in activities and activity_events).
--   2. Column privileges: authenticated may read every column of incoming_messages except
--      processing_result. The row rules (RLS) are not changed.
--   3. get_message_processing_result(message_id): the full stored result, for admin and coordinator.
--   4. apply_message_extraction keeps its name, arguments and behaviour, but answers non-reviewers with
--      the result without review details. The original body is kept as
--      _apply_message_extraction_core, which only the owner can call.
--
-- Safe to run more than once. Rollback: 0010_message_result_privacy_down.sql (reopens R-1).
-- Requires 0005-0008 and 0009 (it stops if 0009 is missing). If 0005 is ever re-applied, re-apply
-- 0008, 0009 and 0010 after it: 0005 overwrites the apply_message_extraction wrapper with the
-- unfiltered function until 0010 runs again; 0010 then takes the new function as the core.

begin;

-- 0009 first: without it the same review details are readable straight from review_tasks.
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'review_tasks' and policyname = 'review read'
      and cmd = 'SELECT' and qual like '%is_reviewer%'
  ) then
    raise exception 'R1_REQUIRES_0009';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. The filtered result.
-- ---------------------------------------------------------------------------
create or replace function public._intake_result_without_review(p_result jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select case
    when p_result is null or jsonb_typeof(p_result) <> 'object' then p_result
    else jsonb_strip_nulls(jsonb_build_object(
      'message_id', p_result -> 'message_id',
      'reader', p_result -> 'reader',
      'status', p_result -> 'status',
      'applied', p_result -> 'applied',
      'duplicates', p_result -> 'duplicates',
      'reviews', p_result -> 'reviews',
      'already_processed', p_result -> 'already_processed',
      'items', case when jsonb_typeof(p_result -> 'items') = 'array' then (
        select coalesce(jsonb_agg(
          case when item ->> 'status' = 'REVIEW' then
            jsonb_strip_nulls(jsonb_build_object('index', item -> 'index', 'status', item -> 'status',
              'event_type', item -> 'event_type'))
          else
            jsonb_strip_nulls(jsonb_build_object('index', item -> 'index', 'status', item -> 'status',
              'event_type', item -> 'event_type', 'occurred_at', item -> 'occurred_at',
              'activity_id', item -> 'activity_id', 'event_id', item -> 'event_id'))
          end order by ord), '[]'::jsonb)
        from jsonb_array_elements(p_result -> 'items') with ordinality as e(item, ord))
      end))
  end
$$;
revoke execute on function public._intake_result_without_review(jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. processing_outcome, always derived from processing_result.
-- ---------------------------------------------------------------------------
alter table public.incoming_messages add column if not exists processing_outcome jsonb;

-- Runs with the owner's rights: the filter function is not callable by users, and an operator's own
-- status update (markFailed) must still recompute the column.
create or replace function public.sync_processing_outcome() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.processing_outcome := public._intake_result_without_review(new.processing_result);
  return new;
end $$;
revoke execute on function public.sync_processing_outcome() from public, anon, authenticated;

drop trigger if exists sync_processing_outcome on public.incoming_messages;
create trigger sync_processing_outcome before insert or update on public.incoming_messages
  for each row execute function public.sync_processing_outcome();

-- Fill existing rows. Only the new column changes; the trigger recomputes it from processing_result.
update public.incoming_messages
set processing_outcome = public._intake_result_without_review(processing_result)
where processing_outcome is distinct from public._intake_result_without_review(processing_result);

-- ---------------------------------------------------------------------------
-- 3. Column privileges: everything except processing_result.
-- ---------------------------------------------------------------------------
revoke select on public.incoming_messages from authenticated, anon, public;
do $$
declare
  v_all text;
  v_cols text;
begin
  select string_agg(quote_ident(attname), ', ' order by attnum) into v_all
  from pg_attribute
  where attrelid = 'public.incoming_messages'::regclass and attnum > 0 and not attisdropped;
  -- A table revoke leaves column grants in place: clear them for anon and public too.
  execute format('revoke select (%s) on public.incoming_messages from anon, public', v_all);
  select string_agg(quote_ident(attname), ', ' order by attnum) into v_cols
  from pg_attribute
  where attrelid = 'public.incoming_messages'::regclass and attnum > 0 and not attisdropped
    and attname <> 'processing_result';
  execute format('grant select (%s) on public.incoming_messages to authenticated', v_cols);
end $$;
-- A column grant from an earlier run on processing_result itself would survive the table revoke.
revoke select (processing_result) on public.incoming_messages from authenticated;

-- ---------------------------------------------------------------------------
-- 4. Full result for reviewers.
-- ---------------------------------------------------------------------------
create or replace function public.get_message_processing_result(p_message_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null or not public.is_reviewer(auth.uid()) then raise exception 'FORBIDDEN'; end if;
  select processing_result into v_result from public.incoming_messages where id = p_message_id;
  if not found then raise exception 'MESSAGE_NOT_FOUND'; end if;
  return v_result;
end $$;
revoke execute on function public.get_message_processing_result(uuid) from public, anon;
grant execute on function public.get_message_processing_result(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. apply_message_extraction: same call, filtered answer for non-reviewers.
-- ---------------------------------------------------------------------------
-- First run: the current function becomes the core. Later runs keep the core, unless the current
-- function is no longer the wrapper (0005 was re-applied): then the re-applied function is the newer
-- original and replaces the old core.
do $$
begin
  if to_regprocedure('public._apply_message_extraction_core(uuid, text, jsonb)') is null then
    alter function public.apply_message_extraction(uuid, text, jsonb) rename to _apply_message_extraction_core;
  elsif position('_apply_message_extraction_core' in (
          select prosrc from pg_proc
          where oid = to_regprocedure('public.apply_message_extraction(uuid, text, jsonb)'))) = 0 then
    drop function public._apply_message_extraction_core(uuid, text, jsonb);
    alter function public.apply_message_extraction(uuid, text, jsonb) rename to _apply_message_extraction_core;
  end if;
end $$;
revoke execute on function public._apply_message_extraction_core(uuid, text, jsonb) from public, anon, authenticated;

create or replace function public.apply_message_extraction(p_message_id uuid, p_reader text, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_result jsonb;
begin
  -- The core checks the caller (operator) and does all the work.
  v_result := public._apply_message_extraction_core(p_message_id, p_reader, p_items);
  if auth.uid() is not null and public.is_reviewer(auth.uid()) then
    return v_result;
  end if;
  return public._intake_result_without_review(v_result);
end $$;
revoke execute on function public.apply_message_extraction(uuid, text, jsonb) from public, anon;
grant execute on function public.apply_message_extraction(uuid, text, jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Checks. Any failure undoes the whole migration.
-- ---------------------------------------------------------------------------
do $$
begin
  if has_column_privilege('authenticated', 'public.incoming_messages', 'processing_result', 'select') then
    raise exception 'R1_PROCESSING_RESULT_STILL_READABLE';
  end if;
  if has_any_column_privilege('anon', 'public.incoming_messages', 'select') then
    raise exception 'R1_ANON_CAN_READ_MESSAGES';
  end if;
  if exists (select 1 from pg_attribute
             where attrelid = 'public.incoming_messages'::regclass and attnum > 0 and not attisdropped
               and attname <> 'processing_result'
               and not has_column_privilege('authenticated', 'public.incoming_messages', attname, 'select')) then
    raise exception 'R1_COLUMN_GRANTS_INCOMPLETE';
  end if;
  if has_function_privilege('authenticated', 'public._apply_message_extraction_core(uuid, text, jsonb)', 'execute')
     or has_function_privilege('anon', 'public._apply_message_extraction_core(uuid, text, jsonb)', 'execute') then
    raise exception 'R1_CORE_CALLABLE';
  end if;
  if position('_intake_result_without_review' in (
       select prosrc from pg_proc where oid = to_regprocedure('public.apply_message_extraction(uuid, text, jsonb)'))) = 0 then
    raise exception 'R1_WRAPPER_NOT_IN_PLACE';
  end if;
  if not exists (select 1 from pg_trigger
                 where tgrelid = 'public.incoming_messages'::regclass and tgname = 'sync_processing_outcome'
                   and tgenabled <> 'D') then
    raise exception 'R1_TRIGGER_NOT_ACTIVE';
  end if;
  if exists (select 1 from public.incoming_messages
             where processing_outcome is distinct from public._intake_result_without_review(processing_result)) then
    raise exception 'R1_OUTCOME_OUT_OF_SYNC';
  end if;
  if exists (select 1 from public.incoming_messages
             where processing_outcome::text like '%review_task_id%' or processing_outcome::text like '%"reasons"%') then
    raise exception 'R1_OUTCOME_HAS_REVIEW_DETAILS';
  end if;
end $$;

commit;
