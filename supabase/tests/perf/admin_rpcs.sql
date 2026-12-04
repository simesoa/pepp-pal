-- Times each admin analytics RPC (run: psql -d <db> -f admin_rpcs.sql). Needs perf.actors.
\timing on
update public.users set is_admin = true where id = (select user_id from perf.actors where n = 1);
select set_config('request.jwt.claim.sub', (select user_id::text from perf.actors where n = 1), false);
\echo admin_analytics_daily(30d)
select count(*) from public.admin_analytics_daily(current_date - 30, current_date);
\echo admin_analytics_retention(90d)
select count(*) from public.admin_analytics_retention(current_date - 90, current_date);
\echo admin_analytics_funnel(30d)
select count(*) from public.admin_analytics_funnel(current_date - 30, current_date);
\echo admin_analytics_summary(30d)
select count(*) from public.admin_analytics_summary(current_date - 30, current_date);
\echo admin_get_pilot_stats
select count(*) from (select public.admin_get_pilot_stats()) s;
\echo admin_get_users(50)
select count(*) from public.admin_get_users(50, 0);
