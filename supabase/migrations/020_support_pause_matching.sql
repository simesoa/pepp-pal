-- ============================================================
-- Penn Pal – Migration 020: in-app support, "take a break" pause mode,
-- richer (soft) matching preferences.
-- Run AFTER 001–015 (idempotent; safe on a live database).
--
-- 1. SUPPORT      support_requests / support_messages / support_canned_replies
--                 user RPCs (submit, list, thread, reply, unread) + admin queue RPCs.
--                 Replies are delivered in-app (no email needed); a generic push
--                 ("You have a reply") is sent through the existing push infra.
-- 2. PAUSE        pause_states + pause_me / resume_me / get_pause_state /
--                 dismiss_welcome_back / get_partner_pause_state.
--                 Paused users: partner sees a generic "taking a break" state (no
--                 reason, no date unless the user opted to share an estimate),
--                 pushes are muted, they are never matched while paused, and the
--                 pair is NEVER treated as stale while either side is paused (and
--                 gets a fresh 14/30-day clock after a pause ends).
-- 3. MATCHING     soft preferences (chronotype, time-zone offset, <=5 interest
--                 tags, chat style) stored in users.match_prefs (jsonb, written only
--                 through RPCs). They are used ONLY as a tie-break among waiting
--                 users who already pass every hard filter; FIFO otherwise; and
--                 ignored for anyone who has waited longer than the admin-set
--                 matching_settings.soft_pref_max_wait_hours (0 = never use them).
--                 Rematch waitlist + honest wait info.
--
-- ANONYMITY NOTES
--  * No RPC here returns another user's id, email, school or preferences, except:
--    get_partner_comm_style() returns the partner's chosen chat style (the user
--    is told in the UI that this one setting is shown to their Pal), and
--    get_partner_pause_state() returns paused yes/no and, only if the partner
--    opted in, an estimated return DATE.
--  * Interest tags / chronotype / time zone are never returned to a partner.
--
-- NOTE: this migration (re)defines match_user(), get_my_pair_staleness(),
-- auto_rematch_inactive() and send_push_to_user(). If another migration also
-- redefines them, merge the bodies (keep: block + previous-partner exclusion
-- from 014, the pause checks here, the soft ordering here).
-- ============================================================

-- ── 0. Settings ──────────────────────────────────────────────
alter table public.matching_settings
  add column if not exists soft_pref_max_wait_hours int not null default 24;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'matching_settings_soft_wait_chk') then
    alter table public.matching_settings
      add constraint matching_settings_soft_wait_chk check (soft_pref_max_wait_hours between 0 and 336);
  end if;
end $$;

-- ============================================================
-- 1. SUPPORT
-- ============================================================
create table if not exists public.support_requests (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references public.users(id) on delete cascade,
  category          text not null check (category in ('question','account','safety','bug','feedback','other')),
  status            text not null default 'open' check (status in ('open','in_progress','resolved','closed')),
  allow_email_reply boolean not null default false,   -- admins may see the account email ONLY if true
  app_version       text check (app_version is null or char_length(app_version) <= 32),
  platform          text check (platform is null or platform in ('ios','android','web','unknown')),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  last_admin_reply_at timestamptz
);
create index if not exists support_requests_user_idx   on public.support_requests (user_id, updated_at desc);
create index if not exists support_requests_queue_idx  on public.support_requests (status, created_at);

create table if not exists public.support_messages (
  id           uuid primary key default gen_random_uuid(),
  request_id   uuid not null references public.support_requests(id) on delete cascade,
  sender       text not null check (sender in ('user','admin')),
  body         text not null check (char_length(btrim(body)) between 1 and 4000),
  admin_id     uuid,                       -- audit only; never returned to the user
  created_at   timestamptz not null default now(),
  read_by_user_at timestamptz
);
create index if not exists support_messages_req_idx on public.support_messages (request_id, created_at);

create table if not exists public.support_canned_replies (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (char_length(title) between 1 and 80),
  body       text not null check (char_length(body) between 1 and 2000),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.support_requests       enable row level security;   -- no policies: RPC-only
alter table public.support_messages       enable row level security;
alter table public.support_canned_replies enable row level security;
revoke all on public.support_requests, public.support_messages, public.support_canned_replies from anon, authenticated;

-- Starter canned replies (generic wording; edit freely in the admin queue).
insert into public.support_canned_replies (title, body)
select v.title, v.body from (values
  ('Thanks – looking into it',
   'Thanks for reaching out. We''re looking into this and will reply here as soon as we know more.'),
  ('Anonymity reassurance',
   'Your Pal never sees your name, email, school or any ID. The only things shared are the messages you send. If you ever feel something has exposed you, tell us here or use Report in the chat menu.'),
  ('Need a new Pal',
   'You can ask for a new Pal any time from the chat menu (⋯ → Block and get a new Pal). You''ll be matched with a different classmate as soon as one is available.'),
  ('Account help',
   'For sign-in or email changes, please use Settings → Account. If that doesn''t work, tell us what you see and we''ll take it from there.'),
  ('Resolved – reopen if needed',
   'We believe this is sorted. If anything is still wrong, just reply here and we''ll pick it back up.')
) as v(title, body)
where not exists (select 1 from public.support_canned_replies);

-- ── user RPCs ──
create or replace function public.submit_support_request(
  p_category text,
  p_message text,
  p_allow_email_reply boolean default false,
  p_app_version text default null,
  p_platform text default null
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_msg text := btrim(coalesce(p_message, ''));
  v_id uuid;
  v_open int;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not exists (select 1 from public.users where id = v_uid) then raise exception 'User not found'; end if;
  if p_category is null or p_category not in ('question','account','safety','bug','feedback','other') then
    raise exception 'invalid category';
  end if;
  if char_length(v_msg) < 3 then raise exception 'message too short'; end if;
  if char_length(v_msg) > 2000 then raise exception 'message too long'; end if;

  select count(*) into v_open from public.support_requests
   where user_id = v_uid and status in ('open','in_progress');
  if v_open >= 5 then raise exception 'too_many_open_requests'; end if;

  -- 5 / hour, 15 / day. SQLSTATE PP429 like every other limited action.
  perform public.enforce_rate_limit(v_uid, 'support', 5, interval '1 hour', 15, interval '1 day');

  insert into public.support_requests (user_id, category, allow_email_reply, app_version, platform)
  values (v_uid, p_category, coalesce(p_allow_email_reply, false),
          nullif(left(btrim(coalesce(p_app_version, '')), 32), ''),
          case when p_platform in ('ios','android','web') then p_platform when p_platform is null then null else 'unknown' end)
  returning id into v_id;
  insert into public.support_messages (request_id, sender, body, read_by_user_at)
  values (v_id, 'user', v_msg, now());
  return v_id;
end $$;

create or replace function public.get_my_support_requests()
returns json
language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  return coalesce((
    select json_agg(x order by x.updated_at desc) from (
      select r.id, r.category, r.status, r.created_at, r.updated_at,
             (select count(*)::int from public.support_messages m
               where m.request_id = r.id and m.sender = 'admin' and m.read_by_user_at is null) as unread,
             (select left(m.body, 80) from public.support_messages m
               where m.request_id = r.id and m.sender = 'user' order by m.created_at limit 1) as preview
        from public.support_requests r
       where r.user_id = auth.uid()
       order by r.updated_at desc limit 50
    ) x), '[]'::json);
end $$;

create or replace function public.get_support_unread_count()
returns int
language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  return (select count(*)::int from public.support_messages m
            join public.support_requests r on r.id = m.request_id
           where r.user_id = auth.uid() and m.sender = 'admin' and m.read_by_user_at is null);
end $$;

-- Own thread only; marks admin replies as read. Never returns admin ids.
create or replace function public.get_support_thread(p_request_id uuid)
returns json
language plpgsql security definer set search_path = public
as $$
declare v_req public.support_requests;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into v_req from public.support_requests where id = p_request_id and user_id = auth.uid();
  if not found then raise exception 'not_found'; end if;
  update public.support_messages set read_by_user_at = now()
   where request_id = p_request_id and sender = 'admin' and read_by_user_at is null;
  return json_build_object(
    'id', v_req.id, 'category', v_req.category, 'status', v_req.status, 'created_at', v_req.created_at,
    'messages', coalesce((select json_agg(json_build_object('id', m.id, 'sender', m.sender, 'body', m.body, 'created_at', m.created_at)
                                           order by m.created_at)
                            from public.support_messages m where m.request_id = v_req.id), '[]'::json));
end $$;

create or replace function public.reply_support_request(p_request_id uuid, p_body text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.support_requests;
  v_body text := btrim(coalesce(p_body, ''));
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into v_req from public.support_requests where id = p_request_id and user_id = v_uid for update;
  if not found then raise exception 'not_found'; end if;
  if v_req.status = 'closed' then raise exception 'request_closed'; end if;
  if char_length(v_body) < 1 then raise exception 'message too short'; end if;
  if char_length(v_body) > 2000 then raise exception 'message too long'; end if;
  if (select count(*) from public.support_messages where request_id = p_request_id) >= 60 then
    raise exception 'thread_full';
  end if;
  perform public.enforce_rate_limit(v_uid, 'support_reply', 20, interval '1 hour', 60, interval '1 day');
  insert into public.support_messages (request_id, sender, body, read_by_user_at)
  values (p_request_id, 'user', v_body, now());
  update public.support_requests
     set updated_at = now(), status = case when status = 'resolved' then 'open' else status end
   where id = p_request_id;
end $$;

-- ── admin RPCs (assert_admin) ──
create or replace function public.admin_list_support_requests(p_status text default null, p_limit int default 50)
returns json
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  if p_status is not null and p_status not in ('open','in_progress','resolved','closed') then
    raise exception 'invalid status';
  end if;
  return coalesce((
    select json_agg(x order by x.sort_open desc, x.created_at) from (
      select r.id, r.category, r.status, r.created_at, r.updated_at, r.app_version, r.platform,
             (select count(*)::int from public.support_messages m where m.request_id = r.id) as message_count,
             (select m.sender from public.support_messages m where m.request_id = r.id
               order by m.created_at desc limit 1) = 'user' as awaiting_reply,
             (select left(m.body, 120) from public.support_messages m where m.request_id = r.id
               order by m.created_at limit 1) as preview,
             case when r.allow_email_reply then (select u.email from public.users u where u.id = r.user_id) end as reply_email,
             (r.status in ('open','in_progress')) as sort_open
        from public.support_requests r
       where p_status is null or r.status = p_status
       order by (r.status in ('open','in_progress')) desc, r.created_at
       limit least(greatest(coalesce(p_limit, 50), 1), 200)
    ) x), '[]'::json);
end $$;

create or replace function public.admin_get_support_thread(p_request_id uuid)
returns json
language plpgsql stable security definer set search_path = public
as $$
declare v_req public.support_requests;
begin
  perform public.assert_admin();
  select * into v_req from public.support_requests where id = p_request_id;
  if not found then raise exception 'not_found'; end if;
  return json_build_object(
    'id', v_req.id, 'category', v_req.category, 'status', v_req.status, 'created_at', v_req.created_at,
    'app_version', v_req.app_version, 'platform', v_req.platform,
    'reply_email', case when v_req.allow_email_reply then (select email from public.users where id = v_req.user_id) end,
    'messages', coalesce((select json_agg(json_build_object('id', m.id, 'sender', m.sender, 'body', m.body, 'created_at', m.created_at)
                                           order by m.created_at)
                            from public.support_messages m where m.request_id = v_req.id), '[]'::json));
end $$;

create or replace function public.admin_reply_support_request(
  p_request_id uuid, p_body text, p_status text default 'in_progress'
) returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_req public.support_requests;
  v_body text := btrim(coalesce(p_body, ''));
begin
  perform public.assert_admin();
  if p_status not in ('open','in_progress','resolved','closed') then raise exception 'invalid status'; end if;
  if char_length(v_body) < 1 or char_length(v_body) > 4000 then raise exception 'invalid body'; end if;
  select * into v_req from public.support_requests where id = p_request_id for update;
  if not found then raise exception 'not_found'; end if;
  insert into public.support_messages (request_id, sender, body, admin_id) values (p_request_id, 'admin', v_body, auth.uid());
  update public.support_requests
     set status = p_status, updated_at = now(), last_admin_reply_at = now()
   where id = p_request_id;
  perform public.log_admin_action('support_reply', v_req.user_id, null, null,
    jsonb_build_object('request_id', p_request_id, 'status', p_status));   -- no message text in the audit log
  -- Generic push only: no content, no category.
  begin
    perform public.send_push_to_user(v_req.user_id, 'You have a reply from Penn Pal support', 'support', false, 0);
  exception when others then
    raise warning 'support push failed: %', sqlerrm;
  end;
end $$;

create or replace function public.admin_set_support_status(p_request_id uuid, p_status text)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_user uuid;
begin
  perform public.assert_admin();
  if p_status not in ('open','in_progress','resolved','closed') then raise exception 'invalid status'; end if;
  update public.support_requests set status = p_status, updated_at = now()
   where id = p_request_id returning user_id into v_user;
  if not found then raise exception 'not_found'; end if;
  perform public.log_admin_action('support_status', v_user, null, null,
    jsonb_build_object('request_id', p_request_id, 'status', p_status));
end $$;

create or replace function public.admin_list_canned_replies()
returns json
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  return coalesce((select json_agg(json_build_object('id', c.id, 'title', c.title, 'body', c.body, 'active', c.active)
                                    order by c.created_at, c.title) from public.support_canned_replies c), '[]'::json);
end $$;

create or replace function public.admin_upsert_canned_reply(p_id uuid, p_title text, p_body text, p_active boolean default true)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_id uuid;
begin
  perform public.assert_admin();
  if p_id is null then
    insert into public.support_canned_replies (title, body, active) values (btrim(p_title), btrim(p_body), coalesce(p_active, true))
    returning id into v_id;
  else
    update public.support_canned_replies set title = btrim(p_title), body = btrim(p_body), active = coalesce(p_active, true)
     where id = p_id returning id into v_id;
    if not found then raise exception 'not_found'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.admin_delete_canned_reply(p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  delete from public.support_canned_replies where id = p_id;
end $$;

-- ============================================================
-- 2. PAUSE / TAKE A BREAK
-- ============================================================
create table if not exists public.pause_states (
  user_id       uuid primary key references public.users(id) on delete cascade,
  paused_at     timestamptz not null default now(),
  resume_at     timestamptz,                         -- null = until the user resumes
  share_return  boolean not null default false,      -- partner may see the estimated return DATE
  ended_at      timestamptz,                         -- set by resume_me / lazy expiry
  welcome_seen  boolean not null default false
);
alter table public.pause_states enable row level security;   -- no policies: RPC-only
revoke all on public.pause_states from anon, authenticated;

-- Internal: is this user paused right now? (expiry is evaluated lazily, no cron needed)
create or replace function public._is_paused(p_user uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.pause_states ps
                  where ps.user_id = p_user and ps.ended_at is null
                    and (ps.resume_at is null or ps.resume_at > now()));
$$;

-- Internal: when did this user's last pause end (explicit resume or expiry)? null if never / still paused.
create or replace function public._pause_clock(p_user uuid)
returns timestamptz
language sql stable security definer set search_path = public
as $$
  select case when ps.ended_at is not null then ps.ended_at
              when ps.resume_at is not null and ps.resume_at <= now() then ps.resume_at end
    from public.pause_states ps where ps.user_id = p_user;
$$;

create or replace function public.pause_me(p_weeks int default null, p_share_return boolean default false)
returns json
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_resume timestamptz;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not exists (select 1 from public.users where id = v_uid) then raise exception 'User not found'; end if;
  if p_weeks is not null and (p_weeks < 1 or p_weeks > 8) then raise exception 'weeks must be between 1 and 8'; end if;
  perform public.enforce_rate_limit(v_uid, 'pause', 10, interval '1 day');
  v_resume := case when p_weeks is null then null else now() + make_interval(weeks => p_weeks) end;
  insert into public.pause_states (user_id, paused_at, resume_at, share_return, ended_at, welcome_seen)
  values (v_uid, now(), v_resume, coalesce(p_share_return, false) and v_resume is not null, null, false)
  on conflict (user_id) do update
    set paused_at = now(), resume_at = excluded.resume_at, share_return = excluded.share_return,
        ended_at = null, welcome_seen = false;
  return public.get_pause_state();
end $$;

create or replace function public.resume_me()
returns json
language plpgsql security definer set search_path = public
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  update public.pause_states set ended_at = now()
   where user_id = v_uid and ended_at is null and (resume_at is null or resume_at > now());
  perform public.match_user(v_uid);   -- a waiting user can be matched again (no-op otherwise)
  return public.get_pause_state();
end $$;

-- Own state only. welcome_back = a pause ended and the user hasn't dismissed the card yet.
create or replace function public.get_pause_state()
returns json
language plpgsql stable security definer set search_path = public
as $$
declare v public.pause_states; v_active boolean;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into v from public.pause_states where user_id = auth.uid();
  if not found then
    return json_build_object('paused', false, 'resume_at', null, 'share_return', false, 'welcome_back', false);
  end if;
  v_active := v.ended_at is null and (v.resume_at is null or v.resume_at > now());
  return json_build_object('paused', v_active,
    'paused_at', case when v_active then v.paused_at end,
    'resume_at', case when v_active then v.resume_at end,
    'share_return', v_active and v.share_return,
    'welcome_back', (not v_active) and not v.welcome_seen);
end $$;

create or replace function public.dismiss_welcome_back()
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  update public.pause_states set welcome_seen = true
   where user_id = auth.uid() and not (ended_at is null and (resume_at is null or resume_at > now()));
end $$;

-- What the PARTNER sees: yes/no, plus an estimated return date only if opted in.
-- inactive_grace: the pair must not show the "silent for 14 days" nudge (a pause is
-- active, or one ended recently). Never returns ids, reasons or the pause start.
create or replace function public.get_partner_pause_state()
returns json
language plpgsql stable security definer set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_p public.pairs;
  v_partner uuid;
  v_ps public.pause_states;
  v_paused boolean := false;
  v_grace boolean := false;
  v_clock timestamptz;
begin
  if v_me is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select p.* into v_p from public.pairs p join public.users u on u.pair_id = p.id
   where u.id = v_me and p.active = true;
  if not found then return json_build_object('paused', false, 'return_date', null, 'inactive_grace', false); end if;
  v_partner := case when v_p.user1_id = v_me then v_p.user2_id else v_p.user1_id end;
  select * into v_ps from public.pause_states where user_id = v_partner;
  v_paused := public._is_paused(v_partner);
  v_grace := v_paused or public._is_paused(v_me)
    or coalesce(public._pause_clock(v_partner), '-infinity') > now() - interval '14 days'
    or coalesce(public._pause_clock(v_me), '-infinity') > now() - interval '14 days';
  return json_build_object(
    'paused', v_paused,
    'return_date', case when v_paused and v_ps.share_return and v_ps.resume_at is not null
                        then to_char(v_ps.resume_at at time zone 'utc', 'YYYY-MM-DD') end,
    'inactive_grace', v_grace);
end $$;

-- Lazy expiry needs no cron; this optional helper just materialises ended_at.
create or replace function public.resume_expired_pauses()
returns int
language plpgsql security definer set search_path = public
as $$
declare r record; n int := 0;
begin
  for r in select user_id, resume_at from public.pause_states where ended_at is null and resume_at <= now() loop
    update public.pause_states set ended_at = r.resume_at where user_id = r.user_id;
    perform public.match_user(r.user_id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Pause mutes push notifications (support replies included; they stay in-app).
create or replace function public.send_push_to_user(
  p_user uuid, p_body text, p_type text, p_respect_presence boolean, p_throttle_seconds int default 0
) returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_prefs   public.push_prefs;
  v_local_h int;
  v_msgs    jsonb;
  v_token   text;
begin
  if coalesce((select value from public.push_config where key = 'enabled'), 'true') = 'false' then
    return;
  end if;
  if public._is_paused(p_user) then return; end if;   -- 020: take-a-break mutes notifications

  select * into v_prefs from public.push_prefs where user_id = p_user;
  if found then
    if not v_prefs.enabled then return; end if;
    if p_respect_presence and v_prefs.last_seen_at is not null
       and v_prefs.last_seen_at > now() - interval '2 minutes' then
      return;
    end if;
    if p_throttle_seconds > 0 and v_prefs.last_pushed_at is not null
       and v_prefs.last_pushed_at > now() - make_interval(secs => p_throttle_seconds) then
      return;
    end if;
    if v_prefs.quiet_start_hour is not null and v_prefs.quiet_end_hour is not null
       and v_prefs.quiet_start_hour <> v_prefs.quiet_end_hour then
      v_local_h := extract(hour from (now() at time zone 'utc') + make_interval(mins => v_prefs.tz_offset_minutes))::int;
      if v_prefs.quiet_start_hour < v_prefs.quiet_end_hour then
        if v_local_h >= v_prefs.quiet_start_hour and v_local_h < v_prefs.quiet_end_hour then return; end if;
      else  -- window wraps midnight, e.g. 22 → 8
        if v_local_h >= v_prefs.quiet_start_hour or v_local_h < v_prefs.quiet_end_hour then return; end if;
      end if;
    end if;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'to', t.token, 'title', 'Penn Pal', 'body', p_body,
           'sound', 'default', 'channelId', 'messages',
           'data', jsonb_build_object('type', p_type))), '[]'::jsonb)
    into v_msgs
  from public.push_tokens t where t.user_id = p_user;

  if jsonb_array_length(v_msgs) = 0 then return; end if;

  insert into public.push_prefs(user_id, last_pushed_at) values (p_user, now())
  on conflict (user_id) do update set last_pushed_at = now();

  select value into v_token from public.push_config where key = 'expo_access_token';

  perform net.http_post(
    url := 'https://exp.host/--/api/v2/push/send',
    body := v_msgs,
    headers := jsonb_strip_nulls(jsonb_build_object(
      'Content-Type', 'application/json',
      'Accept', 'application/json',
      'Authorization', case when v_token is not null then 'Bearer ' || v_token end))
  );
end $$;

-- Staleness: a pair is never stale while either user is paused, and the silence
-- clock restarts when a pause ends (otherwise a 6-week break = instant rematch).
create or replace function public.get_my_pair_staleness()
returns json
language plpgsql stable security definer set search_path = public
as $$
declare
  v_days int;
  v_ref  timestamptz;
  v_stale boolean := false;
  v_silent int := 0;
  v_p public.pairs;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select stale_days into v_days from public.matching_settings where id;
  select p.* into v_p from public.pairs p join public.users u on u.pair_id = p.id
   where u.id = auth.uid() and p.active = true;
  if found then
    v_ref := greatest(coalesce(v_p.last_message_at, v_p.created_at),
                      coalesce(public._pause_clock(v_p.user1_id), '-infinity'),
                      coalesce(public._pause_clock(v_p.user2_id), '-infinity'));
    v_silent := floor(extract(epoch from (now() - v_ref)) / 86400)::int;
    v_stale := v_silent >= coalesce(v_days, 30);
    if v_stale and (public._is_paused(v_p.user1_id) or public._is_paused(v_p.user2_id)) then
      v_stale := false;
    end if;
    -- A completed graduation reveal (migration 008) is final; never stale.
    if v_stale and (select count(*) from public.pair_reveals r where r.pair_id = v_p.id) >= 2 then
      v_stale := false;
    end if;
  end if;
  return json_build_object('stale', v_stale, 'days_silent', v_silent);
end $$;

create or replace function public.auto_rematch_inactive(
  p_days  int     default null,
  p_force boolean default false
)
returns int
language plpgsql security definer set search_path = public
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
      and greatest(coalesce(last_message_at, created_at),
                   coalesce(public._pause_clock(user1_id), '-infinity'),
                   coalesce(public._pause_clock(user2_id), '-infinity'))
          < now() - make_interval(days => v_days)
      and not public._is_paused(user1_id) and not public._is_paused(user2_id)   -- 020: paused pairs are never stale
      and (select count(*) from public.pair_reveals pr where pr.pair_id = pairs.id) < 2
    for update skip locked
  loop
    perform public._rematch_pair(r.id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- ============================================================
-- 3. MATCHING PREFERENCES (soft) + waitlist + honest wait info
-- ============================================================
-- Curated interest tags. Keep in sync with lib/matchPrefs.ts (jest checks it).
create or replace function public.match_interest_options()
returns text[]
language sql immutable set search_path = public
as $$
  select array['music','movies_tv','books','gaming','sports_fitness','outdoors','cooking_food','art_design',
               'tech_coding','science','travel','volunteering','fashion','photography','theater_dance',
               'news_politics','startups_business','wellness','languages','pets'];
$$;

create or replace function public.set_match_soft_prefs(
  p_chronotype text default null,          -- 'early' | 'night' | null
  p_tz_offset_minutes int default null,    -- UTC offset, -720..840
  p_interests text[] default null,         -- <= 5, from match_interest_options()
  p_comm_style text default null           -- 'chatty' | 'steady' | null
) returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_int text[];
  v_new jsonb;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if p_chronotype is not null and p_chronotype not in ('early','night') then raise exception 'invalid chronotype'; end if;
  if p_comm_style is not null and p_comm_style not in ('chatty','steady') then raise exception 'invalid comm style'; end if;
  if p_tz_offset_minutes is not null and (p_tz_offset_minutes < -720 or p_tz_offset_minutes > 840) then
    raise exception 'invalid time zone offset';
  end if;
  select coalesce(array_agg(distinct i), '{}') into v_int from unnest(coalesce(p_interests, '{}')) i;
  if cardinality(v_int) > 5 then raise exception 'at most 5 interests'; end if;
  if exists (select 1 from unnest(v_int) i where i <> all (public.match_interest_options())) then
    raise exception 'unknown interest';
  end if;
  perform public.enforce_rate_limit(v_uid, 'match_prefs', 30, interval '1 hour');

  v_new := jsonb_strip_nulls(jsonb_build_object(
    'chronotype', p_chronotype,
    'tz_offset_minutes', p_tz_offset_minutes,
    'interests', case when cardinality(v_int) > 0 then to_jsonb(v_int) end,
    'comm_style', p_comm_style));
  update public.users
     set match_prefs = (coalesce(match_prefs, '{}'::jsonb) - 'chronotype' - 'tz_offset_minutes' - 'interests' - 'comm_style') || v_new
   where id = v_uid;
  if not found then raise exception 'User not found'; end if;
  perform public.match_user(v_uid);   -- no-op unless waiting
end $$;

-- Own soft prefs only.
create or replace function public.get_my_match_soft_prefs()
returns json
language plpgsql stable security definer set search_path = public
as $$
declare v jsonb; v_wait int;
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select match_prefs into v from public.users where id = auth.uid();
  select soft_pref_max_wait_hours into v_wait from public.matching_settings where id;
  return json_build_object(
    'chronotype', v ->> 'chronotype',
    'tz_offset_minutes', (v ->> 'tz_offset_minutes')::int,
    'interests', coalesce(v -> 'interests', '[]'::jsonb),
    'comm_style', v ->> 'comm_style',
    'waitlisted', coalesce(v ? 'waitlist_since', false),
    'soft_pref_max_wait_hours', coalesce(v_wait, 24));
end $$;

-- The partner's chat style (the one soft preference that is shown to the Pal;
-- the UI tells the user so before they set it). Returns style codes only.
create or replace function public.get_partner_comm_style()
returns json
language plpgsql stable security definer set search_path = public
as $$
declare v_me uuid := auth.uid(); v_p public.pairs; v_partner uuid; v_mine text; v_theirs text;
begin
  if v_me is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select match_prefs ->> 'comm_style' into v_mine from public.users where id = v_me;
  select p.* into v_p from public.pairs p join public.users u on u.pair_id = p.id where u.id = v_me and p.active = true;
  if found then
    v_partner := case when v_p.user1_id = v_me then v_p.user2_id else v_p.user1_id end;
    select match_prefs ->> 'comm_style' into v_theirs from public.users where id = v_partner;
  end if;
  return json_build_object('mine', v_mine, 'theirs', v_theirs);
end $$;

-- Waitlist: an explicit opt-in for a waiting user ("keep me first in line").
-- Waitlisted users are ahead of soft-preference ordering in match_user.
create or replace function public.join_rematch_waitlist()
returns void
language plpgsql security definer set search_path = public
as $$
declare v_uid uuid := auth.uid(); v_status user_status;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select status into v_status from public.users where id = v_uid;
  if v_status is distinct from 'waiting' then raise exception 'not_waiting'; end if;
  update public.users
     set match_prefs = coalesce(match_prefs, '{}'::jsonb)
       || jsonb_build_object('waitlist_since', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
   where id = v_uid and not (coalesce(match_prefs, '{}'::jsonb) ? 'waitlist_since');
  perform public.match_user(v_uid);
end $$;

create or replace function public.leave_rematch_waitlist()
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  update public.users set match_prefs = coalesce(match_prefs, '{}'::jsonb) - 'waitlist_since' where id = auth.uid();
end $$;

-- Honest wait info for a waiting user: how long they have waited, coarse bucket,
-- and the median first-match wait over the last 30 days for their class year
-- (only if >= 5 samples, otherwise null => "not enough data yet").
create or replace function public.get_my_wait_info()
returns json
language plpgsql stable security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid(); v_u public.users; v_median numeric; v_n int;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into v_u from public.users where id = v_uid;
  if not found then return json_build_object('hours_waiting', 0, 'bucket', null, 'median_wait_hours', null, 'waitlisted', false); end if;
  select percentile_cont(0.5) within group (order by w.h), count(*)::int into v_median, v_n
    from (
      select extract(epoch from (p.created_at - u.created_at)) / 3600.0 as h
        from public.users u
        join public.pairs p on u.id in (p.user1_id, p.user2_id)
       where u.grad_year = v_u.grad_year
         and p.created_at > now() - interval '30 days'
         and p.created_at > u.created_at
         and p.id = (select p2.id from public.pairs p2 where u.id in (p2.user1_id, p2.user2_id)
                      order by p2.created_at limit 1)          -- first match only (rematches skew the figure)
    ) w;
  return json_build_object(
    'hours_waiting', case when v_u.status = 'waiting' then floor(extract(epoch from (now() - v_u.created_at)) / 3600)::int else 0 end,
    'bucket', (public.get_wait_estimate() ->> 'bucket'),
    'median_wait_hours', case when v_n >= 5 then round(v_median, 1) end,
    'waitlisted', coalesce(v_u.match_prefs ? 'waitlist_since', false));
end $$;

-- ── match_user: 014 body + pause + soft ordering ──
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
  v_prefs       jsonb;
  v_created     timestamptz;
  v_max_wait    int;
  v_soft        boolean;
  v_chrono      text;
  v_tz          int;
  v_interests   jsonb;
  v_partner_id  uuid;
  v_pair_id     uuid;
begin
  select grad_year, status, school_domain, coalesce(match_prefs, '{}'::jsonb), created_at,
         coalesce((match_prefs ->> 'same_school_only')::boolean, false)
    into v_grad_year, v_status, v_school, v_prefs, v_created, v_same_school
  from public.users
  where id = requesting_user_id;

  if v_grad_year is null then
    raise exception 'User % not found', requesting_user_id;
  end if;

  -- Only waiting users can be matched (prevents duplicate pairs).
  if v_status <> 'waiting' then
    return;
  end if;
  -- 020: a paused user is not matched until they resume.
  if public._is_paused(requesting_user_id) then
    return;
  end if;

  select coalesce(soft_pref_max_wait_hours, 24) into v_max_wait from public.matching_settings where id;
  v_max_wait := coalesce(v_max_wait, 24);
  -- Soft preferences are used only while BOTH the feature is on and the requester
  -- has not waited past the admin limit and is not on the waitlist.
  v_soft := v_max_wait > 0
            and v_created > now() - make_interval(hours => v_max_wait)
            and not (v_prefs ? 'waitlist_since');
  v_chrono := v_prefs ->> 'chronotype';
  v_tz := (v_prefs ->> 'tz_offset_minutes')::int;
  v_interests := coalesce(v_prefs -> 'interests', '[]'::jsonb);

  select u.id into v_partner_id
  from public.users u
  cross join lateral (
    select
      (case when v_chrono is not null and u.match_prefs ->> 'chronotype' = v_chrono then 2 else 0 end)
      + (case when v_tz is not null and u.match_prefs ->> 'tz_offset_minutes' is not null
               and abs((u.match_prefs ->> 'tz_offset_minutes')::int - v_tz) <= 120 then 1 else 0 end)
      + (select count(*)::int
           from jsonb_array_elements_text(coalesce(u.match_prefs -> 'interests', '[]'::jsonb)) i
          where v_interests @> to_jsonb(i)) as score,
      (u.created_at <= now() - make_interval(hours => v_max_wait)
        or coalesce(u.match_prefs, '{}'::jsonb) ? 'waitlist_since') as starved
  ) s
  where u.status = 'waiting'
    and u.grad_year = v_grad_year
    and u.id <> requesting_user_id
    -- my preference
    and (not v_same_school or u.school_domain is not distinct from v_school)
    -- their preference
    and (coalesce((u.match_prefs ->> 'same_school_only')::boolean, false) = false
         or u.school_domain is not distinct from v_school)
    -- 020: never match someone who is taking a break
    and not public._is_paused(u.id)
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
  order by
    s.starved desc,                                        -- waited past the limit / waitlisted: FIFO, prefs ignored
    case when v_soft and not s.starved then s.score else 0 end desc,   -- soft tie-break only among the rest
    u.created_at asc                                       -- FIFO fairness
  limit 1
  for update of u skip locked;

  if v_partner_id is null then
    return;
  end if;

  insert into public.pairs (user1_id, user2_id)
  values (requesting_user_id, v_partner_id)
  returning id into v_pair_id;

  update public.users
  set status = 'matched', pair_id = v_pair_id,
      match_prefs = coalesce(match_prefs, '{}'::jsonb) - 'waitlist_since'
  where id in (requesting_user_id, v_partner_id);
end;
$$;

-- ── admin: soft preference max wait + waitlist summary ──
create or replace function public.admin_set_soft_pref_max_wait(p_hours int)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  if p_hours is null or p_hours < 0 or p_hours > 336 then raise exception 'hours must be between 0 and 336'; end if;
  update public.matching_settings set soft_pref_max_wait_hours = p_hours where id;
  perform public.log_admin_action('set_soft_pref_max_wait', null, null, null, jsonb_build_object('hours', p_hours));
end $$;

-- Counts only (no user ids).
create or replace function public.admin_get_waitlist_summary()
returns json
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  return coalesce((select json_agg(x order by x.grad_year) from (
    select grad_year, count(*)::int as waiting,
           count(*) filter (where match_prefs ? 'waitlist_since')::int as waitlisted
      from public.users where status = 'waiting' group by grad_year) x), '[]'::json);
end $$;

-- ============================================================
-- Grants (014 conventions): nothing callable by default; re-grant only what
-- the client calls. Internal helpers get no client grant.
-- ============================================================
do $$
declare
  r record;
  v_client text[] := array[
    'submit_support_request','get_my_support_requests','get_support_unread_count','get_support_thread','reply_support_request',
    'pause_me','resume_me','get_pause_state','dismiss_welcome_back','get_partner_pause_state',
    'set_match_soft_prefs','get_my_match_soft_prefs','get_partner_comm_style',
    'join_rematch_waitlist','leave_rematch_waitlist','get_my_wait_info',
    'get_my_pair_staleness'];     -- redefined above; keep its client grant
  v_internal text[] := array['_is_paused','_pause_clock','resume_expired_pauses','match_interest_options',
    'match_user','send_push_to_user','auto_rematch_inactive'];
begin
  for r in
    select p.proname, pg_get_function_identity_arguments(p.oid) as args
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and (p.proname = any (v_client) or p.proname = any (v_internal)
            or p.proname in ('admin_list_support_requests','admin_get_support_thread','admin_reply_support_request',
                             'admin_set_support_status','admin_list_canned_replies','admin_upsert_canned_reply',
                             'admin_delete_canned_reply','admin_set_soft_pref_max_wait','admin_get_waitlist_summary'))
  loop
    execute format('revoke all on function public.%I(%s) from public, anon, authenticated', r.proname, r.args);
    if r.proname = any (v_client) or r.proname like 'admin\_%' then
      execute format('grant execute on function public.%I(%s) to authenticated', r.proname, r.args);
    end if;
  end loop;
end $$;
grant execute on function public.auto_rematch_inactive(int, boolean) to service_role;
grant execute on function public.resume_expired_pauses() to service_role;
