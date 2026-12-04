#!/usr/bin/env bash
# Build the perf database: stubs + schema + migrations (optionally skipping some), then seed.
#   SKIP="022_perf_indexes"  ./setup.sh     # baseline ("before") database
#   ./setup.sh                              # everything
# Env: PGHOST/PGPORT/PGUSER (superuser), PERF_DB (default pennpal_perf), users/schools/years/avg_msgs
set -eu
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; SB="$(dirname "$(dirname "$HERE")")"
DB="${PERF_DB:-pennpal_perf}"; : "${PGUSER:=postgres}"; export PGUSER
STRIP='create extension if not exists pg_net with schema extensions;'
P() { psql -X -q -v ON_ERROR_STOP=1 "$@"; }
P -d postgres -c "drop database if exists $DB with (force)" -c "create database $DB"
P -d "$DB" -f "$HERE/../00_stubs.sql" >/dev/null
for f in "$SB/schema.sql" "$SB"/migrations/*.sql; do
  b="$(basename "$f" .sql)"; case " ${SKIP:-} " in *" $b "*) echo "skip $b"; continue;; esac
  sed "s/$STRIP/-- (pg_net stubbed)/" "$f" | P -d "$DB" -f - >/dev/null 2>&1 || { echo "FAILED $f"; exit 2; }
done
vars=(); for v in users schools years avg_msgs; do [ -n "${!v:-}" ] && vars+=(-v "$v=${!v}"); done
P -d "$DB" "${vars[@]}" -f "$HERE/seed.sql"
