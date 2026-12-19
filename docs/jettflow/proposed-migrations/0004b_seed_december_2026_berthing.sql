-- JETTYFLOW 0004b — seed the berthing counter with the latest known December 2026 numbers (PROPOSED).
-- Run once, after 0004 and after checking the live activities table (see the check query below).
-- BBA: BBA-12-27   BC: BC-12-03   ->  the next numbers handed out are BBA-12-28 and BC-12-04.
--
-- Check first (read-only): the highest berthing number already stored per company in December 2026.
--   select b.code, max(a.berthing_sequence) from public.activities a join public.buyers b on b.id = a.buyer_id
--   where a.berthing_month = 12 group by b.code;
insert into public.berthing_sequences (buyer_id, year, month, last_number)
select id, 2026, 12, case code when 'BBA' then 27 when 'BC' then 3 end
from public.buyers where code in ('BBA', 'BC')
on conflict (buyer_id, year, month) do update
  set last_number = greatest(public.berthing_sequences.last_number, excluded.last_number);
