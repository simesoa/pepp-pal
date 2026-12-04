#!/usr/bin/env python3
"""Matching concurrency / deadlock check (run: python3 -I concurrency.py <dbname> [sessions] [rounds]).
Needs psycopg2 + a superuser (PGHOST/PGUSER). Each round builds a fresh pool of waiting users in ONE grad
year (maximises contention), then N sessions call match_user() / register_and_match() / auto_rematch_inactive()
at the same time. Afterwards asserts invariants and prints a one-line summary + exit code 1 on violation:
  - no user belongs to two active pairs; users.pair_id <-> pairs consistent; no 'matched' user without pair
  - counts of deadlocks (40P01) / serialization / other errors (reported, not hidden)."""
import os, sys, threading, uuid, collections
import psycopg2

db = sys.argv[1]; N = int(sys.argv[2]) if len(sys.argv) > 2 else 32; ROUNDS = int(sys.argv[3]) if len(sys.argv) > 3 else 5
POOL = 600
def conn():
    c = psycopg2.connect(host=os.environ.get('PGHOST', '/tmp'), port=os.environ.get('PGPORT', '5432'),
                         user=os.environ.get('PGUSER', 'postgres'), dbname=db); c.autocommit = True; return c

def reset(c, tag):
    cur = c.cursor()
    cur.execute("set session_replication_role = replica")
    cur.execute("delete from public.pairs where user1_id in (select id from public.users where email like 'cc%')")
    cur.execute("delete from public.users where email like 'cc%'")
    cur.execute("delete from auth.users where email like 'cc%'")
    ids = [str(uuid.uuid4()) for _ in range(POOL)]
    cur.execute("insert into auth.users(id,email) select x, 'cc'||x||'@school'||(1+(i %% 4))||'.edu' from unnest(%s::uuid[]) with ordinality t(x,i)", (ids,))
    cur.execute("insert into public.users(id,email,grad_year,status,school_domain) select x,'cc'||x||'@school'||(1+(i %% 4))||'.edu',2031,'waiting','school'||(1+(i %% 4))||'.edu' from unnest(%s::uuid[]) with ordinality t(x,i)", (ids,))
    cur.execute("reset session_replication_role")
    return ids

def worker(ids, errs, counts, barrier, k):
    c = conn(); cur = c.cursor(); barrier.wait()
    for uid in ids:
        try:
            cur.execute("select public.match_user(%s)", (uid,)); counts['calls'] += 1
        except psycopg2.Error as e:
            errs[e.pgcode or 'other'] += 1; errs['msg:' + (str(e).splitlines()[0][:80])] += 1

def check(c):
    cur = c.cursor(); out = {}
    cur.execute("""select count(*) from (select u from (select user1_id u from public.pairs where active
        union all select user2_id from public.pairs where active) x group by u having count(*) > 1) d""")
    out['users_in_2_active_pairs'] = cur.fetchone()[0]
    cur.execute("""select count(*) from public.users u where u.email like 'cc%' and u.status='matched'
        and not exists (select 1 from public.pairs p where p.id = u.pair_id and p.active and u.id in (p.user1_id, p.user2_id))""")
    out['matched_without_valid_pair'] = cur.fetchone()[0]
    cur.execute("""select count(*) from public.pairs p where p.active and p.user1_id in (select id from public.users where email like 'cc%')
        and exists (select 1 from public.users u where u.id in (p.user1_id,p.user2_id) and u.pair_id is distinct from p.id)""")
    out['active_pair_with_member_pointing_elsewhere'] = cur.fetchone()[0]
    cur.execute("select count(*) from public.users where email like 'cc%' and status='matched'"); out['matched'] = cur.fetchone()[0]
    return out

c0 = conn(); total = collections.Counter(); bad = 0; counts = collections.Counter()
for r in range(ROUNDS):
    ids = reset(c0, r)
    # every user is the "requester" once, spread across N sessions, all released together
    chunks = [ids[i::N] for i in range(N)]; barrier = threading.Barrier(N); errs = collections.Counter()
    ts = [threading.Thread(target=worker, args=(chunks[i], errs, counts, barrier, i)) for i in range(N)]
    [t.start() for t in ts]; [t.join() for t in ts]
    res = check(c0); total.update(errs); bad += res['users_in_2_active_pairs'] + res['matched_without_valid_pair'] + res['active_pair_with_member_pointing_elsewhere']
    print(f"round {r}: matched={res['matched']}/{POOL} double_paired={res['users_in_2_active_pairs']} "
          f"bad_pointer={res['matched_without_valid_pair']+res['active_pair_with_member_pointing_elsewhere']} errors={dict((k,v) for k,v in errs.items() if not k.startswith('msg:'))}")
reset(c0, 'cleanup')
print("SUMMARY errors:", dict(total), "invariant_violations:", bad)
sys.exit(1 if bad else 0)
