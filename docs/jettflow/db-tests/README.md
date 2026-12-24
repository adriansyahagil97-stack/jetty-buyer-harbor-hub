# Database tests for migrations 0004, 0005 and 0006

These tests run on a throw-away local PostgreSQL (16), never on the live backend.
`harness.sql` creates a minimal stand-in for Supabase (`auth.users`, `auth.uid()`, roles `anon`, `authenticated`, `service_role`).

```sh
createdb jf_test
psql -v ON_ERROR_STOP=1 -d jf_test -f docs/jettflow/db-tests/harness.sql
for f in 0000_jettyflow_foundation 0001_security_hardening_roles_and_activities \
         0002_first_admin_designated_email 0003_stage1_security_base; do
  psql -v ON_ERROR_STOP=1 -d jf_test -f drizzle/migrations/$f.sql
done
psql -v ON_ERROR_STOP=1 -d jf_test -f docs/jettflow/proposed-migrations/0004_daily_activity_module.sql
# run from the repository root: the test file loads the 0004b seed by relative path
psql -d jf_test -q -t -A -f docs/jettflow/db-tests/dbtest.sql | grep -E '\|f\||^[0-9]+\|[0-9]+\|[0-9]+$'
```

Expected last line: `80|0|80` (passed | failed | total). Any `|f|` line is a failing check.

## Message intake (proposed migration 0005)

Build the database as above, then also apply 0005 and run the intake tests (all test data is marked `UJI`):

```sh
psql -v ON_ERROR_STOP=1 -d jf_test -f docs/jettflow/proposed-migrations/0005_message_intake.sql
psql -d jf_test -q -t -A -f docs/jettflow/db-tests/dbtest_intake.sql | grep -E '\|f\||^[0-9]+\|[0-9]+\|[0-9]+$'
```

Expected last line: `59|0|59`. Use a fresh database for each test file (`dbtest.sql` also passes with 0005
applied: `80|0|80`). Applying 0005 a second time must not fail.

## Review Queue decisions (proposed migration 0006)

On a fresh database with 0000–0005 applied, apply 0006 and run:

```sh
psql -v ON_ERROR_STOP=1 -d jf_test -f docs/jettflow/proposed-migrations/0006_review_decisions.sql
psql -d jf_test -q -t -A -f docs/jettflow/db-tests/dbtest_review.sql | grep -E '\|f\||^[0-9]+\|[0-9]+\|[0-9]+$'
```

Expected last line: `23|0|23`. With 0006 applied, `dbtest_intake.sql` (59) and `dbtest.sql` (80) still pass.

## Android receiver devices (proposed migration 0007)

On a fresh database with 0000–0006 applied, apply 0007 (twice, to prove it re-runs) and run:

```sh
psql -v ON_ERROR_STOP=1 -d jf_test -f docs/jettflow/proposed-migrations/0007_android_receiver.sql
psql -v ON_ERROR_STOP=1 -d jf_test -f docs/jettflow/proposed-migrations/0007_android_receiver.sql
psql -d jf_test -q -t -A -f docs/jettflow/db-tests/dbtest_device.sql | grep -E '\|f\||^[0-9]+\|[0-9]+\|[0-9]+$'
```

Expected last line: `49|0|49`. These checks cover:

- private chats and other groups are never stored;
- signatures, stale requests and replays are refused;
- the [UJI]-only rule and group id pinning;
- shadow mode, cut messages, the heartbeat whitelist, revocation and deletion of test data.

With 0007 applied, `dbtest.sql` (80), `dbtest_intake.sql` (59) and `dbtest_review.sql` (23) still pass.

## Parser + database integration (Tahap 1)

Runs every [UJI] test message through the real app code (`runIntake`, rule reader, look-alike barge
guard) against a fresh database with 0004 and 0005, then checks the stored data and the Daily Activity
Report. Run from the repository root:

```sh
bun docs/jettflow/db-tests/parser_pipeline.ts jf_test   # PGHOST / PGPORT / PGUSER as needed
```

Expected last line: `71|0|71`. The database must be fresh (the script adds buyers, jetties, an admin
user and the 0004b December seed itself). Never run it against the live backend.

## End-to-end ingestion, review, report and security (Tahap 2)

`stage2_e2e.ts` sends [UJI] messages through the real ingest paths and checks the stored data, the Review
Queue, the Daily Activity Report and the security rules. Results: `docs/jettflow/tahap-2-end-to-end-validation.md`.
It refuses non-local addresses. Never point it at Preview or production.

Throw-away local stack (all local, all test-only):

1. **PostgreSQL** with a fresh database: `harness.sql`, then drizzle `0000`–`0003`, then proposed `0004`–`0007`, then a login role for PostgREST:
   `create role authenticator login noinherit password '<local only>'; grant anon, authenticated to authenticator;`
2. **PostgREST 12** (static binary from its GitHub release).
   - Config: `db-uri` pointing at that database as `authenticator`, `db-schemas = "public"`, `db-anon-role = "anon"`, `server-port = 54330`.
   - `jwt-secret` is a random local secret kept in a file, mode 600, never committed.
3. **Gateway:** `PGRST=http://127.0.0.1:54330 bun docs/jettflow/db-tests/stage2_gateway.ts`.
   - Serves `/rest/v1/*` on 127.0.0.1:54321, like Supabase.
   - `/__down` and `/__up` switch it off and on for the database-down test.
4. **The app's own Worker build** against the gateway:
   ```sh
   VITE_SUPABASE_URL=http://127.0.0.1:54321 VITE_SUPABASE_PUBLISHABLE_KEY=<local anon JWT> bun run build
   cd .output/server && npx wrangler@4 dev --config wrangler.json --local --port 8787 --ip 127.0.0.1
   ```
   Rebuild normally (`bun run build`) afterwards, before any other check.
5. Run, from the repository root:
   ```sh
   JF_JWT_SECRET_FILE=<secret file> bun docs/jettflow/db-tests/stage2_e2e.ts <database> [evidence.json]
   ```
   Expected last line: `126|0|126`.
   - The database must be fresh: drop and recreate it, then reload PostgREST (`SIGUSR1`).
   - The optional evidence file holds the IDs, events, reviews, reports and before/after counts.

`harness.sql` mirrors Supabase's `auth.uid()`: it reads `request.jwt.claim.sub` and also
`request.jwt.claims` (what PostgREST 12 sets). The older suites above still pass with it.

## Reading guard (proposed migration 0008, finding F-1)

0008 makes the database check every reading itself before it writes an event. Readings sent by a
caller can no longer skip the rule reader (plans, ETA, waiting, questions, missing or unclear dates
and times, arrival away from the jetty, look-alike barge names). Hidden characters and look-alike forms
cannot hide a plan word (zero-width characters are removed and full-width forms folded on a working
copy; Greek/Cyrillic look-alikes and direction overrides send the reading to review). Android phones
are locked to shadow mode (REVIEW_ONLY) until an administrator sets `app_settings.device_auto_mode` to
`{"allowed": true}`, and an arrival read from a phone always goes to the Review Queue. Messages, reading
records and evidence links can only be written by the database functions, and a person can only mark an
unread message FAILED.

On a fresh database with 0000–0007 applied (`harness.sql`, drizzle `0000`–`0003`, proposed `0004`–`0007`):

```sh
psql -v ON_ERROR_STOP=1 -d jf_test -f docs/jettflow/proposed-migrations/0008_reading_guard.sql
psql -v ON_ERROR_STOP=1 -d jf_test -f docs/jettflow/proposed-migrations/0008_reading_guard.sql   # re-run
psql -d jf_test -q -t -A -f docs/jettflow/db-tests/dbtest_guard.sql | grep -E '\|f\||^[0-9]+\|[0-9]+\|[0-9]+$'
bun docs/jettflow/db-tests/guard_corpus.ts jf_test   # PGHOST / PGPORT / PGUSER as needed
```

Each suite needs its own fresh database. Expected last lines with 0000–0008:

| Suite                                                 | Expected                                                   |
| ----------------------------------------------------- | ---------------------------------------------------------- |
| `dbtest.sql`                                          | `80\|0\|80`                                                |
| `dbtest_intake.sql`                                   | `59\|0\|59`                                                |
| `dbtest_review.sql`                                   | `23\|0\|23`                                                |
| `dbtest_device.sql`                                   | `55\|0\|55` (49 without 0008)                              |
| `dbtest_guard.sql`                                    | `37\|0\|37`                                                |
| `dbtest_guard_deep.sql`                               | `49\|0\|49`                                                |
| `dbtest_guard_plan_words.sql` (0012)                  | `30\|0\|30` (13\|17\|30 on a database without 0012)        |
| `dbtest_hci_ids.sql` (rule P4-4 / BR-T-11)            | `25\|0\|25` with 0013 + 0014 (21\|4\|25 without 0014)      |
| `dbtest_hci_chronology.sql` (0013, 0014, BR-T-12..14) | `132\|0\|132` with 0013 + 0014 (110\|22\|132 without 0014) |
| `dbtest_hci_concurrency.sh` (0013, two sessions)      | `9\|0\|9` (after `dbtest_hci_chronology.sql`)              |
| `guard_corpus.ts`                                     | `LULUS\|151\|0`                                            |
| `parser_pipeline.ts`                                  | `71\|0\|71`                                                |
| `stage2_e2e.ts` (local stack)                         | `140\|0\|140` (0000–0010, 0012, 0013); 141 with 0011       |
| `phase4_corpus_e2e.ts` (local stack, fresh database)  | `80\|0\|80` (0000–0010 and 0000–0011, with 0013 + 0014)    |

- `guard_corpus.ts` replays the whole reader corpus (`src/test/fixtures/reader-cases.ts`). Every reading
  the reader is sure about must pass. 20 forged F-1 attacks and every forged "sure" version of an unsure
  reading must be stopped.
- `dbtest_guard_deep.sql` (final audit round) covers:
  - each item of a message with several events checked on its own;
  - aliases and odd time/date formats;
  - duplicates, and a retry after a stopped forgery;
  - forged message metadata (direct inserts, planted duplicate keys, status edits);
  - hidden and look-alike characters;
  - every phone message going to review while locked, and who may change the mode.
- `dbtest_intake.sql` and `dbtest_device.sql` pass on 0007 and on 0008:
  - Their readings look like what the reader produces: no date unless written, event times before the
    send time.
  - Where 0008 changes the outcome on purpose, the suite checks the 0008 result. Examples: a new phone
    starts REVIEW_ONLY; a phone ARV is approved by a reviewer; locking again stops AUTO phones.
  - The automatic phone path is unlocked only inside the throw-away test database. `stage2_e2e.ts`
    does the same through the API.
- Rollback: `0008_reading_guard_down.sql`, run twice to prove it re-runs:
  - restores the 0007 functions (devices default to AUTO again, F-1 is open again), the table rights
    and the helper settings;
  - removes the setting, the trigger and every 0008 function.
  - With the table rights set as on Preview, the rights after rollback equal those before 0008.
    (`harness.sql` grants more by default, so on the bare harness the two Supabase-default tables end
    with fewer rights than they started with.)
  - Data in activities, events, messages, reviews, sequences and devices is not changed by apply,
    re-apply or rollback.

## Migration 0009: Review Queue readable by admin and coordinator only

`0009_review_tasks_reviewer_read.sql` replaces the SELECT policy "review read" on `review_tasks`:
`has_any_role` (every role) becomes `is_reviewer` (admin, coordinator). If any other permissive
SELECT/ALL policy is on the table, the migration stops and changes nothing.

On a fresh database with 0000–0008 applied:

```sh
psql -v ON_ERROR_STOP=1 -d jf_test -f docs/jettflow/proposed-migrations/0009_review_tasks_reviewer_read.sql
psql -v ON_ERROR_STOP=1 -d jf_test -f docs/jettflow/proposed-migrations/0009_review_tasks_reviewer_read.sql   # re-run
psql -d jf_test -q -t -A -f docs/jettflow/db-tests/dbtest_review_rls.sql | grep -E '\|f\||^[0-9]+\|[0-9]+\|[0-9]+$'
```

- Expected: `31|0|31`. Without 0009, the same file shows `19|12|31`, which is the finding.
- With 0009, every suite in the table above still gives its expected line.
- `dbtest_intake`, `dbtest_review`, `dbtest_guard` and `dbtest_guard_deep` check stored review tasks
  while signed in as an Activity Creator. Since 0009 that user rightly sees none, so those checks read
  through the test-only owner view `t.review_tasks_all()`. They pass the same with and without 0009.
- Rollback: `0009_review_tasks_reviewer_read_down.sql` restores the exact 0000 policy set, which
  reopens the finding.

## Migration 0010: review details hidden from Staff and Activity Creators (finding R-1)

`incoming_messages.processing_result` records, per item, the review task id, the review reasons, the
proposed time and the candidate activity. Every role could read it, and `apply_message_extraction`
returned it to any operator who asked about an already processed message.

`0010_message_result_privacy.sql` (requires 0005–0009):

- Adds `processing_outcome`: the same result without review details. A trigger keeps it in sync;
  `processing_result` itself is never changed.
- Column grants: signed-in users may read every column except `processing_result`. RLS policies are
  unchanged. Anonymous users still read nothing.
- `get_message_processing_result(id)`: the full result, for Administrator and Coordinator only.
- `apply_message_extraction` answers non-reviewers without review details. The original function is
  kept as `_apply_message_extraction_core` and nobody can call it directly.
- It stops with `R1_REQUIRES_0009` when 0009 is not in place, and with another `R1_…` error when its
  own result is off: protected column readable, any column grant for anon, a readable column missing for
  authenticated, core callable, wrapper or trigger missing, `processing_outcome` out of sync.
- If 0005 is ever re-applied, re-apply 0008, 0009 and 0010 after it. 0010 then takes the re-applied
  function as the new core (it does not keep the old one).

```sh
psql -v ON_ERROR_STOP=1 -d jf_test -f docs/jettflow/proposed-migrations/0010_message_result_privacy.sql   # twice
psql -d jf_test -q -t -A -f docs/jettflow/db-tests/dbtest_message_privacy.sql | grep -E '\|f\||^[0-9]+\|[0-9]+\|[0-9]+$'
```

- Expected: `45|0|45`. With 0009 but without 0010 the same file shows `12|21|33`: 21 checks fail, which is
  the finding, and 12 cannot run because `processing_outcome` does not exist yet.
- Since 0010 an operator's answer no longer carries review details. The suites that check what the
  database stored read it through the test-only owner view `t.full(...)` (VOLATILE, so it sees rows
  written by the same statement). `dbtest_intake` now needs 0010 (one check reads `processing_outcome`).
- `stage2_e2e.ts` reads review reasons from the stored row and checks that the answer to an Activity
  Creator has none: expected `140|0|140`.
- Rollback: `0010_message_result_privacy_down.sql`. It restores the functions (body and grants), table
  and column grants, policies and triggers of 0009 exactly; `processing_outcome` stays as an unused
  column. It reopens the finding.
- Preview runs PostgreSQL 17. All suites above, the API checks and `stage2_e2e.ts` give the same results
  on PostgreSQL 16 and 17.12 (local 17.12 binaries from the `@embedded-postgres/linux-x64` npm package).
- The app reads `processing_outcome` (Pesan Masuk). Deploy the app change and 0010 together: the old
  app asks for `processing_result` and gets "permission denied" once 0010 is applied.

## Migration 0013: time rule, HCI & IDS chronology, AUTO replaced by the reported time (P4-4, P4-4a)

`0013_hci_ids_chronology.sql` (needs 0008 and 0010; works with or without 0011 and 0012). Owner decisions
23-12-2026 and 24-12-2026; business rules BR-T-11, BR-T-12, BR-T-13.

- **Time rule.** Every event time from ARV to CSOF is stored on a 5-minute step (WITA; UTC+8 has the same
  steps). A/S is rounded **up** (21:54 → 21:55, 21:56 → 22:00); every other event to the **nearest** step
  (21:52 → 21:50, 21:53 → 21:55). Seconds are dropped first. Function `_jf_round_time(type, time)`, used by
  `create_activity`, `correct_activity`, `add_activity_event`, `update_activity_event`, message intake and
  Review, plus a trigger (`activity_events_round_time`) for any other writer. The time as typed or as
  written in the message is kept in the new column `activity_events.source_occurred_at`; the message itself
  is never changed. Older rows keep their time until it is edited.
- **Chronology.** HCI & IDS is recorded only when A/S is already recorded, later than A/S, and before COMM.
  Errors: `HCI_IDS_SEBELUM_AS`, `HCI_IDS_SESUDAH_COMM`; an AUTO HCI & IDS / COMM must equal A/S + 5 / + 10
  (`AUTO_TIDAK_SESUAI_AS`). Checked inside the functions and again at commit by a deferred constraint
  trigger (`activity_events_hci_chronology`).
- **AUTO replaced by the report.** A message or an approved Review that reports HCI & IDS or COMM while the
  AUTO one exists updates the **same row** (no second row): time = rounded report, source AI, message
  linked, audit row `AUTO hh:mm -> AI hh:mm`. Under 0013 alone a report equal to the AUTO time changed no
  time and was noted as a duplicate; **0014 changes that** (see below). A second, different report after
  that goes to Review.
- **A/S correction.** The new A/S is rounded up, AUTO HCI & IDS / COMM follow (+ 5 / + 10), manual and
  reported ones are not moved. The correction is allowed while the final order A/S → HCI & IDS → COMM is
  valid; otherwise it is refused as a whole (`AS_KOREKSI_KONFLIK`, detail lists the events and their
  source) and nothing changes. A message that reports a different A/S still goes to Review.
- Message intake records ARV and A/S readings first; a refusal goes to Review with its own reason. The
  answer of every item carries `occurred_at` (stored), `reported_at` (as written) and, when an AUTO time
  was replaced, `replaced_auto_at`; 0013 adds the last two to the 0010 list shown to non-reviewers.

```sh
psql -v ON_ERROR_STOP=1 -d jf_test -f docs/jettflow/proposed-migrations/0013_hci_ids_chronology.sql
psql -v ON_ERROR_STOP=1 -d jf_test -f docs/jettflow/proposed-migrations/0013_hci_ids_chronology.sql   # re-run
psql -d jf_test -q -t -A -f docs/jettflow/db-tests/dbtest_hci_chronology.sql | grep -E '\|f\||^[0-9]+\|[0-9]+\|[0-9]+$'
bash docs/jettflow/db-tests/dbtest_hci_concurrency.sh jf_test   # PGHOST / PGPORT / PGUSER as needed
```

- `dbtest_hci_chronology.sql` groups: R (rounding, day/month/year change, server time zones), AU (AUTO and
  the reported time), K (A/S correction), A (guard), D (intake and Review), E (audit, permissions, direct
  writes, midnight, global checks). It prints three `ERROR` lines on purpose (E34, E34b, E34c): direct
  writes by the table owner that the trigger refuses at commit. The checks after them confirm nothing was
  stored.
- `dbtest_hci_concurrency.sh`: two adds at once (one recorded, the other waits and gets `EVENT_EXISTS`), an
  A/S correction during an add, and two messages reporting a different COMM at once (one replaces the AUTO
  row, the other goes to Review; one COMM row).
- `dbtest.sql`: two checks changed with 0013. Before, correcting A/S to 17:20 with a hand-edited COMM 17:15
  was accepted and left COMM before A/S. Now the correction is refused and nothing changes.
- `dbtest_hci_ids.sql`: 5a/5b changed and 5d/5e added, because rounding makes "08:37 HCI" equal to the
  AUTO 08:35 (a duplicate, not a conflict). The comment in the file explains it.
- Rollback: `0013_hci_ids_chronology_down.sql` puts back the exact function bodies from before 0013 and
  removes both triggers, the new functions and the column `source_occurred_at`. Times already rounded stay
  rounded; the reported times are lost. Checked with a snapshot of functions, policies, RLS, grants,
  triggers, columns and a fingerprint of every table: before = after up ×2 then down ×2, and up again
  gives the same catalog as the first up.
- Re-running 0004, 0005, 0008 or 0010 after 0013 puts their old function bodies back. Run 0013 again after
  them. Checked: after re-running 0010 only the `reported_at` shown to non-reviewers is missing (fail-closed,
  `dbtest_message_privacy.sql` 44|1); after 0013 again it is 45|0.

## Migration 0014: a WhatsApp report locks the AUTO event (owner decision 24-12-2026, BR-T-14)

Applied to Preview `zlwlfngsjnwqhcwslggn` on 24-12-2026 (report `docs/reports/JETTYFLOW-PREVIEW-RELEASE-0014-0015.md`).

`0014_lock_confirmed_auto.sql` (needs 0013). It redefines one function, `_record_reported_event`, with the
same signature and the same grants (none for app users).

- An explicit report of HCI & IDS or COMM (a reading of a message, or a reading approved in Review) on an
  AUTO row now always turns that row into an actual event: source AI, message linked, reported time kept,
  audit row `AUTO hh:mm -> AI hh:mm`, also when the time is the same (outcome `CONFIRMED_AUTO`, item status
  `APPLIED`; a different time is still `REPLACED_AUTO`). `update_activity_event` only recalculates rows
  that are still AUTO, so a confirmed event is no longer moved by an A/S correction; if the corrected A/S
  would break the order against it, the correction is refused (`AS_KOREKSI_KONFLIK`).
- Not a confirmation: the same time typed in the form (still `EVENT_EXISTS` / unchanged AUTO), a message
  about another event, a doubtful reading until it is approved in Review.
- The same report again is `DUPLICATE`; a different one after the confirmation goes to Review (KONFLIK).
- A row noted by a message under 0013 alone (still AUTO, `message_id` set): a report with another time is
  refused as `EVENT_EXISTS` and goes to Review. On Preview there were 0 such rows on 24-12-2026.
- Tests changed with 0014 (the old "same time = DUPLICATE, stays AUTO" rule): `dbtest_intake.sql` (COMM
  equal to the calculated one), `dbtest_hci_ids.sql` 2a, 4a, 7a (7a now uses an unconfirmed activity;
  7c/7d added), `dbtest_hci_chronology.sql` AU2, AU2b, AU3, AU9, AU12–AU14, K5/K6 (split into K5–K5c on
  the confirmed activity and K6–K6c on a new one with only COMM confirmed), A4, D22, and
  `phase4_corpus_e2e.ts` D4 (D4b added). New groups in `dbtest_hci_chronology.sql`: **L** (confirmation at
  the same time, A/S correction after it, unconfirmed AUTO still recalculated, contradicting report, typed
  time is not a confirmation, Review approval, midnight / date change) and **B** (owner example: A/S
  21:51 → 21:55 and HCI & IDS 21:52 → 21:50 go to Review, as a separate message and in one message).
- Rollback: `0014_lock_confirmed_auto_down.sql` puts back the exact 0013 body (md5 of the definition
  `85f649dc…`, the same as on Preview). Rows already confirmed stay AI. Checked with the snapshot of
  functions, policies, RLS, grants, triggers, columns and table fingerprints on a database with test data:
  before = after up ×2 then down ×2; up again = the first up.

```sh
psql -v ON_ERROR_STOP=1 -d jf_test -f docs/jettflow/proposed-migrations/0014_lock_confirmed_auto.sql
psql -v ON_ERROR_STOP=1 -d jf_test -f docs/jettflow/proposed-migrations/0014_lock_confirmed_auto.sql   # re-run
```

## Migration 0015: a message with a chronology conflict is reviewed whole (owner decision 24-12-2026, BR-T-15)

Applied to Preview `zlwlfngsjnwqhcwslggn` on 24-12-2026, after 0014 (same report).

`0015_atomic_message_review.sql` (needs 0013; works with or without 0014). Additive: one nullable column
`review_tasks.review_group`, one index, one trigger, two new functions, two functions redefined with the same
signatures and grants.

- **Hold.** When a message has more than one reading and one of them hits a chronology conflict after the
  time rule (`HCI_IDS_SEBELUM_AS`, `HCI_IDS_SESUDAH_COMM`, `AS_KOREKSI_KONFLIK`, `AUTO_TIDAK_SESUAI_AS`,
  `WAKTU_SEBELUM_ARV`), `_apply_message_extraction_core` undoes everything it did for that message and puts
  **every** reading in Review under one `review_group`. Readings without a conflict get the reason
  `PESAN_DITAHAN_UTUH` with what they would have recorded. The message is `NEEDS_REVIEW`, the summary says
  `held_whole: true`, the original text is untouched, nothing is APPLIED.
- **Scope.** A message with a single reading, or whose doubtful readings have other reasons (no barge, plan
  words, unknown company…), behaves exactly as before (per reading).
- **Decision.** `resolve_message_review(message_id, decisions, note)` — admin/coordinator only. Every open
  reading of the group must get APPROVE / EDIT / REJECT in one call; a note of 3+ characters if any EDIT or
  REJECT. Approved readings are applied in event order (ARV, A/S, HCI & IDS, COMM, other) with the same rules
  as everywhere; if one of them is refused, **nothing** of the message is recorded and the reason is shown.
  An arrival approved in the same message gives its activity to the other readings. A reading already
  recorded meanwhile is `DUPLICATE`, never a second event. One audit row (`review_groups`, `RESOLVE`) holds
  the decisions, the note and the results, next to the usual audit rows of each task and event.
- **Guard.** `resolve_review_task` refuses a grouped reading (`REVIEW_PESAN_UTUH`); a trigger refuses any
  change of a grouped row outside `resolve_message_review` (layer 2 under the table grants: app users have no
  write grant on `review_tasks` since 0006). RLS policies unchanged.
- **App.** The Review Queue shows a held message as one card "Pesan utuh" (original message, every reading
  with its reason, Setujui / Ubah / Tolak per line, one note, one save). It reads `review_tasks` with `*`, so
  it works before 0015 is applied (no `review_group`: single cards as before).
- Tests: `dbtest_atomic_review.sql` (52), `dbtest_atomic_concurrency.sh` (5: two coordinators decide the same
  message at once; the second waits and is refused with `REVIEW_ALREADY_DECIDED`). `dbtest_hci_chronology.sql`
  B3 now expects the whole message held when `resolve_message_review` exists, the old per-reading result
  otherwise. Every other suite passes unchanged with 0015, with and without 0014 (without 0014 only the
  known 0014 checks fail, the same count as before 0015).
- Rollback: `0015_atomic_message_review_down.sql` puts back the exact 0013 bodies of `resolve_review_task`
  and `_apply_message_extraction_core` (md5 equal to Preview), drops the new trigger, functions, index and
  column. Decided rows and audit rows stay. Checked with the snapshot on a database with test data: before =
  after up ×2 then down ×2; up again = the first up.

```sh
psql -v ON_ERROR_STOP=1 -d jf_test -f docs/jettflow/proposed-migrations/0015_atomic_message_review.sql
psql -v ON_ERROR_STOP=1 -d jf_test -f docs/jettflow/proposed-migrations/0015_atomic_message_review.sql   # re-run
psql -v ON_ERROR_STOP=1 -d jf_test -f docs/jettflow/db-tests/dbtest_atomic_review.sql
bash docs/jettflow/db-tests/dbtest_atomic_concurrency.sh jf_test
```

## Migration 0016: Users & Permissions (owner decision 24-12-2026, option B)

**Not applied** to Preview or Production. Applying it needs the owner's approval.

`0016_user_role_admin.sql` (independent of 0011–0015). No row changed, RLS policies unchanged.

- **Functions (Administrator only, else `FORBIDDEN`).** `admin_list_users()` (accounts, roles, email
  confirmed, sign-in times), `admin_set_user_role(user, role, grant, reason)` and `admin_role_history(limit)`.
  All `SECURITY DEFINER` with `search_path = public`; `anon` cannot execute them.
- **Rules in `admin_set_user_role`.** Only `coordinator`, `activity_creator`, `staff` (`admin` or anything
  else: `ROLE_NOT_ALLOWED`); reason 3–300 characters after trim (`REASON_REQUIRED` / `REASON_TOO_LONG`);
  unknown account `USER_NOT_FOUND`; a role is only *given* to a confirmed email (`USER_NOT_CONFIRMED`),
  taking away works always. One change at a time per account (advisory lock). Same state again: no change, no
  audit row.
- **Audit.** One row `user_roles` / `ROLE_GRANT` or `ROLE_REVOKE`: `actor_id` (who), `row_id` (whom),
  `old_data.roles` (before), `new_data.roles` (after), `new_data.role`, `new_data.reason`, `created_at`
  (`clock_timestamp()`), next to the usual `INSERT` / `DELETE` row of `audit_user_roles` with the same actor.
- **Direct writes off.** `INSERT` / `UPDATE` / `DELETE` on `user_roles` revoked from `anon` and
  `authenticated`: the table API cannot skip the rules (before, an Administrator could insert any role,
  `admin` included, directly). `SELECT` and the RLS policies stay (own rows; Administrator all).
- **Last Administrator.** `protect_last_admin` (0000) refuses the DELETE; new trigger
  `protect_last_admin_update` refuses an UPDATE that moves or changes the last admin row. Both act for the
  database owner too.
- Tests:
  - `dbtest_user_roles.sql` (67 checks). On a database without 0016: 9 pass, 41 fail (the control).
  - `dbtest_user_roles_concurrency.sh` (7 checks, run 3 times): two Administrators give the same role at
    once, and then two different roles at once.
  - Every other suite gives the same result with and without 0016. `dbtest_group_identity.sql` is 6|8 in both
    cases, because 0011 is not applied.
- Rollback: `0016_user_role_admin_down.sql` drops the four functions and the trigger, and gives back
  `INSERT` / `DELETE` to `authenticated`. It was checked with the catalog snapshot: before = after up ×2, then
  down ×2; up again gives the same catalog as the first up. Roles and audit rows stay.

```sh
psql -v ON_ERROR_STOP=1 -d jf_test -f docs/jettflow/proposed-migrations/0016_user_role_admin.sql
psql -v ON_ERROR_STOP=1 -d jf_test -f docs/jettflow/proposed-migrations/0016_user_role_admin.sql   # re-run
psql -d jf_test -q -t -A -f docs/jettflow/db-tests/dbtest_user_roles.sql | tail -2
bash docs/jettflow/db-tests/dbtest_user_roles_concurrency.sh jf_test
```

`harness.sql`: `auth.users` gained `created_at` and `last_sign_in_at`, which Supabase also has.

## 0017 — Audit of role changes for Administrators only; profile e-mail hidden from the API

Migration: `proposed-migrations/0017_audit_profile_least_privilege.sql` (rollback `…_down.sql`). Not applied
to Preview or Production.

- **Audit.** The policy "audit read" (Administrator + Coordinator, every table) is split in two:
  - "audit read operational": Coordinator and Administrator, every table except `user_roles`;
  - "audit read admin": Administrator, every table.
  The Coordinator keeps the operational change log (activities, events, reviews, settings) and no longer sees
  `ROLE_GRANT`, `ROLE_REVOKE` or the `INSERT` / `DELETE` rows of `user_roles`, whatever the filter.
- **Profiles.** The table-wide `SELECT` grant is replaced by a column grant on `id`, `full_name`, `created_at`.
  Any query that names `email`, filters or sorts on it, or asks for `*` is refused (permission denied).
  "profiles read" changes from "own row or any role" to "own row, or Coordinator / Administrator":
  Activity Creator and Staff see only their own row. The Administrator still sees addresses through
  `admin_list_users()` and `admin_role_history()` (0016, security definer). Sign-up (`handle_new_user`,
  security definer) still stores the address.
- **Release order.** The app must stop asking `profiles.email` before 0017 is applied: an older app that asks
  it gets "Data akun gagal dimuat" (checked). The new app works on databases with and without 0017.
- Tests:
  - `dbtest_least_privilege.sql` (74 checks): scenarios A1–A6, E1, E2, E6, E7 and extra checks. On a
    database without 0017: 24 pass, 50 fail (the control).
  - Every other suite gives the same result with and without 0017; concurrency scripts as well.
- Rollback: `0017_…_down.sql` brings back "audit read", the table-wide `SELECT` on profiles and the old
  "profiles read". It was checked with the catalog snapshot plus table and column privileges and the exact
  policy text: before = after up ×2, then down ×2; up again gives the same result as the first up.

```sh
psql -v ON_ERROR_STOP=1 -d jf_test -f docs/jettflow/proposed-migrations/0017_audit_profile_least_privilege.sql
psql -v ON_ERROR_STOP=1 -d jf_test -f docs/jettflow/proposed-migrations/0017_audit_profile_least_privilege.sql   # re-run
psql -d jf_test -q -t -A -f docs/jettflow/db-tests/dbtest_least_privilege.sql | tail -1
```
