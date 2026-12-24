#!/bin/bash
# Two requests at the same time (migration 0013, P4-4a). Needs a database on which dbtest_hci_chronology.sql
# has run (it leaves its helpers in schema t and its [UJI] test data). Two real sessions:
#   1. two people add HCI & IDS to the same activity at the same moment -> one is recorded, the other waits
#      for the first and is refused (EVENT_EXISTS);
#   2. one corrects A/S while another adds HCI & IDS -> the second waits, then sees the corrected A/S;
#   3. two messages report a different actual COMM at the same moment -> one replaces the AUTO COMM (same row),
#      the other waits and goes to Review as a conflict; never two COMM rows.
# Usage: bash docs/jettflow/db-tests/dbtest_hci_concurrency.sh <db>   (PGHOST / PGPORT / PGUSER as needed)
set -u
DB=$1; P="psql -d $DB -q -t -A -v ON_ERROR_STOP=0"
K1="00000000-0000-0000-0000-0000000000b1"
AS_K1="set role authenticated; select set_config('request.jwt.claim.sub', '$K1', false);"
pass=0; fail=0
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
ok() { if [ "$2" = "1" ]; then pass=$((pass+1)); echo "$1|t|$3"; else fail=$((fail+1)); echo "$1|f|$3"; fi; }

# Test barges: A/S 08:30 with the automatic HCI & IDS removed, so HCI & IDS can be added by hand.
for bg in 'UJI BG 498' 'UJI BG 499'; do
  $P -c "$AS_K1 select t.arrive('$bg'); select t.add('$bg', 'AS', '08:30'); select t.del('$bg', 'HCI_IDS');" >/dev/null
done

# 1. Two adds at the same moment.
( $P -c "begin; $AS_K1 select t.add('UJI BG 499', 'HCI_IDS', '08:35'); select pg_sleep(3); commit;" > $W/jf_c1.out 2>&1 ) &
sleep 1
t0=$(date +%s.%N)
$P -c "begin; $AS_K1 select t.add('UJI BG 499', 'HCI_IDS', '08:35'); commit;" > $W/jf_c2.out 2>&1
t1=$(date +%s.%N); wait
waited=$(echo "$t1 - $t0 >= 1.5" | bc)
n=$($P -c "select t.n('UJI BG 499', 'HCI_IDS')")
at=$($P -c "select t.wita('UJI BG 499', 'HCI_IDS')")
ok "K1 first request recorded HCI & IDS 08:35" "$([ "$at" = "19-12-2026 08:35" ] && echo 1)" "$at"
ok "K1b second request waited for the first (row lock)" "$waited" "$(echo "$t1 - $t0" | bc)s"
ok "K1c second request refused with EVENT_EXISTS" "$(grep -q EVENT_EXISTS $W/jf_c2.out && echo 1)" "$(tr '\n' ' ' < $W/jf_c2.out)"
ok "K1d exactly one HCI & IDS" "$([ "$n" = "1" ] && echo 1)" "$n"

# 2. A/S correction and an HCI & IDS add at the same moment.
( $P -c "begin; $AS_K1 select t.upd('UJI BG 498', 'AS', '09:00'); select pg_sleep(3); commit;" > $W/jf_c3.out 2>&1 ) &
sleep 1
$P -c "begin; $AS_K1 select t.add('UJI BG 498', 'HCI_IDS', '08:35'); commit;" > $W/jf_c4.out 2>&1
wait
ev=$($P -c "select t.ev('UJI BG 498')")
ok "K2 HCI & IDS 08:35 refused after the parallel A/S correction to 09:00 (HCI_IDS_SEBELUM_AS)" "$(grep -q HCI_IDS_SEBELUM_AS $W/jf_c4.out && echo 1)" "$(tr '\n' ' ' < $W/jf_c4.out)"
ok "K2b result: A/S 09:00 kept, COMM recalculated to 09:10, no HCI & IDS" "$([ "$ev" = "ARV 08:00 AI, AS 09:00 MANUAL, COMM 09:10 AUTO" ] && echo 1)" "$ev"

# 3. Two messages with a different actual COMM for the same AUTO COMM at the same moment.
$P -c "$AS_K1 select t.arrive_at('UJI BG 497', '21:00'); select t.msg_for('UJI BG 497', '21:50 Alongside', jsonb_build_array(t.it('UJI BG 497', 'AS', '21:50', '21:50 Alongside')));" >/dev/null
( $P -c "begin; $AS_K1 select t.msg_for('UJI BG 497', '22:10 Comm', jsonb_build_array(t.it('UJI BG 497', 'COMM', '22:10', '22:10 Comm'))); select pg_sleep(3); commit;" > $W/jf_c5.out 2>&1 ) &
sleep 1
$P -c "begin; $AS_K1 select t.msg_for('UJI BG 497', '22:20 Comm', jsonb_build_array(t.it('UJI BG 497', 'COMM', '22:20', '22:20 Comm'))); commit;" > $W/jf_c6.out 2>&1
wait
ev=$($P -c "select t.ev('UJI BG 497')")
ok "K3 first message replaced the AUTO COMM: COMM 22:10 AI, one COMM row" "$([ "$ev" = "ARV 21:00 AI, AS 21:50 AI, HCI_IDS 21:55 AUTO, COMM 22:10 AI" ] && echo 1)" "$ev"
r6=$(grep '^{' $W/jf_c6.out | head -1)
ok "K3b second message waited and went to Review (KONFLIK_DENGAN_DATA_TERSIMPAN)" "$(echo "$r6" | grep -q '"status": "REVIEW".*KONFLIK_DENGAN_DATA_TERSIMPAN' && echo 1)" "$(echo "$r6" | head -c 200)"
n=$($P -c "select t.n('UJI BG 497', 'COMM')")
ok "K3c exactly one COMM row" "$([ "$n" = "1" ] && echo 1)" "$n"
echo "$pass|$fail|$((pass+fail))"
