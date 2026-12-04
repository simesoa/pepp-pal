#!/usr/bin/env bash
# Load-test runner. Usage: run_perf.sh <template_db> [label]
#   template_db: a database built by setup.sh (use SKIP=022_perf_indexes for the "before" baseline)
# Every scenario runs on a fresh clone of the template so results are repeatable and independent.
# Output: one markdown-ish line per scenario on stdout; raw logs in $OUT (default /tmp/pp-perf-<label>).
# Env: PGHOST/PGUSER (superuser; pgbench + psql + python3 with psycopg2 on PATH), DUR (seconds, default 15).
set -u
TPL="${1:?template db}"; LABEL="${2:-$TPL}"; DUR="${DUR:-15}"; : "${PGUSER:=postgres}"; export PGUSER
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; OUT="${OUT:-/tmp/pp-perf-$LABEL}"; mkdir -p "$OUT"; RUN=pennpal_perf_run
PY="${PYTHON:-python3}"
clone() { psql -X -q -d postgres -c "drop database if exists $RUN with (force)" -c "create database $RUN template $TPL"; }
pct() { # <logprefix> -> "p50/p95/p99 ms"
  cat "$1".* 2>/dev/null | awk '{print $3/1000}' | sort -n | awk '{a[NR]=$1} END{if(NR){printf "%.1f/%.1f/%.1f", a[int(NR*.5)+1], a[int(NR*.95)+1], a[int(NR*.99)+1]} else printf "-"}'; }
bench() { # <name> <pgbench args...>
  local name="$1"; shift; clone; rm -f "$OUT/$name.log."*
  pgbench -n "$RUN" -l --log-prefix="$OUT/$name.log" "$@" >"$OUT/$name.txt" 2>&1
  local tps lat fail; tps=$(grep -oP 'tps = \K[0-9.]+' "$OUT/$name.txt"|head -1); lat=$(grep -oP 'latency average = \K[0-9.]+' "$OUT/$name.txt"|head -1); fail=$(grep -oP 'failed transactions: \K[0-9]+' "$OUT/$name.txt"|head -1)
  printf '| %s | %s | %s | %s | %s |\n' "$name" "${tps:-ERR}" "${lat:-ERR}" "$(pct "$OUT/$name.log")" "${fail:-?}"
}
echo "### $LABEL (template $TPL, ${DUR}s per scenario)"
echo "| scenario | tps | avg ms | p50/p95/p99 ms | failed |"; echo "|---|---|---|---|---|"
bench msg_insert_100ps    -f "$HERE/msg_insert.pgb" -c 8  -j 4 -T "$DUR" -R 100
bench msg_insert_max_c32  -f "$HERE/msg_insert.pgb" -c 32 -j 8 -T "$DUR"
bench read_mix_c32        -f "$HERE/read_mix.pgb"   -c 32 -j 8 -T "$DUR"
bench register_match_c16  -f "$HERE/register_match.pgb" -c 16 -j 8 -T "$DUR"
bench register_unmatchable_c16 -f "$HERE/register_match_unmatchable.pgb" -c 16 -j 8 -T "$DUR"
bench delete_account_c1   -f "$HERE/delete_account.pgb" -c 1 -T "$DUR"
# mixed: 100 msg/s + 300 read-mix/s + 20 signups/s at the same time
clone; for s in msg:msg_insert.pgb:100:8 read:read_mix.pgb:300:8 reg:register_match.pgb:20:4; do IFS=: read n f r c <<<"$s"
  pgbench -n "$RUN" -l --log-prefix="$OUT/mixed_$n.log" -f "$HERE/$f" -c "$c" -j 2 -T "$DUR" -R "$r" >"$OUT/mixed_$n.txt" 2>&1 & done; wait
for n in msg read reg; do printf '| mixed_%s | %s | %s | %s | %s |\n' "$n" "$(grep -oP 'tps = \K[0-9.]+' "$OUT/mixed_$n.txt"|head -1)" "$(grep -oP 'latency average = \K[0-9.]+' "$OUT/mixed_$n.txt"|head -1)" "$(pct "$OUT/mixed_$n.log")" "$(grep -oP 'failed transactions: \K[0-9]+' "$OUT/mixed_$n.txt"|head -1)"; done
echo; echo "| one-shot | ms |"; echo "|---|---|"
clone
t() { local s e; s=$(date +%s%N); "$@" >/dev/null 2>&1; e=$(date +%s%N); echo $(( (e - s) / 1000000 )); }
echo "| auto_rematch_inactive(30d, force) over all stale pairs | $(t psql -X -q -d "$RUN" -c 'select auto_rematch_inactive(30, true)') |"
clone
psql -X -q -d "$RUN" -f "$HERE/admin_rpcs.sql" 2>&1 | awk '/^admin_/{n=$0} /^Time:/{if(n!="")printf "| %s | %s |\n", n, $2; n=""}'
echo; echo "concurrency (32 sessions x 5 rounds of 600 simultaneous match_user calls):"
clone; "$PY" -I "$HERE/concurrency.py" "$RUN" 32 5 2>&1 | grep -v -i warning | tail -6
psql -X -q -d postgres -c "drop database if exists $RUN with (force)"
