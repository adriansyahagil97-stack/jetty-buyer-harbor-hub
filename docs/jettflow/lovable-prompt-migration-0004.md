# Prompt for Lovable — apply migration 0004 (Daily Activity module)

AGENTS.md says Lovable owns the database. Paste the block below into Lovable. Apply **before** deploying the new frontend code,
because the activity list reads the new columns `reason` and `gunung`.

```text
Please apply the additive database migration saved in docs/jettflow/proposed-migrations/0004_daily_activity_module.sql
to this project's backend, exactly as written. It must not drop or rewrite any existing data.

Before applying, run this read-only query and show me the result:
  select b.code, max(a.berthing_sequence) as highest_berthing_sequence
  from public.activities a join public.buyers b on b.id = a.buyer_id
  where a.berthing_month = 12 group by b.code;
Also confirm that public.buyers has rows with code 'BBA' and 'BC'.

After 0004 succeeds, and only if the query above shows no December 2026 sequence higher than BBA 27 / BC 3,
apply docs/jettflow/proposed-migrations/0004b_seed_december_2026_berthing.sql (it seeds the berthing counter so the
next numbers are BBA-12-28 and BC-12-04). If the query shows higher numbers, do not seed; tell me the numbers instead.

Finally regenerate src/integrations/supabase/types.ts and confirm these exist: tables public.berthing_sequences,
columns activity_events.reason, activity_events.gunung, activities.berthing_year, and functions add_activity_event,
update_activity_event, delete_activity_event, set_activity_status, correct_activity.
Do not create, change or delete any user account or any row other than the seed row(s) above.
```
