-- Rollback of 0012_guard_plan_words.sql: puts the 0008 plan word list back exactly. No other change.
begin;

create or replace function public._rg_plan_words() returns text language sql immutable set search_path = public as $$
  select '\y(eta|etb|etc|etd|estimasi|estimated|estimate|est|perkiraan|diperkirakan|kira-kira|rencana|direncanakan|plan|planning|planned|next|akan|will|nanti|target|kemungkinan|mungkin|prediksi|batal|dibatalkan|cancel|cancelled|canceled|koreksi|ralat|revisi|bukan)\y|\y(tidak|tdk|gak|ga|nggak|enggak)\s+jadi\y|\ye\.\s*t\.\s*[abcd](?![a-z])'
$$;
revoke execute on function public._rg_plan_words() from public, anon, authenticated;

commit;
