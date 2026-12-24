#!/bin/bash
# Concurrency test for migration 0016: two Administrators change the roles of one account at the same time.
# Expected: the same role given twice at once is stored once with ONE audit row; two different roles given at
# once are both stored, and the two audit rows chain exactly (the second "before" is the first "after").
# Run after dbtest_user_roles.sql on the same throw-away database (it reuses its [UJI] accounts):
# Usage: bash docs/jettflow/db-tests/dbtest_user_roles_concurrency.sh <db>   (PGHOST / PGPORT / PGUSER as needed)
set -u
PSQL="psql -d $1 -q -t -A -v ON_ERROR_STOP=1"
A=a0000000-0000-4000-8000-000000000001
B=a0000000-0000-4000-8000-000000000002 # second Administrator for this test
N=a0000000-0000-4000-8000-000000000005
pass=0; fail=0
W=$(mktemp -d)
check() { if [ "$2" = "$3" ]; then pass=$((pass+1)); else fail=$((fail+1)); echo "FAIL $1: got '$2' want '$3'"; fi; }

$PSQL -c "delete from public.user_roles where user_id = '$N'; insert into public.user_roles (user_id, role) values ('$B', 'admin') on conflict do nothing; delete from public.audit_logs where action in ('ROLE_GRANT','ROLE_REVOKE') and row_id = '$N';"

call() { # $1 actor, $2 role; holds the transaction 1 s so the two calls overlap
  $PSQL -c "begin; set local role authenticated; select set_config('request.jwt.claim.sub', '$1', true);
            select public.admin_set_user_role('$N', '$2', true, 'uji bersamaan') ->> 'changed'; select pg_sleep(1); commit;"
}

# C1: the same role at the same time
call $A staff > $W/a.out & call $B staff > $W/b.out & wait
check "C1a exactly one call changed" "$(cat $W/a.out $W/b.out | grep -c true)" 1
check "C1b one staff row" "$($PSQL -c "select count(*) from public.user_roles where user_id = '$N' and role = 'staff'")" 1
check "C1c one ROLE_GRANT audit row" "$($PSQL -c "select count(*) from public.audit_logs where action = 'ROLE_GRANT' and row_id = '$N'")" 1

# C2: two different roles at the same time
call $A coordinator > /dev/null & call $B activity_creator > /dev/null & wait
check "C2a both roles stored" "$($PSQL -c "select string_agg(role::text, ',' order by role) from public.user_roles where user_id = '$N'")" "coordinator,activity_creator,staff"
check "C2b audit chain: second before = first after" "$($PSQL -c "
  with a as (select old_data -> 'roles' b, new_data -> 'roles' f, row_number() over (order by created_at) n
             from public.audit_logs where action = 'ROLE_GRANT' and row_id = '$N')
  select bool_and(a2.b = a1.f) from a a1 join a a2 on a2.n = a1.n + 1")" t
check "C2c three ROLE_GRANT rows in all" "$($PSQL -c "select count(*) from public.audit_logs where action = 'ROLE_GRANT' and row_id = '$N'")" 3

$PSQL -c "delete from public.user_roles where user_id = '$B' and role = 'admin';"
check "C3 back to one Administrator" "$($PSQL -c "select count(*) from public.user_roles where role = 'admin'")" 1
echo "$pass|$fail|$((pass+fail))"
