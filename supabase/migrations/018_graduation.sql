-- ============================================================
-- Penn Pal – Migration 018: graduation experience
-- Run AFTER 008 (reveal) and 014 (security conventions). Idempotent.
--
--  1. get_journey_summary(p_pair_id)  – "Your Penn Pal journey": counts and
--     dates ONLY, computed server-side for the caller's pair. Never returns
--     message content, partner identity or ids. Gated by the same date as the
--     reveal (_reveal_available_on): before that day it returns only the
--     countdown (available=false, available_on, days_until).
--  2. graduation_reminders + send_graduation_reminders() – one generic push
--     per user, the first time the reveal is open for their pair. The table
--     is the dedupe ledger; an AFTER INSERT trigger hands the row to
--     send_push_to_user (migration 007), so the payload stays generic and
--     quiet hours / push prefs are respected. Run from pg_cron (see bottom)
--     or from admin_send_graduation_reminders().
--
-- Edge cases
--   * Grad years differ: availability uses the LATER year (008 helper).
--   * Rematched during college: the summary covers only the current pair
--     (or, if none, the caller's most recent pair); earlier pairs appear
--     only as a count and a total message count – no identities.
--   * Partner deleted their account: the pair is gone, so there is no
--     summary (has_pair=false) and the client shows a calm close-out.
--   * Deleted messages are not counted.
-- ============================================================

-- ── 1. journey summary ───────────────────────────────────────
create or replace function public.get_journey_summary(p_pair_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid     uuid := auth.uid();
  v_pair    public.pairs%rowtype;
  v_on      date;
  v_end     timestamptz;
  v_sent    int;
  v_recv    int;
  v_first   timestamptz;
  v_streak  int;
  v_exch    int;
  v_gaps    int;
  v_maxgap  int;
  v_miles   jsonb;
  v_earlier_n int;
  v_earlier_m int;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;

  if p_pair_id is null then
    select p.* into v_pair from public.pairs p
     where p.id = (select u.pair_id from public.users u where u.id = v_uid);
    if not found then
      select p.* into v_pair from public.pairs p
       where v_uid in (p.user1_id, p.user2_id)
       order by p.created_at desc limit 1;
    end if;
  else
    select p.* into v_pair from public.pairs p where p.id = p_pair_id;
    if not found or v_uid not in (v_pair.user1_id, v_pair.user2_id) then
      raise exception 'Not a member of this pair';
    end if;
  end if;

  if v_pair.id is null then
    return jsonb_build_object('has_pair', false);
  end if;

  v_on := public._reveal_available_on(v_pair.id);

  -- Same date gate as the reveal: nothing but the countdown before that day.
  if current_date < v_on then
    return jsonb_build_object(
      'has_pair', true, 'available', false,
      'available_on', v_on, 'days_until', (v_on - current_date));
  end if;

  v_end := case when v_pair.active then now()
                else greatest(coalesce(v_pair.last_message_at, v_pair.created_at), v_pair.created_at) end;

  with m as (
    select sender_id, created_at,
           lag(sender_id)  over (order by created_at, id) as prev_sender,
           lag(created_at) over (order by created_at, id) as prev_at
      from public.messages
     where pair_id = v_pair.id and deleted_at is null
  )
  select count(*) filter (where sender_id = v_uid)::int,
         count(*) filter (where sender_id <> v_uid)::int,
         min(created_at),
         count(*) filter (where prev_sender is not null and prev_sender <> sender_id)::int,
         count(*) filter (where prev_at is not null and created_at - prev_at >= interval '7 days')::int,
         coalesce(max(extract(day from created_at - prev_at))::int, 0)
    into v_sent, v_recv, v_first, v_exch, v_gaps, v_maxgap
    from m;

  -- longest run of consecutive (UTC) days on which BOTH of you wrote
  select coalesce(max(n), 0)::int into v_streak from (
    select count(*) as n from (
      select d, d - (row_number() over (order by d))::int as grp from (
        select (created_at at time zone 'utc')::date as d
          from public.messages
         where pair_id = v_pair.id and deleted_at is null
         group by 1 having count(distinct sender_id) = 2
      ) days
    ) g group by grp
  ) runs;

  -- milestones: dates only, in chronological order
  with ranked as (
    select created_at, row_number() over (order by created_at, id) as rn
      from public.messages where pair_id = v_pair.id and deleted_at is null
  ), ms as (
    select 'first_message'::text as key, created_at as at from ranked where rn = 1
    union all select 'messages_100', created_at from ranked where rn = 100
    union all select 'messages_500', created_at from ranked where rn = 500
    union all select 'messages_1000', created_at from ranked where rn = 1000
    union all select 'days_30',  v_pair.created_at + interval '30 days'  where v_pair.created_at + interval '30 days'  <= v_end
    union all select 'days_100', v_pair.created_at + interval '100 days' where v_pair.created_at + interval '100 days' <= v_end
    union all select 'days_365', v_pair.created_at + interval '365 days' where v_pair.created_at + interval '365 days' <= v_end
  )
  select coalesce(jsonb_agg(jsonb_build_object('key', key, 'at', at) order by at), '[]'::jsonb)
    into v_miles from ms;

  -- earlier pairs (after a rematch): counts only, no identities
  select count(*)::int,
         coalesce(sum((select count(*) from public.messages x where x.pair_id = p.id and x.deleted_at is null)), 0)::int
    into v_earlier_n, v_earlier_m
    from public.pairs p
   where p.id <> v_pair.id and v_uid in (p.user1_id, p.user2_id);

  return jsonb_build_object(
    'has_pair',          true,
    'available',         true,
    'available_on',      v_on,
    'pair_active',       v_pair.active,
    'started_on',        v_pair.created_at::date,
    'days_together',     greatest(0, (v_end::date - v_pair.created_at::date)),
    'messages_sent',     v_sent,
    'messages_received', v_recv,
    'first_message_on',  v_first::date,
    'exchanges',         v_exch,
    'longest_reply_streak_days', v_streak,
    'silence_gaps_survived',     v_gaps,
    'longest_silence_days',      v_maxgap,
    'milestones',        v_miles,
    'earlier_pairs',     v_earlier_n,
    'earlier_pairs_messages', v_earlier_m
  );
end;
$$;

-- ── 2. graduation reminder (generic push, once per user+pair) ─
create table if not exists public.graduation_reminders (
  pair_id uuid not null references public.pairs(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  sent_at timestamptz not null default now(),
  primary key (pair_id, user_id)
);
alter table public.graduation_reminders enable row level security;
-- Intentionally no policies: deny all direct client access.
revoke all on public.graduation_reminders from anon, authenticated;

create or replace function public.trg_push_graduation_reminder()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  begin
    -- Generic text only: no partner, school or year information.
    perform public.send_push_to_user(new.user_id, 'Your graduation moment is here. Open Penn Pal when you''re ready.', 'graduation', false, 0);
  exception when others then
    raise warning 'push graduation reminder failed: %', sqlerrm;
  end;
  return new;
end $$;
revoke all on function public.trg_push_graduation_reminder() from public, anon, authenticated;

drop trigger if exists push_on_graduation_reminder on public.graduation_reminders;
create trigger push_on_graduation_reminder after insert on public.graduation_reminders
  for each row execute function public.trg_push_graduation_reminder();

-- Internal: queue one reminder per member of every ACTIVE pair whose reveal
-- opened within the last 14 days. Re-running is a no-op (primary key).
create or replace function public.send_graduation_reminders(p_today date default current_date)
returns int
language plpgsql security definer set search_path = public
as $$
declare v_n int;
begin
  with due as (
    select p.id as pair_id, u as user_id
      from public.pairs p
      cross join lateral unnest(array[p.user1_id, p.user2_id]) as u
     where p.active
       and public._reveal_available_on(p.id) <= p_today
       and public._reveal_available_on(p.id) >= p_today - 14
  ), ins as (
    insert into public.graduation_reminders (pair_id, user_id)
    select pair_id, user_id from due
    on conflict do nothing
    returning 1
  )
  select count(*) into v_n from ins;
  return v_n;
end;
$$;

create or replace function public.admin_send_graduation_reminders()
returns int
language plpgsql security definer set search_path = public
as $$
declare v_n int;
begin
  perform public.assert_admin();
  v_n := public.send_graduation_reminders(current_date);
  perform public.log_admin_action('graduation_reminders_sent', null, null, null, jsonb_build_object('queued', v_n));
  return v_n;
end;
$$;

-- ── grants (migration 014 conventions) ───────────────────────
revoke all on function public.get_journey_summary(uuid) from public, anon, authenticated;
revoke all on function public.send_graduation_reminders(date) from public, anon, authenticated;
revoke all on function public.admin_send_graduation_reminders() from public, anon, authenticated;
grant execute on function public.get_journey_summary(uuid) to authenticated;
grant execute on function public.admin_send_graduation_reminders() to authenticated;

-- ── Optional scheduling (pg_cron; enable the extension first) ──
--   select cron.schedule('penn-pal-graduation-reminders', '0 15 * * *', $$select public.send_graduation_reminders()$$);
