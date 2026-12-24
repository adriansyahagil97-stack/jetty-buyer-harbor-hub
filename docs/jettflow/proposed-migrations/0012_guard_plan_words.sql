-- JETTYFLOW proposed migration 0012: database guard plan words aligned with the reader (Phase 4B, finding P4-3).
-- Applies after 0008 (works with or without 0009-0011). NOT applied to Preview or Production; tested on a
-- throw-away local database only.
--
-- Problem (P4-3): the reading guard of 0008 (_reading_guard) did not know schedule words. A forged "sure"
-- reading of "Schedule alongside 09:00", "Dijadwalkan sandar 09:00", "Expected arrival 10:00" or
-- "Jadwal ARV 08:00" passed the guard and could be recorded as an actual event (BR-O-05). The reader
-- (src/lib/intake/rules-reader.ts, PLAN_WORDS) was fixed in Phase 4; the database is the last check and
-- must know the same words.
--
-- Change (only _rg_plan_words() is replaced; no table, data, RLS policy, role or grant changes):
--   * new words: jadwal, dijadwalkan, terjadwal, schedule, scheduled, expected, expecting, proyeksi, projected;
--   * every plan word may carry the Indonesian ending "-nya" (rencananya, jadwalnya, perkiraannya, etanya);
--   * the list is the same, word for word, as PLAN_WORDS in the reader (checked by
--     src/test/guard-plan-words-parity.test.ts).
-- The guard uses this list in three places, all unchanged: the evidence lines, a plan heading above the
-- evidence, and a Stop Loading reason.
-- Rollback: 0012_guard_plan_words_down.sql (puts the 0008 list back unchanged).
-- Re-runnable: create or replace only. CREATE OR REPLACE keeps the existing grants of the function
-- (0008 revoked it from public, anon and authenticated); the revoke below only states that again.
begin;

create or replace function public._rg_plan_words() returns text language sql immutable set search_path = public as $$
  select '\y((eta|etb|etc|etd|estimasi|estimated|estimate|est|perkiraan|diperkirakan|kira-kira|rencana|direncanakan|plan|planning|planned|next|akan|will|nanti|target|kemungkinan|mungkin|prediksi|batal|dibatalkan|cancel|cancelled|canceled|koreksi|ralat|revisi|bukan|jadwal|dijadwalkan|terjadwal|schedule|scheduled|expected|expecting|proyeksi|projected)(nya)?)\y|\y(tidak|tdk|gak|ga|nggak|enggak)\s+jadi\y|\ye\.\s*t\.\s*[abcd](?![a-z])'
$$;
revoke execute on function public._rg_plan_words() from public, anon, authenticated;

commit;
