-- EXPLAIN (ANALYZE, BUFFERS) for the hot queries. Usage: psql -d <perfdb> -f explain_hot.sql
-- (a random matched user/pair from perf.actors and a waiting user from perf.waiters are used).
\set ECHO none
\pset footer off
select user_id as uid, pair_id as pid from perf.actors where n = 4242 \gset
select user_id as wid from perf.waiters where n = 17 \gset
select grad_year as gy, school_domain as sd from public.users where id = :'wid' \gset
select set_config('request.jwt.claim.sub', :'uid', false) \gset
select set_config('request.jwt.claim.sub', :'uid', false) \gset
\echo '=== Q1 match_user candidate scan (waiting pool, FIFO, blocks + previous partners excluded)'
explain (analyze, buffers, costs off, timing off, summary on)
select u.id from public.users u
where u.status = 'waiting' and u.grad_year = :gy and u.id <> :'wid'
  and (coalesce((u.match_prefs ->> 'same_school_only')::boolean, false) = false or u.school_domain is not distinct from :'sd')
  and not exists (select 1 from public.blocks b where (b.blocker_id = :'wid' and b.blocked_user_id = u.id) or (b.blocker_id = u.id and b.blocked_user_id = :'wid'))
  and not exists (select 1 from public.pairs p where (p.user1_id = :'wid' and p.user2_id = u.id) or (p.user1_id = u.id and p.user2_id = :'wid'))
order by u.created_at asc limit 1 for update of u skip locked;
\echo '=== Q1b same, worst case: nobody matches (requester wants same school, none at that school)'
explain (analyze, buffers, costs off, timing off, summary on)
select u.id from public.users u
where u.status = 'waiting' and u.grad_year = :gy and u.id <> :'wid'
  and u.school_domain is not distinct from 'nowhere.edu'
  and (coalesce((u.match_prefs ->> 'same_school_only')::boolean, false) = false or u.school_domain is not distinct from 'nowhere.edu')
  and not exists (select 1 from public.blocks b where (b.blocker_id = :'wid' and b.blocked_user_id = u.id) or (b.blocker_id = u.id and b.blocked_user_id = :'wid'))
  and not exists (select 1 from public.pairs p where (p.user1_id = :'wid' and p.user2_id = u.id) or (p.user1_id = u.id and p.user2_id = :'wid'))
order by u.created_at asc limit 1;
\echo '=== Q2 rate-limit: purge-own-old + window count (enforce_rate_limit)'
explain (analyze, buffers, costs off, timing off, summary on)
delete from public.rate_limit_events where user_id = :'uid' and action = 'message' and created_at < now() - interval '2 days';
explain (analyze, buffers, costs off, timing off, summary on)
select created_at from public.rate_limit_events where user_id = :'uid' and action = 'message' and created_at > now() - interval '1 hour' order by created_at desc offset 199 limit 1;
\echo '=== Q3 chat: latest 50 messages (client useChat.fetchLatest)'
explain (analyze, buffers, costs off, timing off, summary on)
select * from public.messages where pair_id = :'pid' order by created_at desc limit 50;
\echo '=== Q4 unread count'
explain (analyze, buffers, costs off, timing off, summary on)
select count(*) from public.messages m where m.pair_id = :'pid' and m.sender_id <> :'uid' and m.deleted_at is null and m.created_at > now() - interval '3 hours';
\echo '=== Q5 stale-pair scan (auto_rematch_inactive)'
explain (analyze, buffers, costs off, timing off, summary on)
select id from public.pairs where active = true and coalesce(last_message_at, created_at) < now() - interval '30 days'
  and (select count(*) from public.pair_reveals pr where pr.pair_id = pairs.id) < 2 for update skip locked;
\echo '=== Q6 "has this user ever been paired" (admin funnel / summary / delete flows)'
explain (analyze, buffers, costs off, timing off, summary on)
select exists (select 1 from public.pairs p where p.user1_id = :'uid' or p.user2_id = :'uid');
\echo '=== Q7 analytics: messages in a 30-day window, UTC-date predicate as written in migration 013'
explain (analyze, buffers, costs off, timing off, summary on)
select (created_at at time zone 'UTC')::date d, count(*), count(distinct pair_id) from public.messages
where (created_at at time zone 'UTC')::date between current_date - 30 and current_date group by 1;
\echo '=== Q8 pilot stats: event_counts'
explain (analyze, buffers, costs off, timing off, summary on)
select event, count(*) from public.analytics_events group by event;
\echo '=== Q9 rate_limit_events purge (cron path): rows older than 2 days'
explain (analyze, buffers, costs off, timing off, summary on)
select count(*) from public.rate_limit_events where created_at < now() - interval '2 days';
