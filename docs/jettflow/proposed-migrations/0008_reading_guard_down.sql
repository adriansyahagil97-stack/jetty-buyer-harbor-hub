-- Rollback of 0008_reading_guard.sql: back to the 0005 reading path and the 0007 device functions.
-- Local test databases only, or with the owner's approval. Safe to run more than once.
-- Review tasks, messages and events written while 0008 was active stay as they are.

do $$
begin
  if to_regprocedure('public._apply_extraction_item_unguarded(public.incoming_messages, timestamptz, integer, jsonb)') is not null then
    drop function if exists public._apply_extraction_item(public.incoming_messages, timestamptz, integer, jsonb);
    alter function public._apply_extraction_item_unguarded(public.incoming_messages, timestamptz, integer, jsonb)
      rename to _apply_extraction_item;
  end if;
end $$;
revoke execute on function public._apply_extraction_item(public.incoming_messages, timestamptz, integer, jsonb) from public, anon, authenticated;

alter table public.ai_extractions drop constraint if exists ai_extractions_model_known;

drop function if exists public._reading_guard(public.incoming_messages, jsonb);
drop function if exists public._barge_loose_key(text);
drop function if exists public._rg_time_check(text, text[], text);
drop function if exists public._rg_line_dates(text);
drop function if exists public._rg_strip_header(text);
drop function if exists public._rg_norm(text);
drop function if exists public._rg_odd_text();
drop function if exists public._rg_event_words(text);
drop function if exists public._rg_jetty_word();
drop function if exists public._rg_not_a_jetty();
drop function if exists public._rg_relative_day();
drop function if exists public._rg_waiting_words();
drop function if exists public._rg_plan_words();

-- 0007 versions (new devices default to AUTO there).
create or replace function public.ingest_device_create(p_name text, p_apply_mode text default 'AUTO')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := public._ingest_require_admin();
  v_id uuid;
  v_code text := public._ingest_pairing_code();
  v_expires timestamptz := now() + interval '10 minutes';
begin
  if length(trim(coalesce(p_name, ''))) not between 1 and 80 then raise exception 'NAME_REQUIRED'; end if;
  if coalesce(p_apply_mode, '') not in ('AUTO', 'REVIEW_ONLY') then raise exception 'MODE_INVALID'; end if;
  insert into public.ingest_devices (name, is_test, apply_mode, acting_user_id, created_by)
  values (trim(p_name), true, p_apply_mode, v_uid, v_uid) returning id into v_id;
  insert into public.ingest_pairing_codes (code_hash, device_id, expires_at) values (public._ingest_code_hash(v_code), v_id, v_expires);
  -- The code is shown once; only its hash is kept.
  return jsonb_build_object('device_id', v_id, 'pairing_code', substr(v_code, 1, 5) || '-' || substr(v_code, 6, 5), 'expires_at', v_expires);
end $$;

create or replace function public.ingest_device_set_mode(p_device_id uuid, p_apply_mode text)
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public._ingest_require_admin();
begin
  if coalesce(p_apply_mode, '') not in ('AUTO', 'REVIEW_ONLY') then raise exception 'MODE_INVALID'; end if;
  update public.ingest_devices set apply_mode = p_apply_mode where id = p_device_id and status <> 'REVOKED';
  if not found then raise exception 'DEVICE_NOT_FOUND'; end if;
  insert into public.ingest_device_events (device_id, kind, detail, actor_id)
  values (p_device_id, 'MODE', jsonb_build_object('apply_mode', p_apply_mode), v_uid);
end $$;

drop function if exists public._device_auto_allowed();
delete from public.app_settings where key = 'device_auto_mode';

-- Undo section 7 (hardening): give back exactly the table rights Supabase had granted before 0008.
grant truncate, trigger, references on table public.berthing_sequences, public.ai_usage_daily
  to anon, authenticated;
alter function public._intake_reason(text, text) reset search_path;

-- Undo section 8 (evidence trail): the status trigger, and the INSERT rights 0005 had given.
drop trigger if exists protect_message_status on public.incoming_messages;
drop function if exists public.protect_message_status();
grant insert on table public.incoming_messages, public.ai_extractions, public.activity_message_links to authenticated;
