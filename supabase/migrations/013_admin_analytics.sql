-- ============================================================
-- Penn Pal – Admin analytics (013)
-- Run after 002/003 (assert_admin, analytics_events). Idempotent.
-- All functions are admin-only (assert_admin()), SECURITY DEFINER,
-- and return aggregates only – never user ids, emails or content.
-- Days are bucketed in UTC. Ranges are capped at 366 days.
-- ============================================================

-- Index to make per-day / per-user message aggregation cheap
create index if not exists messages_created_at_idx on public.messages(created_at);
create index if not exists messages_sender_created_idx on public.messages(sender_id, created_at);
create index if not exists pairs_created_at_idx on public.pairs(created_at);
create index if not exists users_created_at_idx on public.users(created_at);
create index if not exists reports_created_at_idx on public.reports(created_at);

-- Shared range validation ------------------------------------
create or replace function public._analytics_check_range(p_from date, p_to date)
returns void
language plpgsql
immutable
set search_path = public
as $$
begin
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'Invalid date range';
  end if;
  if p_to - p_from > 366 then
    raise exception 'Date range too large (max 366 days)';
  end if;
end;
$$;
revoke all on function public._analytics_check_range(date, date) from public;

-- 1. Daily series --------------------------------------------
create or replace function public.admin_analytics_daily(p_from date, p_to date)
returns table(
  day          date,
  signups      bigint,
  matches      bigint,
  active_pairs bigint,
  messages     bigint,
  reports      bigint
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  perform public.assert_admin();
  perform public._analytics_check_range(p_from, p_to);

  return query
  with days as (
    select d::date as day from generate_series(p_from, p_to, interval '1 day') d
  ),
  su as (
    select (created_at at time zone 'UTC')::date as day, count(*) as n
    from public.users
    where (created_at at time zone 'UTC')::date between p_from and p_to
    group by 1
  ),
  mt as (
    select (created_at at time zone 'UTC')::date as day, count(*) as n
    from public.pairs
    where (created_at at time zone 'UTC')::date between p_from and p_to
    group by 1
  ),
  ms as (
    select (created_at at time zone 'UTC')::date as day,
           count(*) as n,
           count(distinct pair_id) as pairs
    from public.messages
    where (created_at at time zone 'UTC')::date between p_from and p_to
    group by 1
  ),
  rp as (
    select (created_at at time zone 'UTC')::date as day, count(*) as n
    from public.reports
    where (created_at at time zone 'UTC')::date between p_from and p_to
    group by 1
  )
  select d.day,
         coalesce(su.n, 0)::bigint,
         coalesce(mt.n, 0)::bigint,
         coalesce(ms.pairs, 0)::bigint,
         coalesce(ms.n, 0)::bigint,
         coalesce(rp.n, 0)::bigint
  from days d
  left join su on su.day = d.day
  left join mt on mt.day = d.day
  left join ms on ms.day = d.day
  left join rp on rp.day = d.day
  order by d.day;
end;
$$;

-- 2. Retention by signup week --------------------------------
-- A user is "retained at N days" if they sent at least one message
-- in the window [signup + N days, signup + N + 7 days).
-- Percentages are null until every user in the cohort has had the
-- full window (cohort_week + 7 days + N + 7 days <= now()).
create or replace function public.admin_analytics_retention(p_from date, p_to date)
returns table(
  cohort_week date,
  cohort_size bigint,
  retained_7  bigint,
  retained_30 bigint,
  pct_7       numeric,
  pct_30      numeric
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  perform public.assert_admin();
  perform public._analytics_check_range(p_from, p_to);

  return query
  with cohort as (
    select u.id,
           u.created_at,
           date_trunc('week', u.created_at at time zone 'UTC')::date as wk
    from public.users u
    where (u.created_at at time zone 'UTC')::date between p_from and p_to
  ),
  flags as (
    select c.wk,
      exists (select 1 from public.messages m
              where m.sender_id = c.id
                and m.created_at >= c.created_at + interval '7 days'
                and m.created_at <  c.created_at + interval '14 days') as r7,
      exists (select 1 from public.messages m
              where m.sender_id = c.id
                and m.created_at >= c.created_at + interval '30 days'
                and m.created_at <  c.created_at + interval '37 days') as r30
    from cohort c
  )
  select f.wk,
         count(*)::bigint,
         count(*) filter (where f.r7)::bigint,
         count(*) filter (where f.r30)::bigint,
         case when (f.wk + 14) <= (now() at time zone 'UTC')::date
              then round(100.0 * count(*) filter (where f.r7) / count(*), 1) end,
         case when (f.wk + 44) <= (now() at time zone 'UTC')::date
              then round(100.0 * count(*) filter (where f.r30) / count(*), 1) end
  from flags f
  group by f.wk
  order by f.wk;
end;
$$;

-- 3. Funnel ---------------------------------------------------
-- signed up -> matched -> sent a first message -> 7-day active
-- (7-day active = sent a message 7..14 days after signup).
create or replace function public.admin_analytics_funnel(p_from date, p_to date)
returns table(stage text, ord int, users bigint)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  perform public.assert_admin();
  perform public._analytics_check_range(p_from, p_to);

  return query
  with cohort as (
    select u.id, u.created_at
    from public.users u
    where (u.created_at at time zone 'UTC')::date between p_from and p_to
  ),
  f as (
    select c.id,
      exists (select 1 from public.pairs p
              where p.user1_id = c.id or p.user2_id = c.id) as matched,
      exists (select 1 from public.messages m where m.sender_id = c.id) as msg,
      exists (select 1 from public.messages m
              where m.sender_id = c.id
                and m.created_at >= c.created_at + interval '7 days'
                and m.created_at <  c.created_at + interval '14 days') as active7
    from cohort c
  )
  select 'Signed up'::text, 1, count(*)::bigint from f
  union all select 'Matched', 2, count(*) filter (where matched)::bigint from f
  union all select 'First message', 3, count(*) filter (where matched and msg)::bigint from f
  union all select '7-day active', 4, count(*) filter (where matched and msg and active7)::bigint from f
  order by 2;
end;
$$;

-- 4. Summary (time-to-match, report rate) ---------------------
-- time_to_match: for each user's FIRST pair created in range,
-- pair.created_at - user.created_at. Median/p90 in seconds.
-- report_rate_pct: reports filed in range per 100 pairs that
-- exchanged at least one message in range.
create or replace function public.admin_analytics_summary(p_from date, p_to date)
returns table(
  median_match_seconds numeric,
  p90_match_seconds    numeric,
  match_sample         bigint,
  reports              bigint,
  active_pairs         bigint,
  report_rate_pct      numeric
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  perform public.assert_admin();
  perform public._analytics_check_range(p_from, p_to);

  return query
  with ttm as (
    select extract(epoch from (p.created_at - u.created_at)) as secs
    from public.pairs p
    join public.users u on u.id in (p.user1_id, p.user2_id)
    where (p.created_at at time zone 'UTC')::date between p_from and p_to
      and not exists (
        select 1 from public.pairs p2
        where (p2.user1_id = u.id or p2.user2_id = u.id)
          and p2.created_at < p.created_at)
  ),
  rp as (
    select count(*) as n from public.reports r
    where (r.created_at at time zone 'UTC')::date between p_from and p_to
  ),
  ap as (
    select count(distinct m.pair_id) as n from public.messages m
    where (m.created_at at time zone 'UTC')::date between p_from and p_to
  )
  select
    (select round((percentile_cont(0.5) within group (order by secs))::numeric, 0) from ttm),
    (select round((percentile_cont(0.9) within group (order by secs))::numeric, 0) from ttm),
    (select count(*) from ttm)::bigint,
    rp.n::bigint,
    ap.n::bigint,
    case when ap.n > 0 then round(100.0 * rp.n / ap.n, 1) end
  from rp, ap;
end;
$$;

-- Grants -------------------------------------------------------
revoke all on function public.admin_analytics_daily(date, date)     from public;
revoke all on function public.admin_analytics_retention(date, date) from public;
revoke all on function public.admin_analytics_funnel(date, date)    from public;
revoke all on function public.admin_analytics_summary(date, date)   from public;
grant execute on function public.admin_analytics_daily(date, date)     to authenticated;
grant execute on function public.admin_analytics_retention(date, date) to authenticated;
grant execute on function public.admin_analytics_funnel(date, date)    to authenticated;
grant execute on function public.admin_analytics_summary(date, date)  to authenticated;
