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

| Suite                         | Expected                         |
| ----------------------------- | -------------------------------- |
| `dbtest.sql`                  | `80\|0\|80`                      |
| `dbtest_intake.sql`           | `59\|0\|59`                      |
| `dbtest_review.sql`           | `23\|0\|23`                      |
| `dbtest_device.sql`           | `55\|0\|55` (49 without 0008)    |
| `dbtest_guard.sql`            | `37\|0\|37`                      |
| `dbtest_guard_deep.sql`       | `49\|0\|49`                      |
| `guard_corpus.ts`             | `LULUS\|151\|0`                  |
| `parser_pipeline.ts`          | `71\|0\|71`                      |
| `stage2_e2e.ts` (local stack) | `128\|0\|128` (126 without 0008) |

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
