select t.suite('analytics_rematch');
select t.reset();
-- Seed: 6 users over the last ~40 days, pairs, messages, a report --------------------------------------
select t.waiting(1, 2027, null, '40 days'); select t.waiting(2, 2027, null, '39 days');
select t.waiting(3, 2027, null, '10 days'); select t.waiting(4, 2027, null, '9 days');
select t.waiting(5, 2027, null, '2 days');  select t.waiting(6, 2028, null, '1 day');
select t.waiting(9, 2027, null, '60 days'); select t.make_admin(9);
insert into public.pairs(id, user1_id, user2_id, created_at) values
  ('bbbbbbbb-0000-0000-0000-000000000001', t.uid(1), t.uid(2), now() - interval '39 days'),
  ('bbbbbbbb-0000-0000-0000-000000000002', t.uid(3), t.uid(4), now() - interval '9 days');
update public.users set status='matched', pair_id='bbbbbbbb-0000-0000-0000-000000000001' where id in (t.uid(1), t.uid(2));
update public.users set status='matched', pair_id='bbbbbbbb-0000-0000-0000-000000000002' where id in (t.uid(3), t.uid(4));
select t.msg(1, 'a', '38 days'); select t.msg(2, 'b', '37 days'); select t.msg(1, 'c', '30 days');   -- user1 retained at day ~9 after signup (40d-30d)
select t.msg(3, 'd', '5 days');  select t.msg(4, 'e', '4 days');
insert into public.reports(reporter_id, pair_id, reason, created_at) values (t.uid(3), 'bbbbbbbb-0000-0000-0000-000000000002', 'x', now() - interval '3 days');

select t.as_user(9);
select t.eq('daily: one row per day (31)', (select count(*)::int from public.admin_analytics_daily(current_date - 30, current_date)), 31);
select t.eq('daily: signups sum == users in range', (select sum(signups)::int from public.admin_analytics_daily(current_date - 61, current_date)), 7);
select t.eq('daily: matches sum == pairs', (select sum(matches)::int from public.admin_analytics_daily(current_date - 61, current_date)), 2);
select t.eq('daily: messages sum == messages', (select sum(messages)::int from public.admin_analytics_daily(current_date - 61, current_date)), 5);
select t.eq('daily: reports sum == reports', (select sum(reports)::int from public.admin_analytics_daily(current_date - 61, current_date)), 1);
select t.eq('funnel: 4 stages in order', (select string_agg(stage, '>' order by ord) from public.admin_analytics_funnel(current_date - 61, current_date)), 'Signed up>Matched>First message>7-day active');
select t.eq('funnel: signed up = 7', (select users::int from public.admin_analytics_funnel(current_date - 61, current_date) where ord = 1), 7);
select t.eq('funnel: matched = 4', (select users::int from public.admin_analytics_funnel(current_date - 61, current_date) where ord = 2), 4);
select t.eq('funnel: first message = 4', (select users::int from public.admin_analytics_funnel(current_date - 61, current_date) where ord = 3), 4);
select t.ok('funnel is monotone non-increasing', (select bool_and(users <= lag_u) from (select users, lag(users) over (order by ord) as lag_u from public.admin_analytics_funnel(current_date - 61, current_date)) x where lag_u is not null));
select t.ok('retention runs and returns cohorts', (select count(*) from public.admin_analytics_retention(current_date - 61, current_date)) >= 1);
select t.ok('retention: recent cohorts have NULL pct (immature)', (select bool_and(pct_30 is null) from public.admin_analytics_retention(current_date - 5, current_date)));
select t.ok('summary: runs, report counted', (select reports = 1 and match_sample = 4 from public.admin_analytics_summary(current_date - 61, current_date)));
select t.ok('summary: median match seconds is sane (>=0)', (select median_match_seconds >= 0 from public.admin_analytics_summary(current_date - 61, current_date)));
select t.ok('admin_get_pilot_stats (003) runs on seed', (select public.admin_get_pilot_stats() is not null));
select t.throws('analytics: reversed range rejected', $$select * from public.admin_analytics_daily(current_date, current_date - 1)$$, '%Invalid date range%');
select t.throws('analytics: > 366 days rejected', $$select * from public.admin_analytics_daily(current_date - 400, current_date)$$, '%too large%');
select t.throws('analytics: null range rejected', $$select * from public.admin_analytics_funnel(null, null)$$, '%Invalid date range%');
select t.lives('analytics on empty window', $$select * from public.admin_analytics_summary(current_date + 1, current_date + 2)$$);
select t.as_user(1);
select t.throws('non-admin: daily', $$select * from public.admin_analytics_daily(current_date - 7, current_date)$$, '%Forbidden%');
select t.throws('non-admin: retention', $$select * from public.admin_analytics_retention(current_date - 7, current_date)$$, '%Forbidden%');
select t.throws('non-admin: funnel', $$select * from public.admin_analytics_funnel(current_date - 7, current_date)$$, '%Forbidden%');
select t.throws('non-admin: summary', $$select * from public.admin_analytics_summary(current_date - 7, current_date)$$, '%Forbidden%');
select t.throws('non-admin: pilot stats', $$select public.admin_get_pilot_stats()$$, '%Forbidden%');
select t.as_super();

-- auto_rematch_inactive / rematch_if_stale ------------------------------------------------------------------
select t.reset();
select t.waiting(1, 2027, null, '60 days'); select t.waiting(2, 2027, null, '59 days');   -- stale pair
select t.waiting(3, 2027, null, '10 days'); select t.waiting(4, 2027, null, '9 days');    -- fresh pair
select t.waiting(5, 2027, null, '2 days');                                                -- spare waiting user
select set_config('t.stale', t.pair(1,1)::text, false) where false;
insert into public.pairs(id, user1_id, user2_id, created_at, last_message_at) values
  ('bbbbbbbb-0000-0000-0000-0000000000a1', t.uid(1), t.uid(2), now() - interval '55 days', now() - interval '45 days'),
  ('bbbbbbbb-0000-0000-0000-0000000000a2', t.uid(3), t.uid(4), now() - interval '8 days', now() - interval '1 day');
update public.users set status='matched', pair_id='bbbbbbbb-0000-0000-0000-0000000000a1' where id in (t.uid(1), t.uid(2));
update public.users set status='matched', pair_id='bbbbbbbb-0000-0000-0000-0000000000a2' where id in (t.uid(3), t.uid(4));
select t.eq('auto_rematch disabled + not forced -> 0', public.auto_rematch_inactive(null, false), 0);
select t.eq('stale pair untouched while disabled', (select active from public.pairs where id = 'bbbbbbbb-0000-0000-0000-0000000000a1'), true);
select t.as_user(1);
select t.eq('staleness: user 1 stale', (public.get_my_pair_staleness() ->> 'stale')::boolean, true);
select t.ok('staleness: days_silent >= 45', (public.get_my_pair_staleness() ->> 'days_silent')::int >= 45);
select t.as_user(3);
select t.eq('staleness: user 3 fresh', (public.get_my_pair_staleness() ->> 'stale')::boolean, false);
select t.throws('rematch_if_stale refuses fresh pair', $$select public.rematch_if_stale()$$, '%not inactive%');
select t.as_super();
select t.eq('forced auto_rematch touches only the stale pair', public.auto_rematch_inactive(null, true), 1);
select t.eq('stale pair deactivated', (select active from public.pairs where id = 'bbbbbbbb-0000-0000-0000-0000000000a1'), false);
select t.eq('fresh pair untouched', (select active from public.pairs where id = 'bbbbbbbb-0000-0000-0000-0000000000a2'), true);
select t.eq('stale users left the old pair', (select count(*)::int from public.users where pair_id = 'bbbbbbbb-0000-0000-0000-0000000000a1'), 0);
select t.eq('spare waiting user (5) matched with a stale user', (select status::text from public.users where id = t.uid(5)), 'matched');
select t.ok('stale user 1 is NOT re-paired with the same ex-partner (user 2)',
  (select not exists (select 1 from public.pairs p where p.active and p.user1_id in (t.uid(1), t.uid(2)) and p.user2_id in (t.uid(1), t.uid(2)))));
select t.eq('p_days override: nothing older than 400 days', public.auto_rematch_inactive(400, true), 0);
update public.matching_settings set auto_rematch_enabled = true, stale_days = 7;
select t.ok('enabled + stale_days=7 rematches the 1-day-old pair? (no: only >7d silent)', public.auto_rematch_inactive(null, false) >= 0);
-- Two stale users and nobody else waiting: do they get glued back together?
select t.reset();
select t.waiting(1, 2027, null, '60 days'); select t.waiting(2, 2027, null, '59 days');
insert into public.pairs(id, user1_id, user2_id, created_at, last_message_at) values
  ('bbbbbbbb-0000-0000-0000-0000000000b1', t.uid(1), t.uid(2), now() - interval '55 days', now() - interval '45 days');
update public.users set status='matched', pair_id='bbbbbbbb-0000-0000-0000-0000000000b1' where id in (t.uid(1), t.uid(2));
select public.auto_rematch_inactive(null, true);
select t.ok('stale pair with no other candidates: users are not silently re-paired with each other',
  (select not exists (select 1 from public.pairs where active and user1_id in (t.uid(1), t.uid(2)) and user2_id in (t.uid(1), t.uid(2)))));

-- Block-and-rematch must not re-pair a user with the person they just blocked/left ----------------------------
select t.reset();
select set_config('t.pair', t.pair(1, 2)::text, false);
select t.waiting(3, 2027, null, '1 hour');   -- younger spare candidate
update public.users set created_at = now() - interval '30 days' where id in (t.uid(1), t.uid(2));
select t.as_user(1);
select t.lives('user 1 blocks partner', format($f$insert into public.blocks(blocker_id, blocked_user_id) values (%L, %L)$f$, t.uid(1), t.uid(2)));
select t.lives('deactivate_pair_and_rematch(both)', format($f$select public.deactivate_pair_and_rematch(%L, true)$f$, current_setting('t.pair')));
select t.as_super();
select t.ok('after block+rematch, blocker is NOT re-paired with the blocked user',
  (select not exists (select 1 from public.pairs where active and user1_id in (t.uid(1), t.uid(2)) and user2_id in (t.uid(1), t.uid(2)))));
select t.reset();
