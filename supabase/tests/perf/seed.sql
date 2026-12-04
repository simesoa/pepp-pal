-- Penn Pal load-test seed (run via run_perf.sh; psql vars: users, schools, years, avg_msgs).
-- Defaults: 20000 users / 50 schools / 8 grad years, ~1.2M messages.
-- Triggers + FKs are bypassed with session_replication_role=replica so the seed is fast;
-- the data is nevertheless internally consistent. Run on a database that already has
-- stubs + schema + migrations applied (never on production).
\if :{?users}   \else \set users 20000 \endif
\if :{?schools} \else \set schools 50 \endif
\if :{?years}   \else \set years 8 \endif
\if :{?avg_msgs} \else \set avg_msgs 150 \endif
\timing off
set session_replication_role = replica;
create schema if not exists perf;
drop table if exists perf.actors;

-- 1. users ---------------------------------------------------------------
insert into auth.users (id, email, email_confirmed_at, created_at)
select md5('u' || i)::uuid, 'u' || i || '@school' || (((i / :years) % :schools) + 1) || '.edu',
       now(), now() - make_interval(days => (i * 7 % 120))
from generate_series(1, :users) i
on conflict do nothing;

with u as (
  select i, md5('u' || i)::uuid id, 2025 + (i % :years) gy,
         row_number() over (partition by i % :years order by i) rk,
         count(*) over (partition by i % :years) cnt
  from generate_series(1, :users) i)
insert into public.users (id, email, grad_year, status, created_at, school_domain, match_prefs)
select id, 'u' || i || '@school' || (((i / :years) % :schools) + 1) || '.edu', gy,
       case when rk <= (cnt * 0.8)::int / 2 * 2 then 'matched'::user_status else 'waiting'::user_status end,
       now() - make_interval(days => (i * 7 % 120), mins => (i % 1440)),
       'school' || (((i / :years) % :schools) + 1) || '.edu',
       -- a quarter of the waiting pool wants same-school only (worst case for the matcher scan)
       case when rk > (cnt * 0.8)::int / 2 * 2 and i % 4 = 0
            then '{"same_school_only": true}'::jsonb else '{}'::jsonb end
from u
on conflict do nothing;

-- 2. pairs: active (matched users, consecutive within a grad year) -------
create temp table m as
  select id, grad_year, created_at,
         row_number() over (partition by grad_year order by created_at, id) rk
  from public.users where status = 'matched';
insert into public.pairs (id, user1_id, user2_id, created_at, active, last_message_at)
select md5('p' || a.id)::uuid, a.id, b.id, greatest(a.created_at, b.created_at), true,
       case when abs(hashtext(a.id::text)) % 100 < 85
            then now() - make_interval(secs => abs(hashtext(a.id::text)) % (30 * 86400))      -- active <30d
            else now() - make_interval(days => 31 + abs(hashtext(a.id::text)) % 60) end        -- stale
from m a join m b on a.grad_year = b.grad_year and b.rk = a.rk + 1 and a.rk % 2 = 1
on conflict do nothing;
update public.users u set pair_id = p.id from public.pairs p where u.id in (p.user1_id, p.user2_id) and p.active;

-- inactive history: consecutive waiting users of one grad year were previously paired
create temp table w as
  select id, grad_year, created_at, row_number() over (partition by grad_year order by created_at, id) rk
  from public.users where status = 'waiting';
insert into public.pairs (id, user1_id, user2_id, created_at, active, last_message_at)
select md5('ip' || a.id)::uuid, a.id, b.id, a.created_at, false, a.created_at + interval '1 day'
from w a join w b on a.grad_year = b.grad_year and b.rk = a.rk + 1 and a.rk % 2 = 1 and a.rk % 3 = 1
on conflict do nothing;

-- 3. messages (avg :avg_msgs per active pair) ----------------------------
insert into public.messages (id, pair_id, sender_id, content, created_at)
select gen_random_uuid(), p.id, case when g % 2 = 0 then p.user1_id else p.user2_id end,
       'perf message ' || md5(p.id::text || g), 
       p.created_at + (coalesce(p.last_message_at, now()) - p.created_at) * (g::float / n)
from (select p.*, 20 + abs(hashtext(p.id::text)) % (2 * :avg_msgs - 40) as n
        from public.pairs p where p.active) p,
     lateral generate_series(1, p.n) g;

-- 4. blocks, reports, reads, push, rate-limit + analytics history -------
insert into public.blocks (blocker_id, blocked_user_id)
select a.id, b.id from w a join w b on b.rk = a.rk + 5 and a.grad_year = b.grad_year and a.rk % 7 = 0
on conflict do nothing;

insert into public.pair_reads (pair_id, user_id, last_read_at)
select p.id, u, coalesce(p.last_message_at, now()) - interval '3 hours'
from public.pairs p, lateral (values (p.user1_id), (p.user2_id)) v(u) where p.active
on conflict do nothing;

insert into public.push_tokens (user_id, token, platform)
select id, 'ExponentPushToken[' || md5(id::text) || ']', 'ios' from public.users
where status = 'matched' and abs(hashtext(id::text)) % 10 < 7 on conflict do nothing;
insert into public.push_prefs (user_id, enabled, last_seen_at)
select id, true, now() - interval '1 day' from public.users
where status = 'matched' and abs(hashtext(id::text)) % 2 = 0 on conflict do nothing;

-- rate_limit_events as left behind by 30 days of use (never purged for users who stopped sending)
insert into public.rate_limit_events (user_id, action, created_at)
select u.id, 'message', now() - make_interval(secs => (abs(hashtext(u.id::text || g)) % (30 * 86400)))
from public.users u, generate_series(1, 60) g where u.status = 'matched';

insert into public.analytics_events (user_id, event, properties, created_at)
select u.id, (array['app_open','message_sent','screen_view','match_viewed','push_opened'])[1 + (g % 5)],
       jsonb_build_object('n', g),
       now() - make_interval(secs => abs(hashtext(u.id::text || 'a' || g)) % (60 * 86400))
from public.users u, generate_series(1, 40) g;

-- 5. actors table for pgbench (sender + pair, 1..N dense) ----------------
create table perf.actors as
  select row_number() over (order by m.id) n, m.id user_id, u.pair_id
  from public.users u join (select id from public.users where status = 'matched') m on m.id = u.id
  where u.pair_id is not null;
create unique index on perf.actors(n);
create table perf.waiters as
  select row_number() over (order by id) n, id user_id from public.users where status = 'waiting';
create unique index on perf.waiters(n);
reset session_replication_role;
analyze;
select (select count(*) from public.users) users,
       (select count(*) from public.users where status='waiting') waiting,
       (select count(*) from public.pairs where active) active_pairs,
       (select count(*) from public.pairs where not active) inactive_pairs,
       (select count(*) from public.messages) messages,
       (select count(*) from public.rate_limit_events) rate_events,
       (select count(*) from public.analytics_events) analytics;
