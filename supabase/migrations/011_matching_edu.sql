-- ============================================================
-- Penn Pal – Migration 011: .edu verification, match preferences,
-- stale-pair re-matching, coarse wait estimates.
-- Run in Supabase SQL Editor after 001–006 (idempotent).
--
-- NOTE: this migration (re)defines match_user() and register_and_match().
-- If another migration (e.g. 010 moderation) also redefines match_user(),
-- merge the two bodies – keep the block-exclusion AND the prefs filter.
-- ============================================================

-- 1. Settings (single row) ----------------------------------------------
create table if not exists public.matching_settings (
  id                  boolean primary key default true check (id),  -- single row
  strict_domain_mode  boolean not null default false,  -- true => allowlist only
  auto_rematch_enabled boolean not null default false, -- cron path opt-in
  stale_days          int     not null default 30 check (stale_days between 7 and 365)
);
insert into public.matching_settings (id) values (true) on conflict do nothing;
alter table public.matching_settings enable row level security;  -- no policies: RPC-only

-- 2. Domain lists ---------------------------------------------------------
create table if not exists public.email_domain_blocklist (
  domain text primary key check (domain = lower(domain)),
  reason text,
  created_at timestamptz not null default now()
);
create table if not exists public.email_domain_allowlist (
  domain text primary key check (domain = lower(domain)),
  school_name text,
  created_at timestamptz not null default now()
);
alter table public.email_domain_blocklist enable row level security;
alter table public.email_domain_allowlist enable row level security;

-- Starter blocklist: disposable / fake-looking .edu domains. Extend freely.
insert into public.email_domain_blocklist (domain, reason) values
  ('fake.edu', 'seed: fake domain'),
  ('example.edu', 'seed: reserved example domain'),
  ('mailinator.edu', 'seed: disposable'),
  ('tempmail.edu', 'seed: disposable'),
  ('blocked.edu', 'seed: QA blocked-domain scenario')
on conflict do nothing;

-- Starter allowlist (only used when strict_domain_mode = true).
insert into public.email_domain_allowlist (domain, school_name) values
  ('upenn.edu', 'University of Pennsylvania'),
  ('seas.upenn.edu', 'University of Pennsylvania'),
  ('wharton.upenn.edu', 'University of Pennsylvania'),
  ('test.edu', 'QA test school')
on conflict do nothing;

-- 3. users columns --------------------------------------------------------
alter table public.users add column if not exists school_domain text;
alter table public.users add column if not exists match_prefs jsonb not null default '{}'::jsonb;
create index if not exists users_waiting_match_idx
  on public.users (grad_year, created_at) where status = 'waiting';

-- 4. Helpers ---------------------------------------------------------------
-- cs.upenn.edu -> upenn.edu ; upenn.edu -> upenn.edu
create or replace function public.normalize_school_domain(p_email text)
returns text
language sql immutable
set search_path = public
as $$
  select case
    when p_email is null or position('@' in p_email) = 0 then null
    else (
      select array_to_string(parts[greatest(array_length(parts,1)-1,1):array_length(parts,1)], '.')
      from (select string_to_array(lower(trim(split_part(p_email, '@', 2))), '.') as parts) s
    )
  end;
$$;

-- Returns null if allowed, else a reason code:
--   'format' | 'not_edu' | 'blocked' | 'not_allowlisted'
create or replace function public.email_domain_problem(p_email text)
returns text
language plpgsql stable
set search_path = public
as $$
declare
  v_email  text := lower(trim(coalesce(p_email, '')));
  v_domain text;
  v_root   text;
  v_strict boolean;
begin
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then return 'format'; end if;
  v_domain := split_part(v_email, '@', 2);
  v_root := public.normalize_school_domain(v_email);
  if v_domain !~ '\.edu$' then return 'not_edu'; end if;
  if exists (select 1 from public.email_domain_blocklist b
             where b.domain in (v_domain, v_root)) then
    return 'blocked';
  end if;
  select strict_domain_mode into v_strict from public.matching_settings where id;
  if coalesce(v_strict, false) and not exists (
       select 1 from public.email_domain_allowlist a where a.domain in (v_domain, v_root)) then
    return 'not_allowlisted';
  end if;
  return null;
end;
$$;

-- Public pre-check for the signup form (no identity leak: only ok + reason).
create or replace function public.check_email_domain(p_email text)
returns json
language plpgsql stable
security definer
set search_path = public
as $$
declare v_problem text := public.email_domain_problem(p_email);
begin
  return json_build_object('ok', v_problem is null, 'reason', v_problem);
end;
$$;
revoke all on function public.check_email_domain(text) from public;
grant execute on function public.check_email_domain(text) to anon, authenticated;

-- 5. Trigger: always derive school_domain from email; reject bad domains on insert
create or replace function public.users_enforce_domain()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_problem text;
begin
  new.school_domain := public.normalize_school_domain(new.email);
  if tg_op = 'INSERT' then
    v_problem := public.email_domain_problem(new.email);
    if v_problem is not null then
      raise exception 'email_domain_not_allowed:%', v_problem using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_users_enforce_domain on public.users;
create trigger trg_users_enforce_domain
  before insert or update of email, school_domain on public.users
  for each row execute function public.users_enforce_domain();

-- Backfill (trigger recomputes school_domain on the no-op email update)
update public.users set email = email where school_domain is null;

-- 6. match_user(): same FIFO / SKIP LOCKED, plus preferences ---------------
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
  where id = requesting_user_id;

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
  order by u.created_at asc   -- FIFO fairness
  limit 1
  for update skip locked;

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

-- 7. register_and_match(): server-side domain enforcement -------------------
create or replace function public.register_and_match(
  p_grad_year int,
  p_prompt    text default null
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid     uuid := auth.uid();
  v_email   text;
  v_problem text;
  v_status  user_status;
  v_pair_id uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  if p_grad_year < 2024 or p_grad_year > 2040 then
    raise exception 'Invalid grad_year: %', p_grad_year;
  end if;

  -- Migration 010 rate limit (10/hour, 30/day) – was never wired in by 010.
  perform public.check_rate_limit('register');

  select email into v_email from auth.users where id = v_uid;

  v_problem := public.email_domain_problem(v_email);
  if v_problem is not null then
    raise exception 'email_domain_not_allowed:%', v_problem using errcode = 'P0001';
  end if;

  insert into public.users (id, email, grad_year, prompt, status)
  values (v_uid, v_email, p_grad_year, p_prompt, 'waiting')
  on conflict (id) do update
    set grad_year = excluded.grad_year,
        prompt    = excluded.prompt;

  perform public.match_user(v_uid);

  select status, pair_id into v_status, v_pair_id from public.users where id = v_uid;
  return json_build_object('status', v_status, 'pair_id', v_pair_id);
end;
$$;
grant execute on function public.register_and_match(int, text) to authenticated;

-- 8. Match preferences -----------------------------------------------------
create or replace function public.set_match_prefs(p_same_school_only boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  update public.users
  set match_prefs = jsonb_set(coalesce(match_prefs, '{}'::jsonb), '{same_school_only}',
                              to_jsonb(coalesce(p_same_school_only, false)))
  where id = auth.uid();
  perform public.match_user(auth.uid());   -- no-op unless waiting
end;
$$;
revoke all on function public.set_match_prefs(boolean) from public;
grant execute on function public.set_match_prefs(boolean) to authenticated;

-- Own prefs only; never returns school_domain of anyone.
create or replace function public.get_my_match_prefs()
returns json
language sql stable
security definer
set search_path = public
as $$
  select json_build_object(
    'same_school_only', coalesce((match_prefs ->> 'same_school_only')::boolean, false))
  from public.users where id = auth.uid();
$$;
revoke all on function public.get_my_match_prefs() from public;
grant execute on function public.get_my_match_prefs() to authenticated;

-- 9. Coarse wait estimate (bucket only, never counts) ----------------------
-- buckets: 'imminent' | 'short' (< ~1 day) | 'medium' (a few days) | 'long' (a week+)
create or replace function public.get_wait_estimate()
returns json
language plpgsql stable
security definer
set search_path = public
as $$
declare
  v_year   int;
  v_school text;
  v_same   boolean;
  v_compat int;
  v_recent int;
  v_bucket text;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  select grad_year, school_domain,
         coalesce((match_prefs ->> 'same_school_only')::boolean, false)
    into v_year, v_school, v_same
  from public.users where id = auth.uid();
  if v_year is null then return json_build_object('bucket', 'medium'); end if;

  select count(*) into v_compat
  from public.users u
  where u.status = 'waiting' and u.grad_year = v_year and u.id <> auth.uid()
    and (not v_same or u.school_domain is not distinct from v_school);

  -- arrivals in the last 14 days for the same class = demand signal
  select count(*) into v_recent
  from public.users u
  where u.grad_year = v_year and u.created_at > now() - interval '14 days'
    and u.id <> auth.uid()
    and (not v_same or u.school_domain is not distinct from v_school);

  v_bucket := case
    when v_compat > 0 then 'imminent'
    when v_recent >= 10 then 'short'
    when v_recent >= 3 then 'medium'
    else 'long' end;
  return json_build_object('bucket', v_bucket);
end;
$$;
revoke all on function public.get_wait_estimate() from public;
grant execute on function public.get_wait_estimate() to authenticated;

-- 10. Retry matching for the caller (e.g. after changing prefs) ------------
create or replace function public.try_match_me()
returns json
language plpgsql
security definer
set search_path = public
as $$
declare v_status user_status; v_pair uuid;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  perform public.match_user(auth.uid());
  select status, pair_id into v_status, v_pair from public.users where id = auth.uid();
  return json_build_object('status', v_status, 'pair_id', v_pair);
end;
$$;
revoke all on function public.try_match_me() from public;
grant execute on function public.try_match_me() to authenticated;

-- 11. Stale pairs -----------------------------------------------------------
-- Caller's own pair status. Returns only { stale, days_silent } – no partner info.
create or replace function public.get_my_pair_staleness()
returns json
language plpgsql stable
security definer
set search_path = public
as $$
declare
  v_days int;
  v_ref  timestamptz;
  v_stale boolean := false;
  v_silent int := 0;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  select stale_days into v_days from public.matching_settings where id;
  select coalesce(p.last_message_at, p.created_at) into v_ref
  from public.pairs p
  join public.users u on u.pair_id = p.id
  where u.id = auth.uid() and p.active = true;
  if v_ref is not null then
    v_silent := floor(extract(epoch from (now() - v_ref)) / 86400)::int;
    v_stale := v_silent >= coalesce(v_days, 30);
    -- A completed graduation reveal (migration 008: both users opted in) is
    -- final; never treat that pair as stale / auto-rematch it.
    if v_stale and (select count(*) from public.pair_reveals r
                    join public.users uu on uu.id = auth.uid()
                    where r.pair_id = uu.pair_id) >= 2 then
      v_stale := false;
    end if;
  end if;
  return json_build_object('stale', v_stale, 'days_silent', v_silent);
end;
$$;
revoke all on function public.get_my_pair_staleness() from public;
grant execute on function public.get_my_pair_staleness() to authenticated;

-- Internal: deactivate one stale pair and return both users to waiting.
create or replace function public._rematch_pair(p_pair_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v1 uuid; v2 uuid;
begin
  update public.pairs set active = false
  where id = p_pair_id and active = true
  returning user1_id, user2_id into v1, v2;
  if v1 is null then return; end if;
  update public.users set status = 'waiting', pair_id = null
  where id in (v1, v2) and pair_id = p_pair_id;
  perform public.match_user(v1);
  perform public.match_user(v2);
end;
$$;
revoke all on function public._rematch_pair(uuid) from public;

-- Explicit user opt-in path: caller confirms they want a new Penn Pal and
-- their pair has been silent for >= stale_days.
create or replace function public.rematch_if_stale()
returns json
language plpgsql
security definer
set search_path = public
as $$
declare v_pair uuid; v_s json; v_status user_status; v_new uuid;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  v_s := public.get_my_pair_staleness();
  if not (v_s ->> 'stale')::boolean then
    raise exception 'Pair is not inactive';
  end if;
  select pair_id into v_pair from public.users where id = auth.uid();
  perform public._rematch_pair(v_pair);
  select status, pair_id into v_status, v_new from public.users where id = auth.uid();
  return json_build_object('status', v_status, 'pair_id', v_new);
end;
$$;
revoke all on function public.rematch_if_stale() from public;
grant execute on function public.rematch_if_stale() to authenticated;

-- Cron path: re-pairs every stale pair without user action. Does nothing
-- unless an admin enabled matching_settings.auto_rematch_enabled (or p_force).
-- Returns the number of pairs processed. Not callable from the client.
create or replace function public.auto_rematch_inactive(
  p_days  int     default null,
  p_force boolean default false
)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_set  public.matching_settings;
  v_days int;
  r      record;
  n      int := 0;
begin
  select * into v_set from public.matching_settings where id;
  if not coalesce(v_set.auto_rematch_enabled, false) and not p_force then
    return 0;
  end if;
  v_days := coalesce(p_days, v_set.stale_days, 30);

  for r in
    select id from public.pairs
    where active = true
      and coalesce(last_message_at, created_at) < now() - make_interval(days => v_days)
      and (select count(*) from public.pair_reveals pr where pr.pair_id = pairs.id) < 2
    for update skip locked
  loop
    perform public._rematch_pair(r.id);
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function public.auto_rematch_inactive(int, boolean) from public;
grant execute on function public.auto_rematch_inactive(int, boolean) to service_role;

-- 12. Admin controls (use assert_admin() from migration 002) ---------------
create or replace function public.admin_get_matching_settings()
returns json
language plpgsql stable
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  return (select row_to_json(s) from public.matching_settings s where id);
end;
$$;

create or replace function public.admin_set_matching_settings(
  p_strict_domain_mode boolean default null,
  p_auto_rematch_enabled boolean default null,
  p_stale_days int default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  update public.matching_settings set
    strict_domain_mode   = coalesce(p_strict_domain_mode, strict_domain_mode),
    auto_rematch_enabled = coalesce(p_auto_rematch_enabled, auto_rematch_enabled),
    stale_days           = coalesce(p_stale_days, stale_days)
  where id;
end;
$$;

-- p_list: 'allow' | 'block'
create or replace function public.admin_set_domain_rule(
  p_domain text, p_list text, p_remove boolean default false, p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare d text := lower(trim(p_domain));
begin
  perform public.assert_admin();
  if d is null or d = '' then raise exception 'domain required'; end if;
  if p_list = 'block' then
    if p_remove then delete from public.email_domain_blocklist where domain = d;
    else insert into public.email_domain_blocklist (domain, reason) values (d, p_note)
         on conflict (domain) do update set reason = excluded.reason; end if;
  elsif p_list = 'allow' then
    if p_remove then delete from public.email_domain_allowlist where domain = d;
    else insert into public.email_domain_allowlist (domain, school_name) values (d, p_note)
         on conflict (domain) do update set school_name = excluded.school_name; end if;
  else
    raise exception 'p_list must be allow or block';
  end if;
end;
$$;

revoke all on function public.admin_get_matching_settings() from public;
revoke all on function public.admin_set_matching_settings(boolean, boolean, int) from public;
revoke all on function public.admin_set_domain_rule(text, text, boolean, text) from public;
grant execute on function public.admin_get_matching_settings() to authenticated;
grant execute on function public.admin_set_matching_settings(boolean, boolean, int) to authenticated;
grant execute on function public.admin_set_domain_rule(text, text, boolean, text) to authenticated;

-- ============================================================
-- OPTIONAL: schedule the cron path (Supabase → Database → Extensions →
-- enable pg_cron, then run once):
--   select cron.schedule('penn-pal-auto-rematch', '17 4 * * *',
--                        $$select public.auto_rematch_inactive()$$);
-- and opt in:  select public.admin_set_matching_settings(null, true, null);
--   (or as postgres in the SQL editor:
--    update public.matching_settings set auto_rematch_enabled = true;)
-- Unschedule: select cron.unschedule('penn-pal-auto-rematch');
-- ============================================================
