#!/bin/bash
# Two coordinators decide the same held message at the same moment (migration 0015). Needs a database on
# which dbtest_atomic_review.sql has run (its helpers in schema t). Two real sessions: the first records the
# message, the second waits for it and is refused (REVIEW_ALREADY_DECIDED); one A/S row, no half decision.
# Usage: bash docs/jettflow/db-tests/dbtest_atomic_concurrency.sh <db>   (PGHOST / PGPORT / PGUSER as needed)
set -u
DB=$1; P="psql -d $DB -q -t -A -v ON_ERROR_STOP=0"
K1="00000000-0000-0000-0000-0000000000b1"; C="00000000-0000-0000-0000-0000000000c1"; A="00000000-0000-0000-0000-0000000000a1"
AS_K1="set role authenticated; select set_config('request.jwt.claim.sub', '$K1', false);"
AS_C="set role authenticated; select set_config('request.jwt.claim.sub', '$C', false);"
AS_A="set role authenticated; select set_config('request.jwt.claim.sub', '$A', false);"
pass=0; fail=0
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
ok() { if [ "$2" = "1" ]; then pass=$((pass+1)); echo "$1|t|$3"; else fail=$((fail+1)); echo "$1|f|$3"; fi; }

$P -c "$AS_K1 select t.arrive_at('UJI BG 470', '21:00');" >/dev/null
MSG=$($P -c "$AS_K1 select t.msg_for('UJI BG 470', E'21:51 Alongside\n21:52 HCI & IDS', jsonb_build_array(t.it('UJI BG 470', 'AS', '21:51', '21:51 Alongside'), t.it('UJI BG 470', 'HCI_IDS', '21:52', '21:52 HCI & IDS')))::text" | grep '^{' | head -1)
D1='{"0":{"decision":"APPROVE"},"1":{"decision":"EDIT","item":{"event_type":"HCI_IDS","time":"22:00","date":"2026-12-19"}}}'
D2='{"0":{"decision":"REJECT"},"1":{"decision":"REJECT"}}'
( $P -c "begin; $AS_C select t.resolve_msg('$MSG', '$D1', 'UJI koordinator 1'); select pg_sleep(3); commit;" > $W/a1.out 2>&1 ) &
sleep 1
t0=$(date +%s.%N)
$P -c "begin; $AS_A select t.resolve_msg('$MSG', '$D2', 'UJI admin 2'); commit;" > $W/a2.out 2>&1
t1=$(date +%s.%N); wait
ev=$($P -c "select t.ev('UJI BG 470')")
ok "G1 the first decision is recorded (A/S 21:55, HCI & IDS 22:00)" "$(echo "$ev" | grep -q '^ARV 21:00 AI, AS 21:55 AI, HCI_IDS 22:00 [A-Z]*, COMM 22:05 AUTO$' && echo 1)" "$ev"
ok "G1b the second waited for the first (row lock)" "$(echo "$t1 - $t0 >= 1.5" | bc)" "$(echo "$t1 - $t0" | bc)s"
ok "G1c the second is refused (REVIEW_ALREADY_DECIDED)" "$(grep -q REVIEW_ALREADY_DECIDED $W/a2.out && echo 1)" "$(tr '\n' ' ' < $W/a2.out | head -c 200)"
tasks=$($P -c "select t.tasks('$MSG')")
ok "G1d both tasks carry the first decision only (no mix of the two)" "$([ "$tasks" = "0:RESOLVED:APPROVE,1:RESOLVED:EDIT" ] && echo 1)" "$tasks"
n=$($P -c "select t.n('UJI BG 470', 'AS')")
ok "G1e exactly one A/S row" "$([ "$n" = "1" ] && echo 1)" "$n"
echo "$pass|$fail|$((pass+fail))"
