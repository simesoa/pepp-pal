-- Regression tests for migration 022_perf_indexes.sql
select t.suite('perf_indexes');
select t.reset();

-- 1. Indexes that keep matching / analytics / account deletion off seq scans ----------------------
select t.ok('index on ' || x.tbl || '(' || x.col || ')',
  exists (select 1 from pg_index i join pg_class c on c.oid = i.indrelid join pg_namespace n on n.oid = c.relnamespace
          join pg_attribute a on a.attrelid = c.oid and a.attnum = i.indkey[0]
          where n.nspname = 'public' and c.relname = x.tbl and a.attname = x.col))
from (values ('pairs','user1_id'),('pairs','user2_id'),('blocks','blocked_user_id'),('analytics_events','user_id'),
             ('users','pair_id'),('pair_reads','user_id'),('pair_reveals','user_id'),('rate_limit_events','created_at')) x(tbl, col);

-- the planner can use them for the "ever paired?" OR predicate (seq scan disabled to prove usability)
select t.pair(1, 2);
create function pg_temp.explain_text(q text) returns text language plpgsql as $f$
declare r text; o text := ''; begin for r in execute 'explain ' || q loop o := o || r || E'\n'; end loop; return o; end $f$;
set enable_seqscan = off;
select t.ok('pairs OR-lookup on user1_id/user2_id uses the new indexes',
  pg_temp.explain_text(format('select 1 from public.pairs where user1_id = %L or user2_id = %L', t.uid(1), t.uid(1))) like '%pairs_user%');
reset enable_seqscan;

-- 2. match_user keeps its concurrency guard (row lock on the requester; see 022 section 4) --------
select t.ok('match_user locks the requester row FOR UPDATE',
  (select pg_get_functiondef('public.match_user(uuid)'::regprocedure) ~* 'where id = requesting_user_id\s+for update'));
select t.ok('match_user partner pick still uses SKIP LOCKED',
  (select pg_get_functiondef('public.match_user(uuid)'::regprocedure) ~* 'for update of u skip locked'));
select t.reset();
select t.waiting(1); select t.waiting(2); select t.waiting(3, 2027, null, '1 day', '{}');
select t.as_super();
select public.match_user(t.uid(1));
select t.ok('match_user still pairs two waiting users', (select count(*) = 1 from public.pairs where active));
select t.ok('both users matched + pointing at the pair',
  (select count(*) = 2 from public.users u join public.pairs p on p.id = u.pair_id where u.status = 'matched'));
select public.match_user(t.uid(1));
select t.ok('re-matching an already matched user is a no-op', (select count(*) = 1 from public.pairs));

-- 3. rate_limit_events purge ------------------------------------------------------------------------
select t.reset();
select t.waiting(1);
insert into public.rate_limit_events(user_id, action, created_at)
select t.uid(1), 'message', now() - interval '3 days' - make_interval(secs => g) from generate_series(1, 25) g;
insert into public.rate_limit_events(user_id, action, created_at) values (t.uid(1), 'message', now() - interval '1 hour'), (t.uid(1), 'register', now());
select t.eq('purge removes only rows older than the cutoff (batched)', public.purge_rate_limit_events(2, 1000)::int, 25);
select t.eq('recent events survive', (select count(*)::int from public.rate_limit_events), 2);
select t.eq('second run is a no-op', public.purge_rate_limit_events(2)::int, 0);
select t.throws('refuses windows shorter than the longest limiter window', $$select public.purge_rate_limit_events(1)$$, '%refusing%');
select t.as_user(1);
select t.throws('authenticated cannot call purge', $$select public.purge_rate_limit_events(2)$$, '%permission denied%');
select t.as_anon();
select t.throws('anon cannot call purge', $$select public.purge_rate_limit_events(2)$$, '%permission denied%');
select t.as_super();
select t.ok('service_role can execute purge', has_function_privilege('service_role', 'public.purge_rate_limit_events(int,int)', 'execute'));
select t.ok('purge is SECURITY DEFINER with a pinned search_path',
  (select prosecdef and proconfig is not null from pg_proc where oid = 'public.purge_rate_limit_events(int,int)'::regprocedure));
