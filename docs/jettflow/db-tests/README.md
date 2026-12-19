# Database tests for migration 0004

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
