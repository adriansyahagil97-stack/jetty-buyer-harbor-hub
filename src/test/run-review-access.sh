#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
work=$(mktemp -d /tmp/jettyflow-review-XXXXXX)
chown nobody "$work"
cleanup() {
  runuser -u nobody -- pg_ctl -D "$work/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT
runuser -u nobody -- initdb -D "$work/data" -U test --auth=trust >/dev/null
runuser -u nobody -- pg_ctl -D "$work/data" -l "$work/server.log" -o "-k $work -p 55439 -h ''" start >/dev/null
python3 - "$work/check.sql" <<'PY'
import pathlib, re, sys
foundation = pathlib.Path('drizzle/migrations/0001_security_hardening_roles_and_activities.sql').read_text()
reviewer = re.search(r'create or replace function public\.is_reviewer\(_user_id uuid\).*?\$\$;', foundation, re.S)
if reviewer is None:
    raise SystemExit('Reviewer function not found')
parts = [pathlib.Path('src/test/review-access.sql').read_text(), reviewer.group(),
         pathlib.Path('drizzle/migrations/0004_restrict_review_task_reads.sql').read_text(),
         pathlib.Path('src/test/review-access-checks.sql').read_text()]
pathlib.Path(sys.argv[1]).write_text('\n'.join(parts))
PY
psql -X -v ON_ERROR_STOP=1 -h "$work" -p 55439 -U test -d postgres -f "$work/check.sql"
echo 'PASS: admin/coordinator allowed; activity_creator/staff/no-role/no-session blocked by RLS.'