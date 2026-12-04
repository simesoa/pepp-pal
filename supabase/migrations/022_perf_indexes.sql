-- ============================================================
-- Penn Pal – Migration 022: load/perf indexes + rate-limit purge
-- Found by the load test in supabase/tests/perf (see docs/load-testing.md):
--   * pairs had no index on user1_id / user2_id -> match_user(), the admin funnel /
--     summary RPCs and every "has this user been paired?" check seq-scanned pairs
--     (admin_analytics_funnel 23 s, admin_analytics_summary 66 s at 20k users).
--   * several foreign keys had no covering index, so deleting a user/pair
--     (delete_my_account_full, admin_delete_pair) seq-scanned analytics_events,
--     users, pair_reads, blocks, ...
--   * rate_limit_events only purged a user's own rows when that user sends again.
--   * match_user() raced under concurrency: double-paired users and deadlocks (section 4).
-- Idempotent. No behaviour change, no new client-callable surface.
-- NOTE: on a large live database run the CREATE INDEX statements with
-- CREATE INDEX CONCURRENTLY from the SQL editor instead (cannot run in a transaction).
-- ============================================================

-- 1. Matching / analytics hot path ----------------------------------------
create index if not exists pairs_user1_idx on public.pairs (user1_id);
create index if not exists pairs_user2_idx on public.pairs (user2_id);
create index if not exists blocks_blocked_user_idx on public.blocks (blocked_user_id);
-- auto_rematch_inactive(): predicate is coalesce(last_message_at, created_at) < cutoff
create index if not exists pairs_active_activity_idx
  on public.pairs ((coalesce(last_message_at, created_at))) where active;

-- 2. Covering indexes for FK cascades (account / pair deletion) ------------
create index if not exists analytics_events_user_idx on public.analytics_events (user_id) where user_id is not null;
create index if not exists users_pair_id_idx on public.users (pair_id) where pair_id is not null;
create index if not exists pair_reads_user_idx on public.pair_reads (user_id);
create index if not exists pair_reveals_user_idx on public.pair_reveals (user_id);
create index if not exists reports_reporter_idx on public.reports (reporter_id) where reporter_id is not null;
create index if not exists reports_reported_user_idx on public.reports (reported_user_id) where reported_user_id is not null;
create index if not exists safety_flags_sender_idx on public.safety_flags (sender_id) where sender_id is not null;
create index if not exists safety_flags_pair_idx on public.safety_flags (pair_id) where pair_id is not null;
create index if not exists report_evidence_reporter_idx on public.report_evidence (reporter_id) where reporter_id is not null;
create index if not exists report_evidence_reported_idx on public.report_evidence (reported_user_id) where reported_user_id is not null;
create index if not exists admin_actions_target_idx on public.admin_actions (target_user_id) where target_user_id is not null;

-- 3. rate_limit_events growth ---------------------------------------------
-- Time index so the purge below is an index range scan, not a seq scan.
create index if not exists rate_limit_events_created_idx on public.rate_limit_events (created_at);

-- Rows older than the longest window (1 day, register) are dead weight. Schedule with
-- pg_cron (e.g. hourly): select cron.schedule('pp-rate-limit-purge','17 * * * *',
-- $$select public.purge_rate_limit_events()$$);  Batched so a big backlog never holds
-- a long lock. Returns rows deleted. Not callable from the client.
create or replace function public.purge_rate_limit_events(p_days int default 2, p_batch int default 50000)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare v_n bigint := 0; v_c int;
begin
  if p_days is null or p_days < 2 then
    raise exception 'refusing to purge rate-limit events newer than 2 days (longest window is 1 day)';
  end if;
  loop
    delete from public.rate_limit_events
     where id in (select id from public.rate_limit_events
                   where created_at < now() - make_interval(days => p_days)
                   order by created_at limit greatest(p_batch, 1000));
    get diagnostics v_c = row_count;
    v_n := v_n + v_c;
    exit when v_c = 0;
  end loop;
  return v_n;
end;
$$;
revoke all on function public.purge_rate_limit_events(int, int) from public, anon, authenticated;
grant execute on function public.purge_rate_limit_events(int, int) to service_role;


-- 4. match_user(): concurrency fix --------------------------------------------
-- Found by supabase/tests/perf/concurrency.py: with several sessions matching at once,
-- (a) the same waiting user could be picked as partner by two requesters while also
--     matching on their own  => one user in TWO active pairs (breaks the 1:1 promise), and
-- (b) two requesters picking each other deadlocked (40P01).
-- Fix: lock the requester row first (FOR UPDATE, waits), re-check status under the lock, then
-- take the partner with FOR UPDATE SKIP LOCKED (never waits). Every session therefore holds
-- its own row before it touches anyone else's, so no wait cycle can form, and a user that is
-- already being matched is skipped instead of double-booked. Body is otherwise migration 014's.
create or replace function public.match_user(requesting_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_grad_year   int;
  v_status      user_status;
  v_school      text;
  v_same_school boolean;
  v_partner_id  uuid;
  v_pair_id     uuid;
begin
  select grad_year, status, school_domain,
         coalesce((match_prefs ->> 'same_school_only')::boolean, false)
    into v_grad_year, v_status, v_school, v_same_school
  from public.users
  where id = requesting_user_id
  for update;   -- 022: serialise on the requester (see header)

  if v_grad_year is null then
    raise exception 'User % not found', requesting_user_id;
  end if;

  -- Only waiting users can be matched (prevents duplicate pairs).
  if v_status <> 'waiting' then
    return;
  end if;

  select u.id into v_partner_id
  from public.users u
  where u.status = 'waiting'
    and u.grad_year = v_grad_year
    and u.id <> requesting_user_id
    -- my preference
    and (not v_same_school or u.school_domain is not distinct from v_school)
    -- their preference
    and (coalesce((u.match_prefs ->> 'same_school_only')::boolean, false) = false
         or u.school_domain is not distinct from v_school)
    -- never re-pair a blocked user (either direction)
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = requesting_user_id and b.blocked_user_id = u.id)
         or (b.blocker_id = u.id and b.blocked_user_id = requesting_user_id))
    -- never re-pair previous partners (rematch / block / stale / close)
    and not exists (
      select 1 from public.pairs p
      where (p.user1_id = requesting_user_id and p.user2_id = u.id)
         or (p.user1_id = u.id and p.user2_id = requesting_user_id))
  order by u.created_at asc   -- FIFO fairness
  limit 1
  for update of u skip locked;

  if v_partner_id is null then
    return;
  end if;

  insert into public.pairs (user1_id, user2_id)
  values (requesting_user_id, v_partner_id)
  returning id into v_pair_id;

  update public.users
  set status = 'matched', pair_id = v_pair_id
  where id in (requesting_user_id, v_partner_id);
end;
$$;

analyze public.pairs;
