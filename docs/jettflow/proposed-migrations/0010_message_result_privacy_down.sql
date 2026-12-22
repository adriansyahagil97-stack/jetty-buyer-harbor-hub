-- Rollback of 0010. WARNING: reopens R-1 (Staff and Activity Creators can again read review task ids and
-- review reasons through incoming_messages.processing_result and the apply_message_extraction answer).
-- Use only if 0010 breaks message intake, and re-apply 0010 once the cause is fixed.
-- processing_result is never changed by 0010, so no data is lost. The app version that reads
-- processing_outcome needs that column; it is kept (unfilled after rollback) unless you drop it by hand.
begin;

-- apply_message_extraction: put the original body back under its own name.
do $$
begin
  if to_regprocedure('public._apply_message_extraction_core(uuid, text, jsonb)') is not null then
    drop function if exists public.apply_message_extraction(uuid, text, jsonb);
    alter function public._apply_message_extraction_core(uuid, text, jsonb) rename to apply_message_extraction;
  end if;
end $$;
revoke execute on function public.apply_message_extraction(uuid, text, jsonb) from public, anon;
grant execute on function public.apply_message_extraction(uuid, text, jsonb) to authenticated, service_role;

drop function if exists public.get_message_processing_result(uuid);

-- Table-wide read again, as before 0010, without the column grants 0010 added.
do $$
declare
  v_all text;
begin
  select string_agg(quote_ident(attname), ', ' order by attnum) into v_all
  from pg_attribute
  where attrelid = 'public.incoming_messages'::regclass and attnum > 0 and not attisdropped;
  execute format('revoke select (%s) on public.incoming_messages from authenticated', v_all);
end $$;
grant select on public.incoming_messages to authenticated;

drop trigger if exists sync_processing_outcome on public.incoming_messages;
drop function if exists public.sync_processing_outcome();
drop function if exists public._intake_result_without_review(jsonb);

commit;
