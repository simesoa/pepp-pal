-- ============================================================
-- Penn Pal – Migration 009: chat polish
-- Adds: client_id dedupe, soft delete, edit window, unread
-- tracking (pair_reads), opt-in read receipts.
-- Safe to re-run. Run in the Supabase SQL editor after 001–006.
-- ============================================================

-- ── 1. messages columns ─────────────────────────────────────
alter table public.messages add column if not exists client_id  text;
alter table public.messages add column if not exists edited_at  timestamptz;
alter table public.messages add column if not exists deleted_at timestamptz;

-- Dedupe offline-queue retries: one row per (pair, sender, client_id)
create unique index if not exists messages_client_id_uidx
  on public.messages (pair_id, sender_id, client_id)
  where client_id is not null;

-- Clients may not forge edit/delete state on insert.
create or replace function public.messages_before_insert()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.edited_at  := null;
  new.deleted_at := null;
  if new.client_id is not null and char_length(new.client_id) > 64 then
    raise exception 'client_id too long';
  end if;
  return new;
end;
$$;

drop trigger if exists messages_before_insert_trg on public.messages;
create trigger messages_before_insert_trg
  before insert on public.messages
  for each row execute function public.messages_before_insert();

-- No UPDATE/DELETE policies exist on messages, so direct client
-- writes are denied; edits/deletes only go through the RPCs below.
-- Make sure UPDATE events reach realtime subscribers (RLS still applies).
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;

-- ── 2. Server-side identity filter (mirror of lib/identityFilter.ts) ──
create or replace function public.identity_filter_blocked(p_content text)
returns boolean
language plpgsql
immutable
set search_path = public
as $$
declare
  v_lower text := lower(p_content);
  v_kw text;
  v_keywords text[] := array[
    'instagram','insta','snapchat','snap','tiktok','twitter','facebook',
    'fb','linkedin','venmo','cashapp','cash app','discord','telegram',
    'whatsapp','facetime','bereal','reddit',
    'text me','dm me','find me on','follow me','add me on','my handle',
    'my user','my username','my @ is','my number','my phone','my email',
    'my ig','my snap','call me','zoom me','reach me','contact me',
    'hit me up','hmu','slide into','slide in my'
  ];
begin
  -- phone numbers
  if p_content ~ '(\+?1[\s.()-]*)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}'
     or regexp_replace(p_content, '[^0-9\s.,-]', '', 'g') ~ '\y(\d[\s.,-]{0,2}){10,}\y' then
    return true;
  end if;
  -- emails
  if p_content ~ '[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}'
     or p_content ~* '\y[a-zA-Z0-9._%+-]+\s*[[(]?\s*at\s*[])]?\s*[a-zA-Z0-9.-]+\s*[[(]?\s*dot\s*[])]?\s*[a-zA-Z]{2,}' then
    return true;
  end if;
  -- social handles
  if p_content ~* '\y(i[\s._-]*g|insta[\s._-]*gram?|snap[\s._-]*chat|tik[\s._-]*tok|twitt?er|face[\s._-]*book|linked[\s._-]*in|discord|telegram|what[\s._-]*s[\s._-]*app)\y' then
    return true;
  end if;
  -- urls
  if p_content ~* 'https?://|www\.[a-z0-9]+\.[a-z]{2,}|\y[a-z0-9-]+\.(com|io|co|me|app|net|org)\y' then
    return true;
  end if;
  -- sharing-intent keywords
  foreach v_kw in array v_keywords loop
    if position(v_kw in v_lower) > 0 then
      return true;
    end if;
  end loop;
  -- name disclosure
  if p_content ~* '\y(my name is|i(''m| am)\s+[A-Z]|call me|i go by|you can call me|they call me|known as)\y'
     and p_content ~ '\y[A-Z][a-z]{1,20}\s+[A-Z][a-z]{1,20}\y' then
    return true;
  end if;
  return false;
end;
$$;

-- ── 3. edit_message / delete_message ────────────────────────
create or replace function public.edit_message(p_message_id uuid, p_content text)
returns public.messages
language plpgsql
security definer
set search_path = public
as $$
declare
  v_msg     public.messages;
  v_content text := btrim(coalesce(p_content, ''));
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '42501'; end if;

  select * into v_msg from public.messages where id = p_message_id for update;
  if not found or v_msg.sender_id <> auth.uid() then
    raise exception 'message not found' using errcode = 'P0002';
  end if;
  if v_msg.deleted_at is not null then
    raise exception 'message deleted' using errcode = 'P0001';
  end if;
  if now() - v_msg.created_at > interval '5 minutes' then
    raise exception 'edit window expired' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.pairs p where p.id = v_msg.pair_id and p.active
                 and (p.user1_id = auth.uid() or p.user2_id = auth.uid())) then
    raise exception 'conversation not active' using errcode = 'P0001';
  end if;
  if char_length(v_content) = 0 or char_length(v_content) > 2000 then
    raise exception 'invalid content' using errcode = '22023';
  end if;
  -- Graduation reveal (migration 008): once BOTH users opted in, the identity
  -- filter is relaxed for the pair (client mirrors this via filter_relaxed), so
  -- edits must not be re-blocked server-side.
  if public.identity_filter_blocked(v_content)
     and (select count(*) from public.pair_reveals r where r.pair_id = v_msg.pair_id) < 2 then
    raise exception 'identity_filter' using errcode = 'P0001';
  end if;

  update public.messages
     set content = v_content, edited_at = now()
   where id = p_message_id
   returning * into v_msg;
  return v_msg;
end;
$$;

create or replace function public.delete_message(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_msg public.messages;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '42501'; end if;

  select * into v_msg from public.messages where id = p_message_id for update;
  if not found or v_msg.sender_id <> auth.uid() then
    raise exception 'message not found' using errcode = 'P0002';
  end if;
  if v_msg.deleted_at is not null then return; end if;

  -- Soft delete: content is overwritten (column is NOT NULL / non-empty).
  update public.messages
     set content = 'Message deleted', deleted_at = now()
   where id = p_message_id;
end;
$$;

-- ── 4. Unread tracking ──────────────────────────────────────
create table if not exists public.pair_reads (
  pair_id      uuid not null references public.pairs(id) on delete cascade,
  user_id      uuid not null references public.users(id) on delete cascade,
  last_read_at timestamptz not null default 'epoch',
  primary key (pair_id, user_id)
);

alter table public.pair_reads enable row level security;

drop policy if exists "pair_reads_select_own" on public.pair_reads;
create policy "pair_reads_select_own"
  on public.pair_reads for select
  using (user_id = auth.uid());
-- No insert/update/delete policies: writes only via mark_read().

create or replace function public.mark_read(p_pair_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if not exists (select 1 from public.pairs p where p.id = p_pair_id
                 and (p.user1_id = auth.uid() or p.user2_id = auth.uid())) then
    raise exception 'not a member' using errcode = '42501';
  end if;

  insert into public.pair_reads (pair_id, user_id, last_read_at)
  values (p_pair_id, auth.uid(), now())
  on conflict (pair_id, user_id)
  do update set last_read_at = greatest(public.pair_reads.last_read_at, excluded.last_read_at);
end;
$$;

-- p_pair_id null → the caller's current pair
create or replace function public.get_unread_count(p_pair_id uuid default null)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_pair uuid := p_pair_id;
  v_read timestamptz;
  v_count integer;
begin
  if auth.uid() is null then return 0; end if;
  if v_pair is null then
    select u.pair_id into v_pair from public.users u where u.id = auth.uid();
  end if;
  if v_pair is null or not exists (
    select 1 from public.pairs p where p.id = v_pair and p.active
      and (p.user1_id = auth.uid() or p.user2_id = auth.uid())
  ) then
    return 0;
  end if;

  select coalesce(
           (select r.last_read_at from public.pair_reads r
             where r.pair_id = v_pair and r.user_id = auth.uid()),
           'epoch') into v_read;

  select count(*)::integer into v_count
    from public.messages m
   where m.pair_id = v_pair
     and m.sender_id <> auth.uid()
     and m.deleted_at is null
     and m.created_at > v_read;
  return v_count;
end;
$$;

-- ── 5. Opt-in read receipts (default off) ───────────────────
alter table public.users add column if not exists read_receipts_enabled boolean not null default false;

create or replace function public.set_read_receipts(p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  update public.users set read_receipts_enabled = coalesce(p_enabled, false) where id = auth.uid();
end;
$$;

-- Returns my setting, plus the partner's last_read_at ONLY if both
-- users have receipts enabled (otherwise null).
create or replace function public.get_read_state(p_pair_id uuid)
returns table (enabled boolean, partner_last_read_at timestamptz)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_me      boolean;
  v_partner uuid;
  v_p_en    boolean;
  v_p_read  timestamptz;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '42501'; end if;

  select case when p.user1_id = auth.uid() then p.user2_id else p.user1_id end
    into v_partner
    from public.pairs p
   where p.id = p_pair_id and (p.user1_id = auth.uid() or p.user2_id = auth.uid());
  if v_partner is null then raise exception 'not a member' using errcode = '42501'; end if;

  select read_receipts_enabled into v_me from public.users where id = auth.uid();
  select read_receipts_enabled into v_p_en from public.users where id = v_partner;

  if coalesce(v_me, false) and coalesce(v_p_en, false) then
    select r.last_read_at into v_p_read from public.pair_reads r
     where r.pair_id = p_pair_id and r.user_id = v_partner;
    return query select true, v_p_read;
  else
    return query select coalesce(v_me, false), null::timestamptz;
  end if;
end;
$$;

-- ── 6. Grants ───────────────────────────────────────────────
revoke all on function public.edit_message(uuid, text)       from public, anon;
revoke all on function public.delete_message(uuid)           from public, anon;
revoke all on function public.mark_read(uuid)                from public, anon;
revoke all on function public.get_unread_count(uuid)         from public, anon;
revoke all on function public.set_read_receipts(boolean)     from public, anon;
revoke all on function public.get_read_state(uuid)           from public, anon;
grant execute on function public.edit_message(uuid, text)    to authenticated;
grant execute on function public.delete_message(uuid)        to authenticated;
grant execute on function public.mark_read(uuid)             to authenticated;
grant execute on function public.get_unread_count(uuid)      to authenticated;
grant execute on function public.set_read_receipts(boolean)  to authenticated;
grant execute on function public.get_read_state(uuid)        to authenticated;
grant execute on function public.identity_filter_blocked(text) to authenticated;
