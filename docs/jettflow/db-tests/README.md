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
