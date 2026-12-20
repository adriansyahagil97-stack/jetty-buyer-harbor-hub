-- 0008: the database checks every reading itself (closes F-1 of Tahap 2).
--
-- Problem (F-1): apply_message_extraction and ingest_device_push accept readings from the caller. The
-- database checked that the evidence and every value appear in the stored message, but the reader's
-- caution (plans, estimates, waiting, questions, an arrival away from a jetty, look-alike barge names,
-- arrivals from a phone go to review) ran only in the app. A caller with a device key, or an operator
-- calling the API directly, could hand in "ETA arrival 18:00" as an actual arrival.
--
-- Fix: before any reading is applied, _reading_guard reads the message lines that hold the evidence again
-- with the same word lists as the rules reader (src/lib/intake/rules-reader.ts, rules-v2). A reading that
-- fails goes to review with the reason; nothing is written to the timeline. Readers can only be stricter
-- than this, never looser. Decisions in the Review Queue (resolve_review_task) are human and unchanged.
--
-- Also:
--   - an arrival read from a phone (channel ANDROID) always goes to review;
--   - phones run in shadow mode (everything to review) until the owner sets
--     app_settings 'device_auto_mode' = {"allowed": true}; new devices are REVIEW_ONLY;
--
-- Safe to run more than once. Rollback: 0008_reading_guard_down.sql.
-- Requires 0004-0007. If 0005 is ever re-applied, re-apply 0008 after it.

-- ---------------------------------------------------------------------------
-- 1. Setting: phones stay in shadow mode until the owner allows automatic recording.
-- ---------------------------------------------------------------------------
insert into public.app_settings (key, value)
values ('device_auto_mode', jsonb_build_object('allowed', false,
  'note', 'HP penerima hanya boleh mencatat otomatis setelah F-1 ditutup dan uji HP fisik selesai'))
on conflict (key) do nothing;

create or replace function public._device_auto_allowed() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (value ->> 'allowed')::boolean from public.app_settings where key = 'device_auto_mode'), false)
$$;

-- ---------------------------------------------------------------------------
-- 2. Word lists (same as rules-v2; \y = word boundary in PostgreSQL).
-- ---------------------------------------------------------------------------
create or replace function public._rg_plan_words() returns text language sql immutable set search_path = public as $$
  select '\y(eta|etb|etc|etd|estimasi|estimated|estimate|est|perkiraan|diperkirakan|kira-kira|rencana|direncanakan|plan|planning|planned|next|akan|will|nanti|target|kemungkinan|mungkin|prediksi|batal|dibatalkan|cancel|cancelled|canceled|koreksi|ralat|revisi|bukan)\y|\y(tidak|tdk|gak|ga|nggak|enggak)\s+jadi\y|\ye\.\s*t\.\s*[abcd](?![a-z])'
$$;
create or replace function public._rg_waiting_words() returns text language sql immutable set search_path = public as $$
  select '\y(belum|blm|menunggu|tunggu|nunggu|antre|antri|antrian|antrean|waiting|wait|standby|stand\s+by)\y'
$$;
create or replace function public._rg_relative_day() returns text language sql immutable set search_path = public as $$
  select '\y(kemarin|kemaren|yesterday|besok|tomorrow|lusa|semalam)\y|\ytadi\s+(malam|pagi)\y'
$$;
create or replace function public._rg_not_a_jetty() returns text language sql immutable set search_path = public as $$
  select '\y(anchorage|anchor|labuh|labuhan|muara|buoy|pelampung|outer|alur|sungai|river)\y'
$$;
create or replace function public._rg_jetty_word() returns text language sql immutable set search_path = public as $$
  select '\y(jetty|jety|jeti|dermaga)\y|\yj[12]\y'
$$;
-- Words that must be written for each event type.
create or replace function public._rg_event_words(p_type text) returns text language sql immutable set search_path = public as $$
  select case p_type
    when 'FINAL_DRAFT' then '\yfinal\s*draft\y'
    when 'CSOF' then '\ycsof\y|\ycast(ed)?\s*-?\s*of{1,2}\y|\yc\s*/\s*o\y|\ylepas\s+(sandar|tali)\y'
    when 'STOP_LOADING' then '\ystop(ped)?\s+(loading|loding|load|muat)\y|\y(loading|muat)\s+(stop|stopped|berhenti)\y|\yberhenti\s+(muat|loading)\y'
    when 'CONTINUE_LOADING' then '\y(continue|continued|cont|lanjut|resume|resumed)\s+(loading|loding|load|muat)\y|\y(loading|load)\s+(continue|continued|lanjut)\y|\ymuat\s+lagi\y'
    when 'COMP' then '\y(complete|completed|compleate|compleated|finish|finished)\s+(loading|loding|load)\y|\ycomp\y|\yselesai\s+(muat|loading)\y'
    when 'COMM' then '\y(commence|commenced|commance|commanced|start|started)\s+(loading|loding|load)\y|\ycomm\y|\ymulai\s+(muat|loading)\y'
    when 'HCI_IDS' then '\yhci\y|\yids\y'
    when 'AS' then '\y(alongside|alongsite|along\s+side|all\s*fast)\y|\ya\s*/\s*s\y|(?<!lepas )\ysandar\y'
    when 'ARV' then '\y(arrival|arival|arrived|arv|tiba)\y'
  end
$$;

-- Barge name keys, as in src/lib/intake/pipeline.ts (looseBargeKey): no label, no spaces, no leading zeros.
create or replace function public._barge_loose_key(p_name text) returns text
language plpgsql immutable set search_path = public as $$
declare
  v text := upper(coalesce(p_name, ''));
  v_part text;
  v_out text := '';
begin
  v := regexp_replace(v, '^\s*(BG|TB)(?=[\s.0-9])[.\s]*', '');
  -- split letters from digits, drop everything else
  v := regexp_replace(v, '([0-9])([A-Z])', '\1 \2', 'g');
  v := regexp_replace(v, '([A-Z])([0-9])', '\1 \2', 'g');
  foreach v_part in array regexp_split_to_array(v, '[^A-Z0-9]+') loop
    if v_part = '' then continue; end if;
    if v_part ~ '^[0-9]+$' then v_part := (v_part::numeric)::text; end if;
    v_out := v_out || v_part;
  end loop;
  return nullif(v_out, '');
end $$;

-- WhatsApp copy prefixes ("[19/12/26 10.05] Nama: ", "19/12/26, 10.05 - Nama: ") carry the SEND time,
-- not the event: they are taken off each line first, as stripWhatsAppHeader does in the app.
create or replace function public._rg_strip_header(p_line text) returns text
language sql immutable set search_path = public as $$
  select regexp_replace(regexp_replace(regexp_replace(coalesce(p_line, ''),
    '^\[\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4},?\s+\d{1,2}[.:]\d{2}([.:]\d{2})?\s?([AaPp]\.?\s?[Mm]\.?)?\]\s*[^:\n\]]{1,60}?:\s?', ''),
    '^\[\d{1,2}[.:]\d{2}([.:]\d{2})?\s?([AaPp]\.?\s?[Mm]\.?)?,\s*\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\]\s*[^:\n\]]{1,60}?:\s?', ''),
    '^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4},?\s+\d{1,2}[.:]\d{2}([.:]\d{2})?\s?([AaPp]\.?\s?[Mm]\.?)?\s+-\s+[^:\n\]]{1,60}?:\s?', '')
$$;

-- The copy of a line that the checks read: invisible characters are taken out and look-alike forms
-- (full-width letters and digits) folded, so "E<zero-width space>TA" or "ＥＴＡ" still reads as ETA.
-- The stored message is never changed; only this working copy is.
create or replace function public._rg_norm(p_text text) returns text
language sql immutable set search_path = public as $$
  select normalize(regexp_replace(coalesce(p_text, ''), '[\u00AD\u034F\u180E\u200B-\u200D\u2060-\u2064\uFEFF]', '', 'g'), NFKC)
$$;
-- Letters from other scripts that look like Latin ones (Greek, Cyrillic, Armenian, Cherokee) and
-- direction overrides that reorder what is shown: an operational report has none of them.
create or replace function public._rg_odd_text() returns text language sql immutable set search_path = public as $$
  select '[\u0370-\u03FF\u0400-\u052F\u0530-\u058F\u13A0-\u13FF\u202A-\u202E\u2066-\u2069]'
$$;

-- Times written in a text, read the way rules-v2 reads them (resolveTime in rules-reader.ts).
-- Returns null when p_time is written there and certain, otherwise the reason.
create or replace function public._rg_time_check(p_evidence text, p_lines text[], p_time text) returns text
language plpgsql immutable set search_path = public as $$
declare
  v_m text[];
  v_hour integer;
  v_written text;
  v_marker text;
  v_word text;
  v_unsure boolean;
  v_hhmm text;
  v_line text;
  v_seen_unsure boolean := false;
  v_target text := lpad(split_part(p_time, ':', 1), 2, '0') || ':' || split_part(p_time, ':', 2);
  v_t text := '([01]?[0-9]|2[0-3])[:.]([0-5][0-9])';
begin
  -- A range ("10:00-10:30", "10.00 s/d 10.30") is not one event time.
  if p_evidence ~* ('(?<![0-9.,:/])' || v_t || '\s*(-|–|—|s\.?/d\.?|sd|sampai|hingga|to|until)\s*' || v_t) then
    return 'RENTANG_WAKTU';
  end if;
  for v_m in select regexp_matches(p_evidence,
    '(?<![0-9.,:/])([01]?[0-9]|2[0-3])[:.]([0-5][0-9])(?![0-9]|[.,:][0-9])(\s*(wita|wib|wit)\y)?(\s*[ap]\.?\s?m\.?(?![a-z]))?(\s*(pagi|siang|sore|malam)\y)?', 'gi')
  loop
    v_written := v_m[1];
    v_hour := v_written::integer;
    v_marker := lower(regexp_replace(coalesce(v_m[5], ''), '[\s.]', '', 'g'));
    v_word := lower(trim(coalesce(v_m[7], '')));
    v_unsure := false;
    if v_marker = 'pm' then
      if v_hour = 0 or v_hour > 12 then v_unsure := true; elsif v_hour < 12 then v_hour := v_hour + 12; end if;
    elsif v_marker = 'am' then
      if v_hour > 12 then v_unsure := true; elsif v_hour = 12 then v_hour := 0; end if;
    end if;
    if not v_unsure and v_word <> '' then
      if v_word = 'pagi' then
        if v_hour > 11 then v_unsure := true; end if;
      elsif v_word = 'siang' then
        if v_hour between 1 and 3 then v_hour := v_hour + 12; elsif v_hour < 11 or v_hour > 15 then v_unsure := true; end if;
      elsif v_word = 'sore' then
        if v_hour between 1 and 6 then v_hour := v_hour + 12; elsif v_hour < 13 or v_hour > 18 then v_unsure := true; end if;
      elsif v_word = 'malam' then
        if v_hour between 6 and 11 then v_hour := v_hour + 12; elsif v_hour < 18 then v_unsure := true; end if;
      end if;
    end if;
    if not v_unsure and v_marker = '' and v_word = '' and length(v_written) = 1 and v_hour >= 1 then v_unsure := true; end if;
    v_hhmm := lpad(v_hour::text, 2, '0') || ':' || v_m[2];
    if v_hhmm = v_target or lpad(v_written, 2, '0') || ':' || v_m[2] = v_target then
      if not v_unsure and v_hhmm = v_target then return null; end if;
      v_seen_unsure := true;
    end if;
  end loop;
  -- "0730 Alongside": four digits at the start of a line, before a word.
  foreach v_line in array p_lines loop
    if position(p_evidence in v_line) > 0 and v_line ~* ('^\s*' || replace(v_target, ':', '') || '(?=\s+(wita\y|[a-z]))') then
      return null;
    end if;
  end loop;
  return case when v_seen_unsure then 'JAM_TIDAK_PASTI' else 'JAM_TIDAK_TERTULIS_DI_BUKTI' end;
end $$;

-- Dates written in a text (numeric "19-12-2026", "19.12.26", or "19 Desember 2026"), as ISO; '?' if invalid.
create or replace function public._rg_line_dates(p_text text) returns text[]
language plpgsql immutable set search_path = public as $$
declare
  v_m text[];
  v_out text[] := '{}';
  v_year integer;
  v_month integer;
  v_iso text;
begin
  for v_m in select regexp_matches(coalesce(p_text, ''), '(?<![0-9.])([0-9]{1,2})([-/.])([0-9]{1,2})\2([0-9]{4}|[0-9]{2})(?![0-9.])', 'g') loop
    v_iso := null;
    if length(v_m[4]) = 4 then
      begin
        v_iso := to_char(make_date(v_m[4]::integer, v_m[3]::integer, v_m[1]::integer), 'YYYY-MM-DD');
      exception when others then v_iso := null;
      end;
    end if;
    v_out := v_out || coalesce(v_iso, '?');
  end loop;
  for v_m in select regexp_matches(coalesce(p_text, ''),
    '(?<![0-9])([0-9]{1,2})\s+(januari|january|jan|februari|february|pebruari|feb|maret|march|mar|april|apr|mei|may|juni|june|jun|juli|july|jul|agustus|august|agu|agt|ags|aug|september|sept|sep|oktober|october|okt|oct|nopember|november|nov|desember|december|des|dec)\.?\s+([0-9]{4})(?![0-9])', 'gi') loop
    v_month := case
      when lower(v_m[2]) in ('jan','januari','january') then 1 when lower(v_m[2]) in ('feb','februari','february','pebruari') then 2
      when lower(v_m[2]) in ('mar','maret','march') then 3 when lower(v_m[2]) in ('apr','april') then 4
      when lower(v_m[2]) in ('mei','may') then 5 when lower(v_m[2]) in ('jun','juni','june') then 6
      when lower(v_m[2]) in ('jul','juli','july') then 7 when lower(v_m[2]) in ('agu','agt','ags','agustus','aug','august') then 8
      when lower(v_m[2]) in ('sep','sept','september') then 9 when lower(v_m[2]) in ('okt','oktober','oct','october') then 10
      when lower(v_m[2]) in ('nov','nopember','november') then 11 else 12 end;
    begin
      v_iso := to_char(make_date(v_m[3]::integer, v_month, v_m[1]::integer), 'YYYY-MM-DD');
    exception when others then v_iso := '?';
    end;
    v_out := v_out || v_iso;
  end loop;
  return v_out;
end $$;

-- ---------------------------------------------------------------------------
-- 3. The guard. Returns the reasons why a reading may not be applied automatically ([] = fine).
-- ---------------------------------------------------------------------------
create or replace function public._reading_guard(p_msg public.incoming_messages, p_item jsonb)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_type text := upper(trim(coalesce(p_item ->> 'event_type', '')));
  v_evidence text := nullif(trim(coalesce(p_item ->> 'evidence', '')), '');
  v_time text := nullif(trim(coalesce(p_item ->> 'time', '')), '');
  v_date text := nullif(trim(coalesce(p_item ->> 'date', '')), '');
  v_bg text := nullif(trim(coalesce(p_item ->> 'bg', '')), '');
  v_jetty text := nullif(trim(coalesce(p_item ->> 'jetty', '')), '');
  v_reason text := nullif(trim(coalesce(p_item ->> 'reason', '')), '');
  v_lines text[];
  v_raw text[];
  v_all text[];
  v_line text;
  v_idx integer;
  v_hits text := '';
  v_reasons jsonb := '[]'::jsonb;
  v_words text;
  v_scope text;
  v_pos integer;
  v_d integer;
  v_mo integer;
  v_months text;
  v_code text;
  v_dates text[];
  v_key text;
  i integer;
begin
  if v_type = 'CAST_OFF' then v_type := 'CSOF'; end if;
  -- Evidence missing or not in the message is already refused by _apply_extraction_item.
  if v_evidence is null or position(v_evidence in p_msg.raw_text) = 0 then return v_reasons; end if;
  if v_type not in ('ARV', 'AS', 'HCI_IDS', 'COMM', 'STOP_LOADING', 'CONTINUE_LOADING', 'COMP', 'FINAL_DRAFT', 'CSOF') then
    return v_reasons;  -- unknown types are refused by _apply_extraction_item
  end if;

  -- Phones: shadow mode until the owner allows automatic recording; an arrival always goes to review.
  if p_msg.channel = 'ANDROID' and not public._device_auto_allowed() then
    v_reasons := v_reasons || public._intake_reason('MODE_BAYANGAN_WAJIB', 'HP penerima belum diizinkan mencatat otomatis');
  end if;
  if p_msg.channel = 'ANDROID' and v_type = 'ARV' then
    v_reasons := v_reasons || public._intake_reason('ARV_DARI_HP_PERLU_REVIEW');
  end if;

  -- Every line that holds the evidence is read again as a whole: a reading cannot pick
  -- "arrival 18:00" out of "ETA arrival 18:00".
  v_raw := regexp_split_to_array(replace(p_msg.raw_text, E'\r', ''), E'\n');
  select coalesce(array_agg(public._rg_norm(public._rg_strip_header(l)) order by n), '{}') into v_all
  from unnest(v_raw) with ordinality as t(l, n);
  v_lines := '{}';
  for i in 1 .. coalesce(array_length(v_raw, 1), 0) loop
    if position(v_evidence in v_raw[i]) > 0 then
      v_lines := v_lines || v_all[i];
      v_idx := coalesce(v_idx, i);
    end if;
  end loop;
  if cardinality(v_lines) = 0 then
    -- Evidence over more than one line: read those lines together.
    v_lines := array[public._rg_norm(p_msg.raw_text)];
    v_idx := 1;
  end if;
  -- Look-alike letters from other scripts or direction overrides on the evidence lines: a person reads it.
  if exists (select 1 from unnest(v_raw) l where position(v_evidence in l) > 0 and l ~ public._rg_odd_text())
    or (not exists (select 1 from unnest(v_raw) l where position(v_evidence in l) > 0) and p_msg.raw_text ~ public._rg_odd_text()) then
    v_reasons := v_reasons || public._intake_reason('TEKS_TIDAK_WAJAR');
  end if;
  v_evidence := public._rg_norm(public._rg_strip_header(v_evidence));
  v_hits := array_to_string(v_lines, E'\n');

  -- Plans, estimates, cancellations and corrections anywhere on the line.
  if v_hits ~* public._rg_plan_words() then
    v_reasons := v_reasons || public._intake_reason('RENCANA_BUKAN_KEJADIAN', substring(v_hits from '(?i)(' || public._rg_plan_words() || ')'));
  else
    -- "ETA:" / "Rencana besok:" above a list: the lines below are plans too (until an empty line).
    for i in reverse (v_idx - 1) .. 1 loop
      exit when trim(v_all[i]) = '';
      if v_all[i] ~* public._rg_plan_words()
        and v_all[i] !~ '(^|[^0-9.,:/])([01]?[0-9]|2[0-3])[:.][0-5][0-9]([^0-9]|$)'
        and v_all[i] !~* (public._rg_event_words('ARV') || '|' || public._rg_event_words('AS') || '|' || public._rg_event_words('COMM')
          || '|' || public._rg_event_words('STOP_LOADING') || '|' || public._rg_event_words('CONTINUE_LOADING')
          || '|' || public._rg_event_words('COMP') || '|' || public._rg_event_words('FINAL_DRAFT') || '|' || public._rg_event_words('CSOF')) then
        v_reasons := v_reasons || public._intake_reason('RENCANA_BUKAN_KEJADIAN', 'di bawah judul: ' || left(trim(v_all[i]), 60));
        exit;
      end if;
    end loop;
  end if;

  -- Not happened yet / waiting. For a Stop Loading only before the stop words (there it may be the reason).
  foreach v_line in array v_lines loop
    v_scope := v_line;
    if v_type = 'STOP_LOADING' then
      v_pos := position(lower(coalesce(substring(v_line from '(?i)(' || public._rg_event_words('STOP_LOADING') || ')'), chr(1))) in lower(v_line));
      if v_pos > 0 then v_scope := left(v_line, v_pos - 1); end if;
    end if;
    if v_scope ~* public._rg_waiting_words() then
      v_reasons := v_reasons || public._intake_reason('BELUM_TERJADI', substring(v_scope from '(?i)(' || public._rg_waiting_words() || ')'));
      exit;
    end if;
  end loop;

  -- A question is not a report.
  foreach v_line in array v_lines loop
    if v_line ~ '\?\s*$' then
      v_reasons := v_reasons || public._intake_reason('KALIMAT_TANYA');
      exit;
    end if;
  end loop;

  -- The event itself must be written in the evidence.
  v_words := public._rg_event_words(v_type);
  if v_evidence !~* v_words then
    v_reasons := v_reasons || public._intake_reason('KATA_KEJADIAN_TIDAK_ADA', v_type);
  end if;
  if v_type = 'AS' and v_evidence ~* '\ylepas\s+sandar\y' and v_evidence !~* '\y(alongside|alongsite|along\s+side|all\s*fast)\y|\ya\s*/\s*s\y' then
    v_reasons := v_reasons || public._intake_reason('KATA_KEJADIAN_TIDAK_ADA', 'lepas sandar bukan A/S');
  end if;
  if v_type = 'CSOF' and v_evidence !~* '\ycsof\y|\ycast(ed)?\s*-?\s*of{1,2}\y|\yc\s*/\s*o\y' and v_hits !~* public._rg_jetty_word() then
    v_reasons := v_reasons || public._intake_reason('LEPAS_TANPA_JETTY');
  end if;

  -- The time must be written in the evidence, unambiguous ("7.30" without pagi/malam is not), not a range.
  if v_time ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]$' then
    v_code := public._rg_time_check(v_evidence, v_lines, v_time);
    if v_code is not null then v_reasons := v_reasons || public._intake_reason(v_code, v_time); end if;
  end if;

  -- Dates written on the line: two different ones, an unreadable one, or one the reading leaves out,
  -- mean the day is not certain.
  v_dates := public._rg_line_dates(v_hits);
  if cardinality(v_dates) = 0 then
    -- No date on the line itself: the nearest line above that has one is the day (as the reader does).
    for i in reverse (v_idx - 1) .. 1 loop
      v_dates := public._rg_line_dates(v_all[i]);
      exit when cardinality(v_dates) > 0;
    end loop;
  end if;
  if cardinality(v_dates) > 0 then
    if '?' = any(v_dates) or (select count(distinct d) from unnest(v_dates) d) > 1 then
      v_reasons := v_reasons || public._intake_reason('TANGGAL_TIDAK_PASTI', array_to_string(v_dates, ', '));
    elsif v_date is distinct from v_dates[1] then
      v_reasons := v_reasons || public._intake_reason('TANGGAL_TIDAK_PASTI', 'tertulis ' || v_dates[1] || ', bacaan ' || coalesce(v_date, '-'));
    end if;
  end if;

  -- An event time later than the moment the message was sent cannot have happened yet.
  if p_msg.sent_at is not null and v_time ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]$' then
    begin
      if ((coalesce(case when v_date ~ '^\d{4}-\d{2}-\d{2}$' then v_date::date end, (p_msg.sent_at at time zone 'Asia/Makassar')::date)
          + v_time::time) at time zone 'Asia/Makassar') > p_msg.sent_at + interval '5 minutes' then
        v_reasons := v_reasons || public._intake_reason('WAKTU_SESUDAH_PESAN', v_time);
      end if;
    exception when others then null;  -- an invalid date is refused later by _apply_extraction_item
    end;
  end if;

  -- A written date must be in the message; a day word without a date is never guessed.
  if v_date ~ '^\d{4}-\d{2}-\d{2}$' then
    v_d := substr(v_date, 9, 2)::integer;
    v_mo := substr(v_date, 6, 2)::integer;
    v_months := case v_mo
      when 1 then 'jan|januari|january' when 2 then 'feb|februari|february|pebruari' when 3 then 'mar|maret|march'
      when 4 then 'apr|april' when 5 then 'mei|may' when 6 then 'jun|juni|june' when 7 then 'jul|juli|july'
      when 8 then 'agu|agt|ags|agustus|aug|august' when 9 then 'sep|sept|september' when 10 then 'okt|oktober|oct|october'
      when 11 then 'nov|nopember|november' when 12 then 'des|desember|dec|december' end;
    if p_msg.raw_text !~* ('(^|[^0-9.])0?' || v_d || '([-/.])0?' || v_mo || '\2(' || substr(v_date, 1, 4) || '|' || substr(v_date, 3, 2) || ')([^0-9.]|$)')
      and p_msg.raw_text !~* ('(^|[^0-9])0?' || v_d || '\s+(' || v_months || ')\.?\s+' || substr(v_date, 1, 4) || '([^0-9]|$)') then
      v_reasons := v_reasons || public._intake_reason('TANGGAL_TIDAK_TERTULIS', v_date);
    end if;
  elsif v_date is null and v_hits ~* public._rg_relative_day() then
    v_reasons := v_reasons || public._intake_reason('TANGGAL_TIDAK_PASTI', substring(v_hits from '(?i)(' || public._rg_relative_day() || ')'));
  end if;

  -- An arrival: only at a jetty that is written, never a look-alike of a barge already at work.
  if v_type = 'ARV' then
    if v_hits ~* public._rg_not_a_jetty() then
      v_reasons := v_reasons || public._intake_reason('BUKAN_DI_JETTY', substring(v_hits from '(?i)(' || public._rg_not_a_jetty() || ')'));
    end if;
    if v_jetty is null then
      v_reasons := v_reasons || public._intake_reason('JETTY_TIDAK_DISEBUT');
    end if;
    if v_bg is not null and not exists (select 1 from public.activities where bg_norm = public.norm_name(v_bg) and status = 'ACTIVE') then
      v_key := public._barge_loose_key(v_bg);
      if v_key is not null and exists (
        select 1 from public.activities where status = 'ACTIVE' and public._barge_loose_key(bg_name) = v_key
      ) then
        v_reasons := v_reasons || public._intake_reason('NAMA_TONGKANG_MIRIP', v_bg);
      end if;
    end if;
  end if;

  -- A Stop Loading reason may not hide the stop words or a plan inside it.
  if v_type = 'STOP_LOADING' and v_reason is not null and v_reason ~* public._rg_plan_words() then
    v_reasons := v_reasons || public._intake_reason('RENCANA_BUKAN_KEJADIAN', 'alasan: ' || v_reason);
  end if;
  return v_reasons;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Every reading passes the guard first. The 0005 function is kept under another name.
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public._apply_extraction_item_unguarded(public.incoming_messages, timestamptz, integer, jsonb)') is null then
    alter function public._apply_extraction_item(public.incoming_messages, timestamptz, integer, jsonb)
      rename to _apply_extraction_item_unguarded;
  end if;
end $$;

create or replace function public._apply_extraction_item(
  p_msg public.incoming_messages, p_ref timestamptz, p_index integer, p_item jsonb
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_reasons jsonb := public._reading_guard(p_msg, p_item);
  v_bg text := nullif(trim(coalesce(p_item ->> 'bg', '')), '');
  v_cands uuid[] := '{}';
  v_review_id uuid;
begin
  if jsonb_array_length(v_reasons) = 0 then
    return public._apply_extraction_item_unguarded(p_msg, p_ref, p_index, p_item);
  end if;
  if v_bg is not null then
    select coalesce(array_agg(id), '{}') into v_cands from public.activities
    where bg_norm = public.norm_name(v_bg) and status = 'ACTIVE';
  end if;
  -- The guard only decides that a person looks first: the reader's own doubt is kept with it.
  if coalesce(p_item ->> 'confidence', '') <> 'high' then
    v_reasons := v_reasons || public._intake_reason('KEYAKINAN_RENDAH', p_item ->> 'note');
  end if;
  insert into public.review_tasks (message_id, activity_id, reasons, candidate_activity_ids, item_index, proposed_item)
  values (p_msg.id, case when cardinality(v_cands) = 1 then v_cands[1] end, v_reasons, v_cands, p_index, p_item)
  returning id into v_review_id;
  return jsonb_build_object('index', p_index, 'status', 'REVIEW', 'event_type', nullif(upper(trim(coalesce(p_item ->> 'event_type', ''))), ''),
    'reasons', v_reasons, 'review_task_id', v_review_id, 'activity_id', case when cardinality(v_cands) = 1 then v_cands[1] end);
end $$;

-- ---------------------------------------------------------------------------
-- 5. Devices: new devices start in shadow mode; automatic mode stays locked until allowed.
-- ---------------------------------------------------------------------------
create or replace function public.ingest_device_create(p_name text, p_apply_mode text default 'REVIEW_ONLY')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := public._ingest_require_admin();
  v_id uuid;
  v_code text := public._ingest_pairing_code();
  v_expires timestamptz := now() + interval '10 minutes';
begin
  if length(trim(coalesce(p_name, ''))) not between 1 and 80 then raise exception 'NAME_REQUIRED'; end if;
  if coalesce(p_apply_mode, '') not in ('AUTO', 'REVIEW_ONLY') then raise exception 'MODE_INVALID'; end if;
  if p_apply_mode = 'AUTO' and not public._device_auto_allowed() then raise exception 'AUTO_MODE_LOCKED'; end if;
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
  if p_apply_mode = 'AUTO' and not public._device_auto_allowed() then raise exception 'AUTO_MODE_LOCKED'; end if;
  update public.ingest_devices set apply_mode = p_apply_mode where id = p_device_id and status <> 'REVOKED';
  if not found then raise exception 'DEVICE_NOT_FOUND'; end if;
  insert into public.ingest_device_events (device_id, kind, detail, actor_id)
  values (p_device_id, 'MODE', jsonb_build_object('apply_mode', p_apply_mode), v_uid);
end $$;

-- ---------------------------------------------------------------------------
-- 6. Who may call what: the helpers are internal.
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    '_device_auto_allowed()',
    '_rg_plan_words()', '_rg_waiting_words()', '_rg_relative_day()', '_rg_not_a_jetty()', '_rg_jetty_word()',
    '_rg_event_words(text)', '_barge_loose_key(text)', '_rg_time_check(text, text[], text)', '_rg_line_dates(text)', '_rg_strip_header(text)', '_rg_norm(text)', '_rg_odd_text()',
    '_reading_guard(public.incoming_messages, jsonb)',
    '_apply_extraction_item(public.incoming_messages, timestamptz, integer, jsonb)',
    '_apply_extraction_item_unguarded(public.incoming_messages, timestamptz, integer, jsonb)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;
revoke execute on function public.ingest_device_create(text, text) from public, anon;
revoke execute on function public.ingest_device_set_mode(uuid, text) from public, anon;
grant execute on function public.ingest_device_create(text, text) to authenticated;
grant execute on function public.ingest_device_set_mode(uuid, text) to authenticated;

-- 7. Hardening (security audit Tahap 3, T3-05). Supabase gives every new table extra rights to anon and
--    authenticated by default. 0004 and 0005 took back read and write on these two tables, but TRUNCATE,
--    TRIGGER and REFERENCES were left. They cannot be used through the API today; take them back so the
--    row rules (RLS) are not the only barrier. SELECT for signed-in users (row rules decide) is kept.
revoke all on table public.berthing_sequences, public.ai_usage_daily from anon;
revoke truncate, trigger, references, insert, update, delete
  on table public.berthing_sequences, public.ai_usage_daily from authenticated;
-- The 0005 helper had no fixed search_path (it is only called by functions that set one; fixed anyway).
alter function public._intake_reason(text, text) set search_path = public;

-- ---------------------------------------------------------------------------
-- 8. The evidence trail is written only by the database functions (Tahap 3 final round, T3-10).
--    Signed-in users could insert rows straight into these tables. The app never does (it uses
--    submit_incoming_message and apply_message_extraction), but an operator calling the API could:
--      - store a message with any channel, device, send time or duplicate key (content_hash), e.g. plant
--        the key of a message that has not arrived yet so that the real one is dropped as a "duplicate";
--      - add reading records or message-to-activity links that look like evidence.
--    Reading stays as it is (row rules decide).
-- ---------------------------------------------------------------------------
revoke insert on table public.incoming_messages, public.ai_extractions, public.activity_message_links from authenticated, anon;

-- Message status: a person (the app) may only mark a message it could not read as FAILED. Every other
-- status change goes through apply_message_extraction, which runs as the function owner.
create or replace function public.protect_message_status() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') and new.processing_status is distinct from old.processing_status
    and not (new.processing_status = 'FAILED' and old.processing_result is null) then
    raise exception 'STATUS_PROTECTED' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.protect_message_status() from public, anon, authenticated;
drop trigger if exists protect_message_status on public.incoming_messages;
create trigger protect_message_status before update on public.incoming_messages
  for each row execute function public.protect_message_status();
