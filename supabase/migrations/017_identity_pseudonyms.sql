-- ============================================================
-- Penn Pal – Migration 017: generated pseudonyms + optional school visibility
-- Run AFTER 001–016. Idempotent.
--
-- ANONYMITY RULES (enforced here, tested in tests/97_identity.sql):
--   * A user's partner only ever sees: alias ("Quiet Fox"), a numeric mark seed,
--     and — under the rules below — a school label + monogram. Never email,
--     user id, grad year or domain. get_partner_card() is the ONLY partner-facing
--     path; the clients have no SELECT on other users' rows (users_select_own).
--   * Aliases are generated server-side from curated word lists with random(),
--     never from name/email. There are no free-text display names.
--   * School visibility (users.show_school, default 'off'):
--       off    -> never shown
--       mutual -> shown right away when BOTH users chose 'mutual'
--       reveal -> shown only after the graduation reveal is mutual
--     School is shown iff BOTH users are not 'off' AND (both are 'mutual' OR the
--     pair has revealed) AND the partner's school has >= min_school_users users
--     (identity_settings; floor 5) so a small school can't identify a person.
--     The caller is never told which mode the partner chose.
-- ============================================================

-- ── 1. Columns ───────────────────────────────────────────────
alter table public.users add column if not exists alias      text;
alter table public.users add column if not exists alias_mark int;
alter table public.users add column if not exists show_school text not null default 'off';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'users_show_school_check') then
    alter table public.users add constraint users_show_school_check
      check (show_school in ('off', 'mutual', 'reveal'));
  end if;
end $$;

-- ── 2. Settings + alias audit log (RLS on, no policies, no client grants) ──
create table if not exists public.identity_settings (
  id                   boolean primary key default true check (id),
  min_school_users     int not null default 25 check (min_school_users between 5 and 100000),
  max_regens_per_month int not null default 3  check (max_regens_per_month between 0 and 30),
  updated_at           timestamptz not null default now()
);
insert into public.identity_settings (id) values (true) on conflict (id) do nothing;
alter table public.identity_settings enable row level security;
revoke all on public.identity_settings from anon, authenticated;

create table if not exists public.alias_history (
  id         bigserial primary key,
  user_id    uuid not null references public.users(id) on delete cascade,
  old_alias  text,
  new_alias  text not null,
  reason     text not null check (reason in ('assign', 'regenerate', 'admin')),
  created_at timestamptz not null default now()
);
create index if not exists alias_history_user_idx on public.alias_history(user_id, created_at desc);
create index if not exists users_alias_idx on public.users(lower(alias));
alter table public.alias_history enable row level security;
revoke all on public.alias_history from anon, authenticated;
revoke all on sequence public.alias_history_id_seq from anon, authenticated;

-- ── 3. Generation ────────────────────────────────────────────
-- Curated, neutral, non-offensive: gentle adjectives x nature/animal/object nouns.
-- 64 x 64 = 4096 combos. Collisions across users are fine (a partner only ever
-- sees ONE alias); we only avoid identical aliases within a pair.
create or replace function public._alias_generate()
returns text
language plpgsql volatile security definer set search_path = public
as $$
declare
  adj text[] := array[
    'Quiet','Gentle','Brave','Calm','Bright','Cozy','Curious','Clever','Daring','Eager','Fuzzy','Golden',
    'Happy','Humble','Jolly','Kind','Lively','Lucky','Mellow','Merry','Nimble','Patient','Peaceful','Plucky',
    'Polite','Radiant','Sleepy','Snowy','Soft','Sunny','Steady','Swift','Tidy','Warm','Wise','Witty',
    'Zesty','Amber','Azure','Misty','Mossy','Rosy','Silver','Starry','Breezy','Dapper','Hopeful','Cheery',
    'Crisp','Dreamy','Earnest','Friendly','Glowing','Hazy','Honest','Keen','Lunar','Velvet','Wandering','Woolly',
    'Spry','Tranquil','Vivid','Whimsical'];
  nou text[] := array[
    'Fox','Owl','Otter','Heron','Finch','Wren','Robin','Sparrow','Lark','Swan','Deer','Hare',
    'Badger','Beaver','Panda','Koala','Lynx','Seal','Dolphin','Turtle','Gecko','Newt','Moth','Cricket',
    'Firefly','Maple','Willow','Aspen','Birch','Cedar','Clover','Fern','Moss','Pebble','River','Brook',
    'Meadow','Harbor','Lantern','Compass','Kettle','Acorn','Thistle','Poppy','Daisy','Pine','Comet','Cloud',
    'Breeze','Tide','Ember','Lagoon','Canyon','Summit','Prairie','Orchard','Marble','Button','Biscuit','Pumpkin',
    'Walnut','Quill','Teacup','Sunbeam'];
begin
  return adj[1 + floor(random() * array_length(adj, 1))::int] || ' ' ||
         nou[1 + floor(random() * array_length(nou, 1))::int];
end;
$$;
revoke all on function public._alias_generate() from public, anon, authenticated;

-- Pick an alias that differs from the partner's (best effort, 5 tries).
create or replace function public._alias_for_user(p_user uuid)
returns text
language plpgsql volatile security definer set search_path = public
as $$
declare v_alias text; v_partner_alias text; i int;
begin
  select o.alias into v_partner_alias
    from public.pairs p
    join public.users o on o.id = case when p.user1_id = p_user then p.user2_id else p.user1_id end
   where p_user in (p.user1_id, p.user2_id) and p.active
   limit 1;
  for i in 1..5 loop
    v_alias := public._alias_generate();
    exit when v_partner_alias is null or lower(v_partner_alias) <> lower(v_alias);
  end loop;
  return v_alias;
end;
$$;
revoke all on function public._alias_for_user(uuid) from public, anon, authenticated;

-- New users get an alias automatically (runs as definer; clients cannot set it).
create or replace function public._users_assign_alias()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.alias      := public._alias_generate();      -- ignore anything the client supplied
  new.alias_mark := floor(random() * 1000000)::int;
  return new;
end;
$$;
revoke all on function public._users_assign_alias() from public, anon, authenticated;

create or replace function public._users_log_alias()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.alias_history(user_id, old_alias, new_alias, reason) values (new.id, null, new.alias, 'assign');
  return new;
end;
$$;
revoke all on function public._users_log_alias() from public, anon, authenticated;

drop trigger if exists users_assign_alias on public.users;
create trigger users_assign_alias before insert on public.users
  for each row execute function public._users_assign_alias();
drop trigger if exists users_log_alias on public.users;
create trigger users_log_alias after insert on public.users
  for each row execute function public._users_log_alias();

-- Backfill existing users (idempotent: only rows without an alias).
do $$
declare r record; v_alias text;
begin
  for r in select id from public.users where alias is null loop
    v_alias := public._alias_generate();
    update public.users set alias = v_alias, alias_mark = floor(random() * 1000000)::int where id = r.id;
    insert into public.alias_history(user_id, old_alias, new_alias, reason) values (r.id, null, v_alias, 'assign');
  end loop;
end $$;

-- ── 4. School label + monogram (no logos / trademarks) ───────
create or replace function public._school_label(p_domain text)
returns text
language sql stable security definer set search_path = public
as $$
  select coalesce(
    (select a.school_name from public.email_domain_allowlist a
      where a.domain = p_domain and a.school_name is not null limit 1),
    p_domain);
$$;
revoke all on function public._school_label(text) from public, anon, authenticated;

-- "University of Pennsylvania" -> "UP"; domain-ish "upenn.edu" -> "UP". 1–3 letters.
create or replace function public._school_monogram(p_label text)
returns text
language plpgsql immutable set search_path = public
as $$
declare v_words text[]; v_out text := ''; w text;
begin
  if p_label is null or btrim(p_label) = '' then return null; end if;
  if position(' ' in btrim(p_label)) = 0 then
    return upper(left(regexp_replace(p_label, '[^A-Za-z]', '', 'g'), 2));
  end if;
  v_words := regexp_split_to_array(regexp_replace(btrim(p_label), '[^A-Za-z ]', '', 'g'), '\s+');
  foreach w in array v_words loop
    if w <> '' and lower(w) not in ('of','the','and','at','in','for') then v_out := v_out || upper(left(w, 1)); end if;
  end loop;
  return nullif(left(v_out, 3), '');
end;
$$;
revoke all on function public._school_monogram(text) from public, anon, authenticated;

-- ── 5. get_partner_card(pair) — the only partner-facing identity path ──
create or replace function public.get_partner_card(p_pair_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_uid     uuid := auth.uid();
  v_pair    public.pairs%rowtype;
  v_me      public.users%rowtype;
  v_other   public.users%rowtype;
  v_min     int;
  v_revealed boolean;
  v_show    boolean := false;
  v_label   text;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into v_pair from public.pairs where id = p_pair_id;
  if not found or v_uid not in (v_pair.user1_id, v_pair.user2_id) then
    raise exception 'Not a member of this pair';
  end if;
  select * into v_me    from public.users where id = v_uid;
  select * into v_other from public.users where id = case when v_pair.user1_id = v_uid then v_pair.user2_id else v_pair.user1_id end;
  select min_school_users into v_min from public.identity_settings where id;
  v_revealed := (select count(*) from public.pair_reveals where pair_id = p_pair_id) = 2;

  if v_me.show_school <> 'off' and v_other.show_school <> 'off'
     and (v_revealed or (v_me.show_school = 'mutual' and v_other.show_school = 'mutual'))
     and v_other.school_domain is not null
     and (select count(*) from public.users u where u.school_domain = v_other.school_domain) >= coalesce(v_min, 25)
  then
    v_show := true;
    v_label := public._school_label(v_other.school_domain);
  end if;

  return jsonb_build_object(
    'alias',  v_other.alias,
    'mark',   v_other.alias_mark,
    'school', case when v_show then jsonb_build_object('label', v_label, 'monogram', public._school_monogram(v_label)) end
  );
end;
$$;

-- ── 6. Caller's own identity settings ────────────────────────
create or replace function public._alias_regens_used(p_user uuid)
returns int
language sql stable security definer set search_path = public
as $$
  select count(*)::int from public.alias_history
   where user_id = p_user and reason = 'regenerate' and created_at > now() - interval '30 days';
$$;
revoke all on function public._alias_regens_used(uuid) from public, anon, authenticated;

create or replace function public.get_my_identity()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare v_uid uuid := auth.uid(); v_u public.users%rowtype; v_s public.identity_settings%rowtype;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  select * into v_u from public.users where id = v_uid;
  if not found then raise exception 'no profile'; end if;
  select * into v_s from public.identity_settings where id;
  return jsonb_build_object(
    'alias', v_u.alias,
    'mark', v_u.alias_mark,
    'show_school', v_u.show_school,
    'regens_left', greatest(0, v_s.max_regens_per_month - public._alias_regens_used(v_uid)),
    'regens_limit', v_s.max_regens_per_month,
    'min_school_users', v_s.min_school_users
  );
end;
$$;

create or replace function public.set_show_school(p_mode text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if p_mode is null or p_mode not in ('off', 'mutual', 'reveal') then raise exception 'invalid mode'; end if;
  update public.users set show_school = p_mode where id = auth.uid();
end;
$$;

create or replace function public.regenerate_my_alias()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid(); v_old text; v_new text; v_max int; v_used int;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  perform 1 from public.users where id = v_uid for update;     -- serialise concurrent taps
  if not found then raise exception 'no profile'; end if;
  select max_regens_per_month into v_max from public.identity_settings where id;
  v_used := public._alias_regens_used(v_uid);
  if v_used >= v_max then
    raise exception 'alias_limit_reached' using errcode = 'PP429';
  end if;
  select alias into v_old from public.users where id = v_uid;
  v_new := public._alias_for_user(v_uid);
  if lower(v_new) = lower(coalesce(v_old, '')) then v_new := public._alias_for_user(v_uid); end if;
  update public.users set alias = v_new, alias_mark = floor(random() * 1000000)::int where id = v_uid;
  insert into public.alias_history(user_id, old_alias, new_alias, reason) values (v_uid, v_old, v_new, 'regenerate');
  return public.get_my_identity();
end;
$$;

-- ── 7. Admin (support) ───────────────────────────────────────
create or replace function public.admin_get_alias(p_user_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_r jsonb;
begin
  perform public.assert_admin();
  select jsonb_build_object(
    'user_id', u.id, 'alias', u.alias, 'mark', u.alias_mark, 'show_school', u.show_school,
    'history', coalesce((select jsonb_agg(jsonb_build_object('old_alias', h.old_alias, 'new_alias', h.new_alias,
                          'reason', h.reason, 'created_at', h.created_at) order by h.id desc)
                           from public.alias_history h where h.user_id = u.id), '[]'::jsonb))
    into v_r from public.users u where u.id = p_user_id;
  if v_r is null then raise exception 'user not found'; end if;
  perform public.log_admin_action('alias_view', p_user_id, null, null, null);
  return v_r;
end;
$$;

-- Support: "a user said their partner is 'Quiet Fox'" -> candidate user ids (current aliases, max 20).
create or replace function public.admin_find_by_alias(p_alias text)
returns table (user_id uuid, alias text, pair_id uuid, status text)
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  if p_alias is null or char_length(btrim(p_alias)) < 3 then raise exception 'alias too short'; end if;
  perform public.log_admin_action('alias_search', null, null, null, jsonb_build_object('alias', left(btrim(p_alias), 40)));
  return query
    select u.id, u.alias, u.pair_id, u.status::text from public.users u
     where lower(u.alias) = lower(btrim(p_alias)) order by u.created_at desc limit 20;
end;
$$;

create or replace function public.admin_set_identity_settings(p_min_school_users int default null, p_max_regens int default null)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  update public.identity_settings set
    min_school_users     = coalesce(p_min_school_users, min_school_users),
    max_regens_per_month = coalesce(p_max_regens, max_regens_per_month),
    updated_at = now()
  where id;                                   -- CHECKs enforce floor of 5 users
  perform public.log_admin_action('identity_settings_set', null, null, null,
    jsonb_build_object('min_school_users', p_min_school_users, 'max_regens_per_month', p_max_regens));
end;
$$;

-- ── 8. Grants (follow 014: nothing for public/anon; authenticated where the app calls) ──
do $$
declare f text;
begin
  foreach f in array array[
    'get_partner_card(uuid)', 'get_my_identity()', 'set_show_school(text)', 'regenerate_my_alias()',
    'admin_get_alias(uuid)', 'admin_find_by_alias(text)', 'admin_set_identity_settings(int, int)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
