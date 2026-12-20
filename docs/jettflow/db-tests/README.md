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
and times, arrival away from the jetty, look-alike barge names). It also locks Android phones to
shadow mode (REVIEW_ONLY) until an administrator sets `app_settings.device_auto_mode` to
`{"allowed": true}`, and an arrival read from a phone always goes to the Review Queue.

On a fresh database with 0000–0007 applied (`harness.sql`, drizzle `0000`–`0003`, proposed `0004`–`0007`):

```sh
psql -v ON_ERROR_STOP=1 -d jf_test -f docs/jettflow/proposed-migrations/0008_reading_guard.sql
psql -v ON_ERROR_STOP=1 -d jf_test -f docs/jettflow/proposed-migrations/0008_reading_guard.sql   # re-run
psql -d jf_test -q -t -A -f docs/jettflow/db-tests/dbtest_guard.sql | grep -E '\|f\||^[0-9]+\|[0-9]+\|[0-9]+$'
bun docs/jettflow/db-tests/guard_corpus.ts jf_test   # PGHOST / PGPORT / PGUSER as needed
```

Expected last lines: `37|0|37` and `LULUS|149|0`.

- `guard_corpus.ts` replays the whole reader corpus (`src/test/fixtures/reader-cases.ts`). Every reading
  the reader is sure about must pass. 20 forged F-1 attacks and 49 forged "sure" versions of unsure
  readings must all be stopped.
- Rollback: `0008_reading_guard_down.sql` restores the 0007 functions and removes the setting. Run it
  twice to prove it re-runs. Data in activities, events, messages, reviews, sequences and devices is not
  changed by apply, re-apply or rollback.

With 0008 applied:

- `dbtest.sql` (80), `dbtest_review.sql` (23) and `parser_pipeline.ts` (71) still pass.
- `dbtest_intake.sql` and `dbtest_device.sql` were written for 0005–0007 and send hand-made readings the
  real reader never produces: a date not written in the message, a time later than the send time, an
  automatic phone. The guard now sends those to the Review Queue, which is the intended change
  (`dbtest_intake`: 32 of 59 pass, the 27 others are readings stopped by the guard; `dbtest_device` stops
  at its first step with `AUTO_MODE_LOCKED`). They still pass on 0007, and again after the 0008 rollback
  (59 and 49). Rewriting them with readings the real reader produces is an open item.
- 0008 section 7 also takes back table rights Supabase grants by default (TRUNCATE, TRIGGER, REFERENCES
  on `berthing_sequences` and `ai_usage_daily`) and fixes the search_path of the helper functions.
