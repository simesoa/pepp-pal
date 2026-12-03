-- ──────────────────────────────────────────────────────────────
-- 007: Push notifications (native)
--
-- Adds: push_tokens, push_prefs, push_config, RPCs, and triggers that
-- call the Expo push API through pg_net (no Edge Function needed).
--
-- MANUAL STEPS (once):
--   1. Dashboard → Database → Extensions → enable "pg_net"
--      (or run: create extension if not exists pg_net with schema extensions;)
--   2. Optional (only if "Enhanced Push Security" is on in your Expo project):
--      insert into public.push_config(key, value) values
--        ('expo_access_token', '<token>')
--      on conflict (key) do update set value = excluded.value;
--   3. To disable sending globally:
--      insert into public.push_config(key, value) values ('enabled','false')
--      on conflict (key) do update set value = excluded.value;
--
-- Privacy: payloads are generic ("New message from your Penn Pal"). They
-- never contain message text, sender ids or any identity data. Clients can
-- never read other users' tokens (RLS: own rows only).
-- ──────────────────────────────────────────────────────────────

create extension if not exists pg_net with schema extensions;

-- ── Tables ────────────────────────────────────────────────────
create table if not exists public.push_tokens (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.users(id) on delete cascade,
  token      text not null unique,
  platform   text not null default 'unknown',
  updated_at timestamptz not null default now()
);
create index if not exists push_tokens_user_idx on public.push_tokens(user_id);
alter table public.push_tokens enable row level security;

drop policy if exists push_tokens_select_own on public.push_tokens;
create policy push_tokens_select_own on public.push_tokens
  for select using (auth.uid() = user_id);
drop policy if exists push_tokens_insert_own on public.push_tokens;
create policy push_tokens_insert_own on public.push_tokens
  for insert with check (auth.uid() = user_id);
drop policy if exists push_tokens_update_own on public.push_tokens;
create policy push_tokens_update_own on public.push_tokens
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists push_tokens_delete_own on public.push_tokens;
create policy push_tokens_delete_own on public.push_tokens
  for delete using (auth.uid() = user_id);

-- Per-user preferences + presence. Kept out of public.users on purpose.
create table if not exists public.push_prefs (
  user_id            uuid primary key references public.users(id) on delete cascade,
  enabled            boolean not null default true,
  quiet_start_hour   smallint check (quiet_start_hour between 0 and 23),
  quiet_end_hour     smallint check (quiet_end_hour between 0 and 23),
  tz_offset_minutes  int not null default 0 check (tz_offset_minutes between -840 and 840),
  last_seen_at       timestamptz,
  last_pushed_at     timestamptz
);
alter table public.push_prefs enable row level security;
drop policy if exists push_prefs_select_own on public.push_prefs;
create policy push_prefs_select_own on public.push_prefs
  for select using (auth.uid() = user_id);
-- Writes go through the RPCs below (so last_pushed_at can't be tampered with).

-- Server-side settings. RLS on, no policies → inaccessible to clients.
create table if not exists public.push_config (
  key   text primary key,
  value text not null
);
alter table public.push_config enable row level security;

-- ── Client RPCs ───────────────────────────────────────────────
create or replace function public.register_push_token(p_token text, p_platform text default 'unknown')
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if p_token is null or p_token !~ '^(Expo|Exponent)PushToken\[.+\]$' then
    raise exception 'Invalid push token';
  end if;
  -- A token belongs to one device; re-assign it to whoever is signed in now.
  insert into public.push_tokens(user_id, token, platform, updated_at)
  values (auth.uid(), p_token, coalesce(p_platform, 'unknown'), now())
  on conflict (token) do update
    set user_id = excluded.user_id, platform = excluded.platform, updated_at = now();
  insert into public.push_prefs(user_id) values (auth.uid()) on conflict do nothing;
end $$;

-- Callable after sign-out (session already gone), so anon is allowed. The
-- token is an unguessable device secret; deleting it only stops pushes.
create or replace function public.unregister_push_token(p_token text)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.push_tokens where token = p_token;
end $$;

create or replace function public.get_push_prefs()
returns table (enabled boolean, quiet_start_hour smallint, quiet_end_hour smallint)
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  insert into public.push_prefs(user_id) values (auth.uid()) on conflict do nothing;
  return query
    select p.enabled, p.quiet_start_hour, p.quiet_end_hour
    from public.push_prefs p where p.user_id = auth.uid();
end $$;

-- Pass null for both hours to disable quiet hours.
create or replace function public.set_push_prefs(
  p_enabled boolean,
  p_quiet_start smallint default null,
  p_quiet_end smallint default null,
  p_tz_offset_minutes int default 0
) returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  insert into public.push_prefs(user_id, enabled, quiet_start_hour, quiet_end_hour, tz_offset_minutes)
  values (auth.uid(), coalesce(p_enabled, true), p_quiet_start, p_quiet_end, coalesce(p_tz_offset_minutes, 0))
  on conflict (user_id) do update
    set enabled = excluded.enabled,
        quiet_start_hour = excluded.quiet_start_hour,
        quiet_end_hour = excluded.quiet_end_hour,
        tz_offset_minutes = excluded.tz_offset_minutes;
end $$;

-- Presence heartbeat: while the app is foregrounded the client calls this
-- every ~60s; messages sent while last_seen_at is recent don't trigger a push.
create or replace function public.touch_push_presence()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  insert into public.push_prefs(user_id, last_seen_at) values (auth.uid(), now())
  on conflict (user_id) do update set last_seen_at = now();
end $$;

-- ── Sender (internal; not exposed to clients) ─────────────────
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

revoke all on function public.send_push_to_user(uuid, text, text, boolean, int) from public, anon, authenticated;

-- ── Triggers (never allowed to break the underlying insert) ───
create or replace function public.trg_push_new_message()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare v_recipient uuid;
begin
  begin
    select case when p.user1_id = new.sender_id then p.user2_id else p.user1_id end
      into v_recipient from public.pairs p where p.id = new.pair_id;
    if v_recipient is not null then
      perform public.send_push_to_user(v_recipient, 'New message from your Penn Pal', 'message', true, 60);
    end if;
  exception when others then
    raise warning 'push new message failed: %', sqlerrm;
  end;
  return new;
end $$;

drop trigger if exists push_on_new_message on public.messages;
create trigger push_on_new_message after insert on public.messages
  for each row execute function public.trg_push_new_message();

create or replace function public.trg_push_matched()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  begin
    perform public.send_push_to_user(new.user1_id, 'You''ve been matched with a Penn Pal!', 'matched', true, 0);
    perform public.send_push_to_user(new.user2_id, 'You''ve been matched with a Penn Pal!', 'matched', true, 0);
  exception when others then
    raise warning 'push matched failed: %', sqlerrm;
  end;
  return new;
end $$;

drop trigger if exists push_on_match on public.pairs;
create trigger push_on_match after insert on public.pairs
  for each row execute function public.trg_push_matched();

-- ── Grants ────────────────────────────────────────────────────
revoke all on function public.register_push_token(text, text) from public, anon;
revoke all on function public.get_push_prefs() from public, anon;
revoke all on function public.set_push_prefs(boolean, smallint, smallint, int) from public, anon;
revoke all on function public.touch_push_presence() from public, anon;
grant execute on function public.register_push_token(text, text) to authenticated;
grant execute on function public.get_push_prefs() to authenticated;
grant execute on function public.set_push_prefs(boolean, smallint, smallint, int) to authenticated;
grant execute on function public.touch_push_presence() to authenticated;
grant execute on function public.unregister_push_token(text) to anon, authenticated;
