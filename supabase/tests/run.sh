#!/usr/bin/env bash
# Penn Pal SQL test harness.
#
#   supabase/tests/run.sh            # run everything
#   TESTS="20_messages 40_reveal" supabase/tests/run.sh   # subset
#
# Needs a reachable Postgres (>= 14) superuser via the usual PG* env vars
# (PGHOST/PGPORT/PGUSER/PGPASSWORD). Uses `psql` if installed, otherwise falls
# back to supabase/tests/apply.py (python3 + psycopg2). Creates throw-away
# databases pennpal_test / pennpal_idem / pennpal_seed (dropped + recreated).
#
# Supabase pieces are stubbed in 00_stubs.sql (auth schema, auth.uid(), roles,
# pg_net recording stub, realtime publication, Supabase's default grants).
# Exit status: 0 = all tests pass, 1 = failures, 2 = setup (migration) error.
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SB="$(dirname "$HERE")"
: "${PGHOST:=localhost}"; : "${PGUSER:=postgres}"; : "${PGPORT:=5432}"
export PGHOST PGUSER PGPORT
PY="${PYTHON:-python3}"
STRIP='create extension if not exists pg_net with schema extensions;'
setup_rc=0

if command -v psql >/dev/null 2>&1; then
  admin() { psql -X -q -v ON_ERROR_STOP=1 -d postgres -c "$1"; }
  # run <db> <file> [strip]: returns psql status; prints errors
  run() { local db="$1" f="$2" strip="${3:-}";
    if [ -n "$strip" ]; then sed "s/$STRIP/-- (pg_net stubbed)/" "$f" | psql -X -q -v ON_ERROR_STOP=1 -d "$db" -f - 2>&1 | grep -v -E '^(NOTICE|psql:.*NOTICE)' ; return "${PIPESTATUS[1]}";
    else psql -X -q -v ON_ERROR_STOP=1 -d "$db" -f "$f" 2>&1 | sed 's/^psql:[^ ]* //' ; return "${PIPESTATUS[0]}"; fi; }
else
  admin() { "$PY" - "$1" <<'PYEOF'
import os,sys,psycopg2
c=psycopg2.connect(host=os.environ['PGHOST'],port=os.environ['PGPORT'],user=os.environ['PGUSER'],dbname='postgres'); c.autocommit=True
c.cursor().execute(sys.argv[1])
PYEOF
  }
  run() { local db="$1" f="$2" strip="${3:-}";
    PGDATABASE="$db" STRIP_PG_NET="$strip" KEEP_GOING=1 "$PY" "$HERE/apply.py" "$f" | grep -v -E '^OK '; return "${PIPESTATUS[0]}"; }
fi

newdb() { admin "drop database if exists $1 with (force)"; admin "create database $1"; }
apply_all() { # <db> : stubs + schema + migrations; echo per-file status
  local db="$1" rc=0 f
  run "$db" "$HERE/00_stubs.sql" || rc=1
  for f in "$SB/schema.sql" "$SB"/migrations/*.sql; do
    if run "$db" "$f" strip >/tmp/pp_out.$$ 2>&1; then echo "  ok    ${f#$SB/}"; else echo "  FAIL  ${f#$SB/}: $(head -c 400 /tmp/pp_out.$$ | tr '\n' ' ')"; rc=1; fi
  done; rm -f /tmp/pp_out.$$; return $rc; }

echo "== 1. fresh database: stubs + schema.sql + migrations/*.sql (in order)"
newdb pennpal_test || exit 2
apply_all pennpal_test || setup_rc=2

echo "== 2. idempotency: apply schema.sql + migrations a SECOND time (informational)"
newdb pennpal_idem && apply_all pennpal_idem >/dev/null 2>&1
apply_all pennpal_idem || echo "  (non-idempotent files listed above; informational)"

echo "== 3. seed.sql on a fresh migrated database (informational)"
newdb pennpal_seed && apply_all pennpal_seed >/dev/null 2>&1
if run pennpal_seed "$SB/seed.sql" >/tmp/pp_seed.$$ 2>&1; then echo "  ok    seed.sql"; else echo "  FAIL  seed.sql: $(head -c 400 /tmp/pp_seed.$$ | tr '\n' ' ')"; fi; rm -f /tmp/pp_seed.$$

echo "== 4. tests"
files=("$HERE/01_helpers.sql")
if [ -n "${TESTS:-}" ]; then for t in $TESTS; do files+=("$HERE/$t.sql"); done
else for f in "$HERE"/[1-9][0-9]_*.sql; do case "$f" in */99_report.sql) ;; *) files+=("$f");; esac; done; fi
files+=("$HERE/99_report.sql")
out=$(mktemp)
for f in "${files[@]}"; do run pennpal_test "$f" 2>&1 | grep -v -E 'does not exist, skipping' | tee -a "$out" | grep -v -E '^(OK|NOTICE:  ----)' | sed 's/^ *NOTICE:  //' ; done
grep -q -E 'TOTAL: [0-9]+ pass, 0 fail' "$out" && rc=0 || rc=1
# a script that aborts on a SQL error must not look green
grep -q -E '^ERROR:' "$out" && rc=1
[ "$setup_rc" -ne 0 ] && rc=2
rm -f "$out"
exit $rc
