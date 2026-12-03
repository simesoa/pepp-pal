-- ============================================================
-- 010: Moderation & safety  (run after 001–006; idempotent)
--
--  1. Rate limiting      rate_limit_events + enforce_rate_limit(); BEFORE INSERT
--                        trigger on messages; report rate limit; check_rate_limit()
--                        RPC for signup / register_and_match attempts.
--  2. Crisis flagging    detect_crisis_text() + AFTER INSERT trigger -> safety_flags
--                        (admin-only; message is never blocked, partner never told).
--  3. Report retention   reports/report_evidence survive account deletion.
--  4. Message reports    report_conversation(p_pair_id, p_reason, p_message_id).
--  5. Admin actions      warn, mute, close/delete conversation, audit log.
--
-- delete_my_account_full() (005) needs NO change: every FK added/changed here
-- is ON DELETE SET NULL (or CASCADE for per-user data like warnings), so
-- deleting auth.users still succeeds, and reports/evidence/safety flags remain.
-- ============================================================

-- ──────────────────────────────────────────────────────────────
-- 0. Columns / tables
-- ──────────────────────────────────────────────────────────────
alter table public.users
  add column if not exists muted_until timestamptz;

-- Rate limit event log (one row per counted action)
create table if not exists public.rate_limit_events (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.users(id) on delete cascade,
  action     text not null,
  created_at timestamptz not null default now()
);
create index if not exists rate_limit_events_lookup_idx
  on public.rate_limit_events(user_id, action, created_at desc);
alter table public.rate_limit_events enable row level security;  -- no policies: internal only

-- Reports must outlive both users: relax NOT NULL / cascade to SET NULL
alter table public.reports alter column reporter_id drop not null;
alter table public.reports alter column pair_id drop not null;
alter table public.reports drop constraint if exists reports_reporter_id_fkey;
alter table public.reports drop constraint if exists reports_pair_id_fkey;
alter table public.reports
  add constraint reports_reporter_id_fkey
  foreign key (reporter_id) references public.users(id) on delete set null;
alter table public.reports
  add constraint reports_pair_id_fkey
  foreign key (pair_id) references public.pairs(id) on delete set null;
alter table public.reports
  add column if not exists reported_user_id uuid references public.users(id) on delete set null;
alter table public.reports
  add column if not exists message_id uuid;  -- reported message (no FK: messages may be deleted)

-- Direct inserts bypass rate limits + evidence capture; use report_conversation() only
drop policy if exists "reports_insert_own_pair" on public.reports;

-- Evidence snapshot (pseudonymous: senders labelled 'reporter' / 'reported')
create table if not exists public.report_evidence (
  report_id        uuid primary key references public.reports(id) on delete cascade,
  pair_id          uuid,                                              -- plain copy, no FK
  reporter_id      uuid references public.users(id) on delete set null,
  reported_user_id uuid references public.users(id) on delete set null,
  message_id       uuid,
  snapshot         jsonb not null default '[]'::jsonb,
  created_at       timestamptz not null default now()
);
alter table public.report_evidence enable row level security;       -- admin RPC only

-- Crisis flags (admin-only)
create table if not exists public.safety_flags (
  id         uuid primary key default uuid_generate_v4(),
  message_id uuid,                                                    -- no FK (retained)
  pair_id    uuid references public.pairs(id) on delete set null,
  sender_id  uuid references public.users(id) on delete set null,
  excerpt    text not null,
  status     text not null default 'open' check (status in ('open', 'handled', 'dismissed')),
  handled_by uuid references public.users(id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists safety_flags_status_idx on public.safety_flags(status, created_at desc);
alter table public.safety_flags enable row level security;          -- admin RPC only

-- Warnings shown once to the user
create table if not exists public.user_warnings (
  id              uuid primary key default uuid_generate_v4(),
  user_id         uuid not null references public.users(id) on delete cascade,
  message         text not null check (char_length(message) between 1 and 1000),
  issued_by       uuid references public.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  acknowledged_at timestamptz
);
create index if not exists user_warnings_user_idx on public.user_warnings(user_id) where acknowledged_at is null;
alter table public.user_warnings enable row level security;
drop policy if exists "user_warnings_select_own" on public.user_warnings;
create policy "user_warnings_select_own" on public.user_warnings
  for select using (user_id = auth.uid());

-- Admin audit log
create table if not exists public.admin_actions (
  id               uuid primary key default uuid_generate_v4(),
  admin_id         uuid references public.users(id) on delete set null,
  action           text not null,
  target_user_id   uuid references public.users(id) on delete set null,
  target_pair_id   uuid,
  target_report_id uuid,
  details          jsonb,
  created_at       timestamptz not null default now()
);
create index if not exists admin_actions_created_idx on public.admin_actions(created_at desc);
alter table public.admin_actions enable row level security;         -- admin RPC only

-- Internal helper (not callable by clients)
create or replace function public.log_admin_action(
  p_action text, p_user uuid default null, p_pair uuid default null,
  p_report uuid default null, p_details jsonb default null
) returns void
language sql security definer set search_path = public
as $$
  insert into public.admin_actions(admin_id, action, target_user_id, target_pair_id, target_report_id, details)
  values (auth.uid(), p_action, p_user, p_pair, p_report, p_details);
$$;
revoke all on function public.log_admin_action(text, uuid, uuid, uuid, jsonb) from public, anon, authenticated;

-- ──────────────────────────────────────────────────────────────
-- 1. Rate limiting
-- Raises SQLSTATE 'PP429', message 'rate_limited:<action>:<retry_seconds>'.
-- Counts the action in two windows; records one event if allowed.
-- ──────────────────────────────────────────────────────────────
create or replace function public.enforce_rate_limit(
  p_user uuid, p_action text,
  p_max1 int, p_win1 interval,
  p_max2 int default null, p_win2 interval default null
) returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_oldest timestamptz;
  v_retry  int;
begin
  if p_user is null then return; end if;

  delete from public.rate_limit_events
   where user_id = p_user and action = p_action and created_at < now() - interval '2 days';

  -- Window 1 (and optional window 2): oldest event among the newest p_max
  select created_at into v_oldest from public.rate_limit_events
   where user_id = p_user and action = p_action and created_at > now() - p_win1
   order by created_at desc offset (p_max1 - 1) limit 1;
  if found then
    v_retry := greatest(1, ceil(extract(epoch from (v_oldest + p_win1 - now())))::int);
    raise exception 'rate_limited:%:%', p_action, v_retry using errcode = 'PP429';
  end if;

  if p_max2 is not null and p_win2 is not null then
    select created_at into v_oldest from public.rate_limit_events
     where user_id = p_user and action = p_action and created_at > now() - p_win2
     order by created_at desc offset (p_max2 - 1) limit 1;
    if found then
      v_retry := greatest(1, ceil(extract(epoch from (v_oldest + p_win2 - now())))::int);
      raise exception 'rate_limited:%:%', p_action, v_retry using errcode = 'PP429';
    end if;
  end if;

  insert into public.rate_limit_events(user_id, action) values (p_user, p_action);
end;
$$;
revoke all on function public.enforce_rate_limit(uuid, text, int, interval, int, interval) from public, anon, authenticated;

-- Client/RPC-callable gate for attempts that are not tied to a table insert.
-- Actions: 'register' (10/hour, 30/day). Call from register_and_match as
--   perform public.check_rate_limit('register');
create or replace function public.check_rate_limit(p_action text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if p_action = 'register' then
    perform public.enforce_rate_limit(auth.uid(), 'register', 10, interval '1 hour', 30, interval '1 day');
  else
    raise exception 'Unknown rate limit action: %', p_action;
  end if;
end;
$$;
revoke all on function public.check_rate_limit(text) from public, anon;
grant execute on function public.check_rate_limit(text) to authenticated;

-- Messages: mute check + rate limit (20/min, 200/hour)
-- NOTE: deliberately a NEW function name. Migration 009 owns
-- public.messages_before_insert() (client_id / edited_at / deleted_at guard);
-- redefining it here made 009's trigger run the rate limiter too (counting each
-- message twice) and dropped 009's guard.
create or replace function public.messages_enforce_moderation()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_muted timestamptz;
begin
  select muted_until into v_muted from public.users where id = new.sender_id;
  if v_muted is not null and v_muted > now() then
    raise exception 'muted_until:%', to_char(v_muted at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
      using errcode = 'PP403';
  end if;

  perform public.enforce_rate_limit(new.sender_id, 'message', 20, interval '1 minute', 200, interval '1 hour');
  return new;
end;
$$;
drop trigger if exists trg_messages_before_insert on public.messages;
create trigger trg_messages_before_insert
  before insert on public.messages
  for each row execute function public.messages_enforce_moderation();

-- ──────────────────────────────────────────────────────────────
-- 2. Crisis detection
-- CONSERVATIVE phrase list; false positives are acceptable because a flag
-- only queues a row for a human admin — nothing is blocked or sent to the
-- partner. Keep in sync with lib/crisisDetect.ts (\m..\M here == \b..\b there).
-- Known limits: no negation handling ("I don't want to die" still matches),
-- English only, no obfuscation/leetspeak handling.
-- ──────────────────────────────────────────────────────────────
create or replace function public.detect_crisis_text(p_text text)
returns boolean
language sql immutable
as $$
  select coalesce(
    replace(lower(p_text), '’', '''') ~
    '\m(kill(ing)? myself|(end|ending|take|taking) my (own )?life|(want to|wanna) die|wish i (was|were) dead|better off dead|suicid(e|al)|(hurt|hurting|harm|harming) myself|self[- ]harm(ing)?|(don''t|do not|dont) want to (be alive|live anymore|live any more|be here anymore)|no reason to (live|go on)|end it all)\M',
    false);
$$;

create or replace function public.messages_after_insert_flag()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if public.detect_crisis_text(new.content) then
    insert into public.safety_flags(message_id, pair_id, sender_id, excerpt)
    values (new.id, new.pair_id, new.sender_id, left(new.content, 300));
  end if;
  return new;
exception when others then
  raise warning 'crisis flagging failed: %', sqlerrm;  -- never block a message
  return new;
end;
$$;
drop trigger if exists trg_messages_flag_crisis on public.messages;
create trigger trg_messages_flag_crisis
  after insert on public.messages
  for each row execute function public.messages_after_insert_flag();

create or replace function public.admin_get_safety_flags(p_status text default 'open')
returns table(id uuid, message_id uuid, pair_id uuid, excerpt text, status text,
              created_at timestamptz, handled_at timestamptz)
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  return query
    select f.id, f.message_id, f.pair_id, f.excerpt, f.status, f.created_at, f.handled_at
    from public.safety_flags f
    where p_status is null or f.status = p_status
    order by f.created_at desc limit 200;
end;
$$;
grant execute on function public.admin_get_safety_flags(text) to authenticated;

create or replace function public.admin_update_safety_flag(p_flag_id uuid, p_status text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  if p_status not in ('open', 'handled', 'dismissed') then
    raise exception 'Invalid status: %', p_status;
  end if;
  update public.safety_flags
     set status = p_status,
         handled_by = case when p_status = 'open' then null else auth.uid() end,
         handled_at = case when p_status = 'open' then null else now() end
   where id = p_flag_id;
  perform public.log_admin_action('safety_flag_' || p_status, null, null, null, jsonb_build_object('flag_id', p_flag_id));
end;
$$;
grant execute on function public.admin_update_safety_flag(uuid, text) to authenticated;

-- ──────────────────────────────────────────────────────────────
-- 3/4. Reporting with evidence snapshot + optional message id
-- ──────────────────────────────────────────────────────────────
drop function if exists public.report_conversation(uuid, text);

create or replace function public.report_conversation(
  p_pair_id    uuid,
  p_reason     text,
  p_message_id uuid default null
) returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_uid      uuid := auth.uid();
  v_u1       uuid;
  v_u2       uuid;
  v_reported uuid;
  v_report   uuid;
  v_reason   text := btrim(coalesce(p_reason, ''));
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  select user1_id, user2_id into v_u1, v_u2 from public.pairs
   where id = p_pair_id and (user1_id = v_uid or user2_id = v_uid);
  if not found then
    raise exception 'Not a member of this pair';
  end if;
  if char_length(v_reason) = 0 or char_length(v_reason) > 500 then
    raise exception 'Reason must be 1-500 characters';
  end if;
  if p_message_id is not null and not exists (
    select 1 from public.messages where id = p_message_id and pair_id = p_pair_id
  ) then
    raise exception 'Message not found in this conversation';
  end if;

  perform public.enforce_rate_limit(v_uid, 'report', 5, interval '1 hour', 15, interval '1 day');

  v_reported := case when v_u1 = v_uid then v_u2 else v_u1 end;

  insert into public.reports(reporter_id, pair_id, reason, reported_user_id, message_id)
  values (v_uid, p_pair_id, v_reason, v_reported, p_message_id)
  returning id into v_report;

  insert into public.report_evidence(report_id, pair_id, reporter_id, reported_user_id, message_id, snapshot)
  select v_report, p_pair_id, v_uid, v_reported, p_message_id,
         coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id,
           'who', case when t.sender_id = v_uid then 'reporter' else 'reported' end,
           'content', t.content,
           'created_at', t.created_at) order by t.created_at), '[]'::jsonb)
  from (
    select m.id, m.sender_id, m.content, m.created_at
    from public.messages m where m.pair_id = p_pair_id
    order by m.created_at desc limit 50
  ) t;
end;
$$;
revoke all on function public.report_conversation(uuid, text, uuid) from public, anon;
grant execute on function public.report_conversation(uuid, text, uuid) to authenticated;

drop function if exists public.admin_get_reports(text);
create or replace function public.admin_get_reports(p_status text default null)
returns table(
  id uuid, reporter_id uuid, pair_id uuid, reason text, status text,
  created_at timestamptz, reporter_email text, pair_user1_id uuid, pair_user2_id uuid,
  message_id uuid
)
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  return query
    select r.id, r.reporter_id, r.pair_id, r.reason, r.status, r.created_at,
           coalesce(u.email, 'deleted-user@deleted.invalid'),
           p.user1_id, p.user2_id, r.message_id
    from public.reports r
    left join public.users u on u.id = r.reporter_id
    left join public.pairs p on p.id = r.pair_id
    where (p_status is null or r.status = p_status)
    order by r.created_at desc;
end;
$$;
grant execute on function public.admin_get_reports(text) to authenticated;

create or replace function public.admin_get_report_evidence(p_report_id uuid)
returns table(report_id uuid, pair_id uuid, reported_user_id uuid, message_id uuid,
              snapshot jsonb, captured_at timestamptz)
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  return query
    select r.id, r.pair_id, r.reported_user_id, r.message_id,
           coalesce(e.snapshot, '[]'::jsonb), e.created_at
    from public.reports r
    left join public.report_evidence e on e.report_id = r.id
    where r.id = p_report_id;
end;
$$;
grant execute on function public.admin_get_report_evidence(uuid) to authenticated;

-- Audited versions of existing admin RPCs (same signatures as 002)
create or replace function public.admin_update_report_status(p_report_id uuid, p_status text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  if p_status not in ('open', 'reviewed', 'resolved', 'dismissed') then
    raise exception 'Invalid status: %', p_status;
  end if;
  update public.reports set status = p_status where id = p_report_id;
  perform public.log_admin_action('report_' || p_status, null, null, p_report_id);
end;
$$;
grant execute on function public.admin_update_report_status(uuid, text) to authenticated;

create or replace function public.admin_set_ban(p_user_id uuid, p_banned boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_pair_id uuid;
begin
  perform public.assert_admin();
  select pair_id into v_pair_id from public.users where id = p_user_id;

  if p_banned and v_pair_id is not null then
    update public.pairs set active = false where id = v_pair_id and active = true;
    update public.users set status = 'waiting', pair_id = null
     where pair_id = v_pair_id and id <> p_user_id;
  end if;

  update public.users
     set is_banned = p_banned,
         pair_id   = case when p_banned then null else pair_id end,
         status    = case when p_banned then 'waiting' else status end
   where id = p_user_id;
  perform public.log_admin_action(case when p_banned then 'ban' else 'unban' end, p_user_id, v_pair_id);
end;
$$;
grant execute on function public.admin_set_ban(uuid, boolean) to authenticated;

-- admin_get_users gains muted_until
drop function if exists public.admin_get_users(int, int);
create or replace function public.admin_get_users(p_limit int default 50, p_offset int default 0)
returns table(
  id uuid, email text, grad_year int, status user_status, is_banned boolean,
  is_admin boolean, pair_id uuid, created_at timestamptz, muted_until timestamptz
)
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  return query
    select u.id, u.email, u.grad_year, u.status, u.is_banned, u.is_admin,
           u.pair_id, u.created_at, u.muted_until
    from public.users u order by u.created_at desc limit p_limit offset p_offset;
end;
$$;
grant execute on function public.admin_get_users(int, int) to authenticated;

-- ──────────────────────────────────────────────────────────────
-- 5. Admin actions: warn / mute / close / delete conversation / audit log
-- ──────────────────────────────────────────────────────────────
create or replace function public.admin_warn_user(p_user_id uuid, p_message text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  if char_length(btrim(coalesce(p_message, ''))) = 0 then
    raise exception 'Warning message required';
  end if;
  insert into public.user_warnings(user_id, message, issued_by)
  values (p_user_id, left(btrim(p_message), 1000), auth.uid());
  perform public.log_admin_action('warn', p_user_id, null, null, jsonb_build_object('message', left(p_message, 200)));
end;
$$;
grant execute on function public.admin_warn_user(uuid, text) to authenticated;

-- p_hours = 0 clears the mute; max 720 (30 days)
create or replace function public.admin_mute_user(p_user_id uuid, p_hours int)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  if p_hours < 0 or p_hours > 720 then
    raise exception 'Mute hours must be between 0 and 720';
  end if;
  update public.users
     set muted_until = case when p_hours = 0 then null else now() + make_interval(hours => p_hours) end
   where id = p_user_id;
  perform public.log_admin_action(case when p_hours = 0 then 'unmute' else 'mute' end,
                                  p_user_id, null, null, jsonb_build_object('hours', p_hours));
end;
$$;
grant execute on function public.admin_mute_user(uuid, int) to authenticated;

-- Close: deactivate pair, both users back to 'waiting' (history kept).
-- No immediate rematch, to avoid pairing the same two people again.
create or replace function public.admin_close_pair(p_pair_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  if not exists (select 1 from public.pairs where id = p_pair_id) then
    raise exception 'Pair not found';
  end if;
  update public.pairs set active = false where id = p_pair_id;
  update public.users set status = 'waiting', pair_id = null where pair_id = p_pair_id;
  perform public.log_admin_action('close_pair', null, p_pair_id);
end;
$$;
grant execute on function public.admin_close_pair(uuid) to authenticated;

-- Delete: as close, then remove the pair and its messages. Reports about the
-- pair keep their evidence snapshot (reports.pair_id becomes null).
create or replace function public.admin_delete_pair(p_pair_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  if not exists (select 1 from public.pairs where id = p_pair_id) then
    raise exception 'Pair not found';
  end if;
  update public.users set status = 'waiting', pair_id = null where pair_id = p_pair_id;
  delete from public.pairs where id = p_pair_id;
  perform public.log_admin_action('delete_pair', null, p_pair_id);
end;
$$;
grant execute on function public.admin_delete_pair(uuid) to authenticated;

create or replace function public.admin_get_audit_log(p_limit int default 100)
returns table(id uuid, action text, target_user_id uuid, target_pair_id uuid,
              target_report_id uuid, details jsonb, created_at timestamptz)
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  return query
    select a.id, a.action, a.target_user_id, a.target_pair_id, a.target_report_id, a.details, a.created_at
    from public.admin_actions a order by a.created_at desc limit least(p_limit, 500);
end;
$$;
grant execute on function public.admin_get_audit_log(int) to authenticated;

-- ── User-facing: pending warnings + mute state ───────────────
create or replace function public.get_my_pending_warnings()
returns table(id uuid, message text, created_at timestamptz)
language sql security definer set search_path = public
as $$
  select w.id, w.message, w.created_at from public.user_warnings w
  where w.user_id = auth.uid() and w.acknowledged_at is null
  order by w.created_at;
$$;
grant execute on function public.get_my_pending_warnings() to authenticated;

create or replace function public.acknowledge_warning(p_warning_id uuid)
returns void
language sql security definer set search_path = public
as $$
  update public.user_warnings set acknowledged_at = now()
  where id = p_warning_id and user_id = auth.uid() and acknowledged_at is null;
$$;
grant execute on function public.acknowledge_warning(uuid) to authenticated;

create or replace function public.get_my_mute_until()
returns timestamptz
language sql security definer set search_path = public
as $$
  select case when muted_until > now() then muted_until end
  from public.users where id = auth.uid();
$$;
grant execute on function public.get_my_mute_until() to authenticated;
