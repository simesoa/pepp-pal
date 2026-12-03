#!/usr/bin/env python3
"""Fallback SQL runner when psql is unavailable: apply.py <file.sql>... (env PGHOST/PGPORT/PGUSER/PGDATABASE).
Runs each file as one multi-statement script; prints NOTICEs; exits 1 on first error."""
import os, sys, psycopg2
c = psycopg2.connect(host=os.environ.get('PGHOST','/tmp'), port=os.environ.get('PGPORT','54329'),
                     user=os.environ.get('PGUSER','postgres'), dbname=os.environ.get('PGDATABASE','postgres'))
c.autocommit = True
rc = 0
for f in sys.argv[1:]:
    sql = open(f).read()
    if os.environ.get('STRIP_PG_NET'):
        sql = sql.replace('create extension if not exists pg_net with schema extensions;', '-- (pg_net stubbed)')
    del c.notices[:]
    try:
        c.cursor().execute(sql); print(f"OK   {f}")
    except Exception as e:
        print(f"FAIL {f}: {str(e).strip()}"); rc = 1
    for n in c.notices:
        print("   ", n.strip())
    if rc and not os.environ.get('KEEP_GOING'): break
sys.exit(rc)
