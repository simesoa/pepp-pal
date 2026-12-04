-- ──────────────────────────────────────────────────────────────
-- 019: trust & safety
--   1. Terms / Privacy acceptance record   terms_config, terms_acceptances,
--                                          get_terms_status(), accept_terms()
--   2. Staff roles                         user_roles + assert_role(); existing
--                                          admin_* RPCs re-pointed at it;
--                                          team RPCs with last-admin protection
--   3. Ban evasion                         email normalisation + peppered hash,
--                                          banned_emails, flags (flag, never
--                                          auto-block), ban appeals
--   4. School launch gating                school waitlist + admin school RPCs
-- Idempotent; safe to re-run. Requires 002, 010, 011, 014, 015.
--
-- Privacy: nothing here ever returns another user's identity to a user.
-- Staff RPCs follow the existing admin_* conventions (SECURITY DEFINER, pinned
-- search_path, role check first, explicit grants only to `authenticated`).
-- ──────────────────────────────────────────────────────────────

-- ── 0. Secret pepper + settings (no client access at all) ─────
create table if not exists public.trust_settings (
  id                       boolean primary key default true check (id),
  email_pepper             text not null default encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text || clock_timestamp()::text, 'utf8')), 'hex'),
  evasion_window_minutes   int not null default 60 check (evasion_window_minutes between 1 and 1440)
);
insert into public.trust_settings (id) values (true) on conflict do nothing;
alter table public.trust_settings enable row level security;
revoke all on public.trust_settings from public, anon, authenticated;

-- ── 1. Terms / Privacy acceptance ─────────────────────────────
-- One bundle version for both documents: bumping it makes every user accept
-- again on next launch (client-side blocking sheet). Older clients never call
-- these RPCs and nothing server-side blocks them, so they keep working.
create table if not exists public.terms_config (
  id          boolean primary key default true check (id),
  version     int not null default 1 check (version >= 1),
  updated_at  timestamptz not null default now()
);
insert into public.terms_config (id) values (true) on conflict do nothing;
alter table public.terms_config enable row level security;
revoke all on public.terms_config from public, anon, authenticated;

create table if not exists public.terms_acceptances (
  user_id      uuid not null references public.users(id) on delete cascade,
  doc          text not null check (doc in ('terms', 'privacy')),
  version      int  not null check (version >= 1),
  accepted_at  timestamptz not null default now(),
  platform     text check (platform in ('ios', 'android', 'web')),
  primary key (user_id, doc, version)
);
alter table public.terms_acceptances enable row level security;   -- RPC-only
revoke all on public.terms_acceptances from public, anon, authenticated;

-- Pre-login: the version the signup form is showing. No user data.
create or replace function public.get_terms_version()
returns int
language sql stable security definer set search_path = public
as $$ select version from public.terms_config where id $$;

create or replace function public.get_terms_status()
returns json
language plpgsql stable security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_cur int;
  v_acc int;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  select version into v_cur from public.terms_config where id;
  -- accepted = the highest version at which BOTH documents were accepted
  select coalesce(min(m), 0) into v_acc
    from (select d.doc, coalesce(max(a.version), 0) as m
            from (values ('terms'), ('privacy')) d(doc)
            left join public.terms_acceptances a on a.user_id = v_uid and a.doc = d.doc
           group by d.doc) x;
  return json_build_object('current_version', v_cur, 'accepted_version', v_acc,
                           'needs_acceptance', v_acc < v_cur);
end;
$$;

create or replace function public.accept_terms(p_version int, p_platform text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_cur int;
  v_plat text := case when p_platform in ('ios', 'android', 'web') then p_platform end;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  select version into v_cur from public.terms_config where id;
  if p_version is distinct from v_cur then
    raise exception 'terms_version_outdated' using errcode = 'P0001';
  end if;
  -- a profile row must exist (FK); signup retries this after register_and_match
  if not exists (select 1 from public.users where id = v_uid) then
    raise exception 'profile_missing' using errcode = 'P0001';
  end if;
  insert into public.terms_acceptances (user_id, doc, version, platform)
  select v_uid, d, v_cur, v_plat from unnest(array['terms', 'privacy']) d
  on conflict do nothing;                       -- first acceptance timestamp wins
end;
$$;

create or replace function public.admin_bump_terms_version()
returns int
language plpgsql security definer set search_path = public
as $$
declare v int;
begin
  perform public.assert_admin();
  update public.terms_config set version = version + 1, updated_at = now() where id returning version into v;
  perform public.log_admin_action('terms_version_bump', null, null, null, jsonb_build_object('version', v));
  return v;
end;
$$;

-- ── 2. Staff roles ────────────────────────────────────────────
--   admin              everything
--   moderator          reports, safety flags, user lookup, warn, mute, close pair
--                      (NOT ban/unban, delete, settings, retention, roles, audit log)
--   read_only_analyst  aggregate analytics only (no user-level data)
-- users.is_admin keeps working: it is honoured by assert_admin()/assert_role()
-- and kept in sync with an 'admin' role row.
create table if not exists public.user_roles (
  user_id     uuid primary key references public.users(id) on delete cascade,
  role        text not null check (role in ('admin', 'moderator', 'read_only_analyst')),
  granted_by  uuid references public.users(id) on delete set null,
  granted_at  timestamptz not null default now()
);
alter table public.user_roles enable row level security;          -- RPC-only
revoke all on public.user_roles from public, anon, authenticated;

insert into public.user_roles (user_id, role)
select id, 'admin' from public.users where is_admin
on conflict (user_id) do nothing;

-- Effective role of a user (null = none). is_admin flag counts as admin.
create or replace function public.staff_role_of(p_uid uuid)
returns text
language sql stable security definer set search_path = public
as $$
  select case when u.is_admin then 'admin' else r.role end
    from public.users u left join public.user_roles r on r.user_id = u.id
   where u.id = p_uid;
$$;
revoke all on function public.staff_role_of(uuid) from public, anon, authenticated;

create or replace function public.assert_admin()
returns void
language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is null or public.staff_role_of(auth.uid()) is distinct from 'admin' then
    raise exception 'Forbidden: admin access required';
  end if;
end;
$$;

-- Admin always passes; other roles must be listed.
create or replace function public.assert_role(p_roles text[])
returns void
language plpgsql stable security definer set search_path = public
as $$
declare v_role text := case when auth.uid() is null then null else public.staff_role_of(auth.uid()) end;
begin
  if v_role is null or (v_role <> 'admin' and not (v_role = any (p_roles))) then
    raise exception 'Forbidden: insufficient role';
  end if;
end;
$$;
revoke all on function public.assert_role(text[]) from public, anon, authenticated;

-- Re-point the existing admin_* RPCs. Every function body is otherwise
-- unchanged (pg_get_functiondef), so grants, signatures and behaviour stay.
do $$
declare
  r record; v_def text; v_new text; v_roles text;
begin
  for r in
    select p.oid, p.proname,
           case
             when p.proname in ('admin_get_pilot_stats', 'admin_analytics_daily', 'admin_analytics_retention',
                                'admin_analytics_funnel', 'admin_analytics_summary')
               then 'array[''moderator'', ''read_only_analyst'']'
             when p.proname in ('admin_get_reports', 'admin_get_report_evidence', 'admin_get_report_messages',
                                'admin_update_report_status', 'admin_get_safety_flags', 'admin_update_safety_flag',
                                'admin_get_users', 'admin_warn_user', 'admin_mute_user', 'admin_close_pair',
                                'admin_get_unreviewed_summary')
               then 'array[''moderator'']'
           end as roles
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname like 'admin\_%'
  loop
    continue when r.roles is null;
    v_def := pg_get_functiondef(r.oid);
    v_new := replace(v_def, 'perform public.assert_admin();', format('perform public.assert_role(%s);', r.roles));
    if v_new <> v_def then execute v_new; end if;
  end loop;
end $$;

create or replace function public.get_my_admin_role()
returns text
language sql stable security definer set search_path = public
as $$ select public.staff_role_of(auth.uid()) $$;

create or replace function public.admin_list_roles()
returns table(user_id uuid, email text, role text, granted_at timestamptz, granted_by_email text)
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  return query
    select u.id, u.email, public.staff_role_of(u.id), r.granted_at, g.email
      from public.users u
      left join public.user_roles r on r.user_id = u.id
      left join public.users g on g.id = r.granted_by
     where u.is_admin or r.user_id is not null
     order by public.staff_role_of(u.id), u.email;
end;
$$;

create or replace function public.count_admins()
returns int
language sql stable security definer set search_path = public
as $$
  select count(*)::int from public.users u
   where u.is_admin or exists (select 1 from public.user_roles r where r.user_id = u.id and r.role = 'admin');
$$;
revoke all on function public.count_admins() from public, anon, authenticated;

-- Assign by the e-mail of an existing user. Same generic error whether or not
-- the address exists would hide typos from the admin, so this says so (staff only).
create or replace function public.admin_set_role(p_email text, p_role text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_target uuid;
  v_old    text;
begin
  perform public.assert_admin();
  if p_role not in ('admin', 'moderator', 'read_only_analyst') then
    raise exception 'invalid role';
  end if;
  select id into v_target from public.users where lower(btrim(email)) = lower(btrim(coalesce(p_email, '')));
  if v_target is null then
    raise exception 'user_not_found';
  end if;
  v_old := public.staff_role_of(v_target);
  if v_old = 'admin' and p_role <> 'admin' and public.count_admins() <= 1 then
    raise exception 'last_admin: the last admin cannot be demoted';
  end if;
  insert into public.user_roles (user_id, role, granted_by) values (v_target, p_role, auth.uid())
  on conflict (user_id) do update set role = excluded.role, granted_by = excluded.granted_by, granted_at = now();
  update public.users set is_admin = (p_role = 'admin') where id = v_target and is_admin is distinct from (p_role = 'admin');
  perform public.log_admin_action('role_set', v_target, null, null,
    jsonb_build_object('role', p_role, 'previous', v_old));
end;
$$;

create or replace function public.admin_revoke_role(p_user_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_old text;
begin
  perform public.assert_admin();
  v_old := public.staff_role_of(p_user_id);
  if v_old is null then
    raise exception 'user_has_no_role';
  end if;
  if v_old = 'admin' and public.count_admins() <= 1 then
    raise exception 'last_admin: the last admin cannot be removed';
  end if;
  delete from public.user_roles where user_id = p_user_id;
  update public.users set is_admin = false where id = p_user_id and is_admin;
  perform public.log_admin_action('role_revoked', p_user_id, null, null, jsonb_build_object('previous', v_old));
end;
$$;

-- ── 3. Ban evasion ────────────────────────────────────────────
-- Normalisation: lower-case, trim, drop a "+tag" in the local part. Dots are
-- NOT stripped (.edu providers treat them as significant). No device
-- fingerprinting anywhere.
create or replace function public.normalize_email(p_email text)
returns text
language sql immutable set search_path = public
as $$
  select case
    when p_email is null or position('@' in p_email) = 0 then lower(btrim(p_email))
    else (case when position('+' in split_part(lower(btrim(p_email)), '@', 1)) > 1
               then split_part(split_part(lower(btrim(p_email)), '@', 1), '+', 1)
               else split_part(lower(btrim(p_email)), '@', 1) end)
         || '@' || split_part(lower(btrim(p_email)), '@', 2)
  end;
$$;

-- One-way, peppered (the pepper never leaves the database): a leaked hash column
-- cannot be reversed by guessing student e-mail addresses.
create or replace function public.email_hash(p_email text)
returns text
language sql stable security definer set search_path = public
as $$
  select encode(sha256(convert_to((select email_pepper from public.trust_settings where id) || ':' || public.normalize_email(p_email), 'utf8')), 'hex');
$$;
revoke all on function public.email_hash(text) from public, anon, authenticated;

alter table public.users add column if not exists email_hash text;
create index if not exists users_email_hash_idx on public.users (email_hash);

create table if not exists public.banned_emails (
  id             uuid primary key default gen_random_uuid(),
  email_hash     text not null unique,
  banned_user_id uuid references public.users(id) on delete set null,
  school_domain  text,
  grad_year      int,
  banned_at      timestamptz not null default now(),
  banned_by      uuid references public.users(id) on delete set null
);
alter table public.banned_emails enable row level security;       -- RPC/trigger-only
revoke all on public.banned_emails from public, anon, authenticated;

create table if not exists public.ban_evasion_flags (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references public.users(id) on delete cascade,
  reason         text not null check (reason in ('school_grad_year_after_ban')),
  details        jsonb not null default '{}'::jsonb,
  status         text not null default 'open' check (status in ('open', 'reviewed', 'dismissed')),
  created_at     timestamptz not null default now(),
  handled_by     uuid references public.users(id) on delete set null,
  handled_at     timestamptz,
  unique (user_id, reason)
);
alter table public.ban_evasion_flags enable row level security;   -- RPC/trigger-only
revoke all on public.ban_evasion_flags from public, anon, authenticated;

-- Hash every account; reject re-registration of a banned (normalised) address.
-- A trigger (not only register_and_match) so the direct-insert recovery path and
-- any later redefinition of register_and_match are covered too. The error is
-- deliberately generic: it does not say that the address was banned.
create or replace function public.users_trust_before()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.email_hash := public.email_hash(new.email);
  if tg_op = 'INSERT'
     and exists (select 1 from public.banned_emails b where b.email_hash = new.email_hash)
     and not exists (select 1 from public.users x where x.id = new.id) then
    raise exception 'signup_unavailable' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.users_trust_before() from public, anon, authenticated;
drop trigger if exists trg_users_trust_before on public.users;
create trigger trg_users_trust_before
  before insert or update of email on public.users
  for each row execute function public.users_trust_before();

update public.users set email_hash = public.email_hash(email) where email_hash is null;

-- Explainable pattern, flag only: someone at the SAME school and graduation year
-- signed up within N minutes (trust_settings) after a ban. Never blocks signup.
create or replace function public.users_trust_after()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare v_win int; v_n int; v_mins int;
begin
  select evasion_window_minutes into v_win from public.trust_settings where id;
  select count(*), min(round(extract(epoch from (new.created_at - b.banned_at)) / 60))::int
    into v_n, v_mins
    from public.banned_emails b
   where b.school_domain is not distinct from new.school_domain
     and new.school_domain is not null
     and b.grad_year = new.grad_year
     and b.banned_at <= new.created_at
     and b.banned_at > new.created_at - make_interval(mins => v_win);
  if v_n > 0 then
    insert into public.ban_evasion_flags (user_id, reason, details)
    values (new.id, 'school_grad_year_after_ban',
            jsonb_build_object('window_minutes', v_win, 'recent_bans', v_n, 'minutes_after_ban', v_mins))
    on conflict do nothing;
  end if;
  return null;
exception when others then
  raise warning 'ban evasion check failed: %', sqlerrm;     -- never block signup
  return null;
end;
$$;
revoke all on function public.users_trust_after() from public, anon, authenticated;
drop trigger if exists trg_users_trust_after on public.users;
create trigger trg_users_trust_after after insert on public.users
  for each row execute function public.users_trust_after();

-- Ban (admin only): as 010, plus remember the normalised hash. Unban forgets it.
create or replace function public.admin_set_ban(p_user_id uuid, p_banned boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_pair_id uuid;
  v_u       public.users;
begin
  perform public.assert_admin();
  select * into v_u from public.users where id = p_user_id;
  v_pair_id := v_u.pair_id;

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

  if v_u.id is not null then
    if p_banned then
      insert into public.banned_emails (email_hash, banned_user_id, school_domain, grad_year, banned_by)
      values (public.email_hash(v_u.email), v_u.id, v_u.school_domain, v_u.grad_year, auth.uid())
      on conflict (email_hash) do update
        set banned_user_id = excluded.banned_user_id, banned_at = now(), banned_by = excluded.banned_by;
    else
      delete from public.banned_emails where banned_user_id = v_u.id or email_hash = public.email_hash(v_u.email);
    end if;
  end if;
  perform public.log_admin_action(case when p_banned then 'ban' else 'unban' end, p_user_id, v_pair_id);
end;
$$;

-- Backfill: accounts already banned
insert into public.banned_emails (email_hash, banned_user_id, school_domain, grad_year)
select u.email_hash, u.id, u.school_domain, u.grad_year from public.users u
 where u.is_banned and u.email_hash is not null
on conflict (email_hash) do nothing;

create or replace function public.admin_get_ban_evasion_flags(p_status text default 'open')
returns table(id uuid, user_id uuid, email text, reason text, details jsonb, status text,
              created_at timestamptz, handled_at timestamptz)
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public.assert_role(array['moderator']);
  return query
    select f.id, f.user_id, u.email, f.reason, f.details, f.status, f.created_at, f.handled_at
      from public.ban_evasion_flags f join public.users u on u.id = f.user_id
     where p_status is null or f.status = p_status
     order by f.created_at desc limit 200;
end;
$$;

-- Flagging is review-only: handling a flag never bans anyone (that stays admin-only).
create or replace function public.admin_update_ban_evasion_flag(p_flag_id uuid, p_status text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_role(array['moderator']);
  if p_status not in ('open', 'reviewed', 'dismissed') then
    raise exception 'Invalid status: %', p_status;
  end if;
  update public.ban_evasion_flags
     set status = p_status,
         handled_by = case when p_status = 'open' then null else auth.uid() end,
         handled_at = case when p_status = 'open' then null else now() end
   where id = p_flag_id;
  perform public.log_admin_action('ban_evasion_flag_' || p_status, null, null, null, jsonb_build_object('flag_id', p_flag_id));
end;
$$;

-- Appeals ----------------------------------------------------
create table if not exists public.ban_appeals (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.users(id) on delete cascade,
  message      text not null check (char_length(message) between 1 and 1000),
  status       text not null default 'open' check (status in ('open', 'upheld', 'overturned')),
  response     text check (response is null or char_length(response) <= 500),  -- user-visible
  created_at   timestamptz not null default now(),
  handled_by   uuid references public.users(id) on delete set null,
  handled_at   timestamptz
);
create unique index if not exists ban_appeals_one_open on public.ban_appeals (user_id) where status = 'open';
alter table public.ban_appeals enable row level security;         -- RPC-only
revoke all on public.ban_appeals from public, anon, authenticated;

create or replace function public.submit_appeal(p_message text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_msg text := btrim(coalesce(p_message, ''));
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if not exists (select 1 from public.users where id = v_uid and is_banned) then
    raise exception 'appeal_not_applicable';
  end if;
  if char_length(v_msg) = 0 or char_length(v_msg) > 1000 then
    raise exception 'Message must be 1-1000 characters';
  end if;
  if exists (select 1 from public.ban_appeals where user_id = v_uid and status = 'open') then
    raise exception 'appeal_already_open';
  end if;
  if (select count(*) from public.ban_appeals where user_id = v_uid and created_at > now() - interval '30 days') >= 3 then
    raise exception 'appeal_limit_reached';
  end if;
  insert into public.ban_appeals (user_id, message) values (v_uid, v_msg);
end;
$$;

create or replace function public.get_my_appeal()
returns json
language sql stable security definer set search_path = public
as $$
  select row_to_json(a) from (
    select status, response, created_at, handled_at from public.ban_appeals
     where user_id = auth.uid() order by created_at desc limit 1) a;
$$;

create or replace function public.admin_get_appeals(p_status text default 'open')
returns table(id uuid, user_id uuid, email text, message text, status text, response text,
              created_at timestamptz, handled_at timestamptz)
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public.assert_role(array['moderator']);
  return query
    select a.id, a.user_id, u.email, a.message, a.status, a.response, a.created_at, a.handled_at
      from public.ban_appeals a join public.users u on u.id = a.user_id
     where p_status is null or a.status = p_status
     order by a.created_at desc limit 200;
end;
$$;

-- Deciding an appeal is a ban decision: admin only. 'overturned' lifts the ban.
create or replace function public.admin_resolve_appeal(p_appeal_id uuid, p_decision text, p_response text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_a public.ban_appeals;
begin
  perform public.assert_admin();
  if p_decision not in ('upheld', 'overturned') then
    raise exception 'invalid decision';
  end if;
  select * into v_a from public.ban_appeals where id = p_appeal_id and status = 'open' for update;
  if not found then raise exception 'appeal_not_open'; end if;
  update public.ban_appeals
     set status = p_decision, response = left(nullif(btrim(p_response), ''), 500),
         handled_by = auth.uid(), handled_at = now()
   where id = p_appeal_id;
  if p_decision = 'overturned' then
    perform public.admin_set_ban(v_a.user_id, false);
  end if;
  perform public.log_admin_action('appeal_' || p_decision, v_a.user_id, null, null, jsonb_build_object('appeal_id', p_appeal_id));
end;
$$;

-- ── 4. School launch gating ───────────────────────────────────
-- "Launched" = domain is on the allowlist (011). It only takes effect while
-- strict_domain_mode is on, which the admin screen shows and can toggle.
-- Waitlist: per-school demand count. The e-mail is stored as a peppered hash
-- (dedupe only); the readable address is stored ONLY if the person ticked the
-- "email me when it opens" box.
create table if not exists public.school_waitlist (
  id             uuid primary key default gen_random_uuid(),
  domain         text not null,
  email_hash     text not null,
  contact_email  text,
  created_at     timestamptz not null default now(),
  unique (domain, email_hash)
);
create index if not exists school_waitlist_domain_idx on public.school_waitlist (domain);
alter table public.school_waitlist enable row level security;     -- RPC-only
revoke all on public.school_waitlist from public, anon, authenticated;

-- Pre-login (anon) by necessity: the person has no account yet. Returns nothing
-- about users. Only schools that are really closed can be joined.
create or replace function public.join_school_waitlist(p_email text, p_contact_ok boolean default false)
returns json
language plpgsql security definer set search_path = public
as $$
declare
  v_email  text := lower(btrim(coalesce(p_email, '')));
  v_prob   text := public.email_domain_problem(p_email);
  v_domain text := public.normalize_school_domain(v_email);
begin
  if v_prob is null then
    return json_build_object('ok', true, 'status', 'open');        -- nothing to wait for
  elsif v_prob <> 'not_allowlisted' then
    return json_build_object('ok', false, 'reason', v_prob);
  end if;
  -- crude flood guard: a domain counts at most 200 new entries / hour
  if (select count(*) from public.school_waitlist where domain = v_domain
                                               and created_at > now() - interval '1 hour') >= 200 then
    return json_build_object('ok', true, 'status', 'waitlisted');
  end if;
  insert into public.school_waitlist (domain, email_hash, contact_email)
  values (v_domain, public.email_hash(v_email), case when coalesce(p_contact_ok, false) then public.normalize_email(v_email) end)
  on conflict (domain, email_hash) do update
    set contact_email = case when coalesce(p_contact_ok, false) then excluded.contact_email else public.school_waitlist.contact_email end;
  return json_build_object('ok', true, 'status', 'waitlisted');
end;
$$;

create or replace function public.admin_get_schools()
returns table(domain text, school_name text, launched boolean, blocked boolean,
              users_count bigint, waiting_count bigint, waitlist_count bigint, waitlist_contacts bigint)
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public.assert_role(array['read_only_analyst']);     -- aggregates only
  return query
    with doms as (
      select public.normalize_school_domain('x@' || a.domain) as d from public.email_domain_allowlist a
      union select u.school_domain from public.users u where u.school_domain is not null
      union select w.domain from public.school_waitlist w
    )
    select s.d,
           (select max(a.school_name) from public.email_domain_allowlist a
             where public.normalize_school_domain('x@' || a.domain) = s.d),
           exists (select 1 from public.email_domain_allowlist a where public.normalize_school_domain('x@' || a.domain) = s.d),
           exists (select 1 from public.email_domain_blocklist b where public.normalize_school_domain('x@' || b.domain) = s.d),
           (select count(*) from public.users u where u.school_domain = s.d),
           (select count(*) from public.users u where u.school_domain = s.d and u.status = 'waiting' and not u.is_banned),
           (select count(*) from public.school_waitlist w where w.domain = s.d),
           (select count(*) from public.school_waitlist w where w.domain = s.d and w.contact_email is not null)
      from doms s where s.d is not null
     order by 5 desc, 7 desc, 1;
end;
$$;

create or replace function public.admin_set_school_launch(p_domain text, p_launched boolean, p_name text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare d text := lower(btrim(coalesce(p_domain, '')));
begin
  perform public.assert_admin();
  if d !~ '^[a-z0-9.-]+\.edu$' or d like '%..%' then raise exception 'invalid domain'; end if;
  d := public.normalize_school_domain('x@' || d);
  if p_launched then
    if exists (select 1 from public.email_domain_blocklist b where b.domain = d) then
      raise exception 'domain is blocked';
    end if;
    insert into public.email_domain_allowlist (domain, school_name) values (d, nullif(btrim(p_name), ''))
    on conflict (domain) do update set school_name = coalesce(excluded.school_name, public.email_domain_allowlist.school_name);
  else
    delete from public.email_domain_allowlist where public.normalize_school_domain('x@' || domain) = d;
  end if;
  perform public.log_admin_action(case when p_launched then 'school_launched' else 'school_unlaunched' end,
                                  null, null, null, jsonb_build_object('domain', d));
end;
$$;

-- Readable addresses of people who opted in to be told when their school opens.
create or replace function public.admin_get_waitlist_contacts(p_domain text)
returns table(contact_email text, created_at timestamptz)
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  perform public.log_admin_action('waitlist_contacts_read', null, null, null,
                                  jsonb_build_object('domain', lower(btrim(p_domain))));
  return query select w.contact_email, w.created_at from public.school_waitlist w
   where w.domain = lower(btrim(p_domain)) and w.contact_email is not null order by w.created_at;
end;
$$;

-- ── Grants (014 convention: nothing by default; explicit, authenticated only) ──
do $$
declare f text;
begin
  foreach f in array array[
    'get_terms_status()', 'accept_terms(int, text)', 'admin_bump_terms_version()',
    'get_my_admin_role()', 'admin_list_roles()', 'admin_set_role(text, text)', 'admin_revoke_role(uuid)',
    'admin_set_ban(uuid, boolean)',
    'admin_get_ban_evasion_flags(text)', 'admin_update_ban_evasion_flag(uuid, text)',
    'submit_appeal(text)', 'get_my_appeal()', 'admin_get_appeals(text)', 'admin_resolve_appeal(uuid, text, text)',
    'admin_get_schools()', 'admin_set_school_launch(text, boolean, text)', 'admin_get_waitlist_contacts(text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  -- pre-login: the signup form has no session yet (as check_email_domain in 011)
  foreach f in array array['get_terms_version()', 'join_school_waitlist(text, boolean)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
  -- internal
  revoke all on function public.assert_admin() from public, anon, authenticated;
  revoke all on function public.normalize_email(text) from public, anon, authenticated;
end $$;
