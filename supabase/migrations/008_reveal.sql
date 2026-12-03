-- ============================================================
-- Penn Pal – Migration 008: graduation reveal (mutual opt-in)
-- Run in Supabase SQL Editor after 006 (idempotent).
--
-- Product rules
--   * Reveal is AVAILABLE for a pair from May 1 of the LATER of the two
--     users' grad_year (and only while the pair is active).
--   * Mutual opt-in: each user independently opts in and chooses what to
--     share (first name required; contact email/handle optional, free text).
--   * Nothing about the partner is returned until BOTH have opted in.
--     Whether the partner has opted in is hidden until the caller has opted
--     in; then the caller only sees "waiting" vs "revealed".
--   * A user may change their shared info or withdraw until both have
--     opted in; after that it is final.
--   * Once revealed, the client relaxes the identity filter for that pair
--     only (status.filter_relaxed = true).
--
-- All access is through the RPCs below; the table has RLS enabled with
-- no policies, so clients can never read it directly.
-- ============================================================

create table if not exists public.pair_reveals (
  pair_id       uuid not null references public.pairs(id) on delete cascade,
  user_id       uuid not null references public.users(id) on delete cascade,
  share_name    text not null check (char_length(share_name) between 1 and 40),
  share_contact text check (share_contact is null or char_length(share_contact) <= 100),
  opted_in_at   timestamptz not null default now(),
  confirmed_at  timestamptz,
  primary key (pair_id, user_id)
);

alter table public.pair_reveals enable row level security;
-- Intentionally no policies: deny all direct access.
revoke all on public.pair_reveals from anon, authenticated;

-- ── helper: available-from date for a pair (null if pair not found) ──────
create or replace function public._reveal_available_on(p_pair_id uuid)
returns date
language sql
stable
security definer
set search_path = public
as $$
  select make_date(greatest(u1.grad_year, u2.grad_year), 5, 1)
  from public.pairs p
  join public.users u1 on u1.id = p.user1_id
  join public.users u2 on u2.id = p.user2_id
  where p.id = p_pair_id;
$$;
revoke all on function public._reveal_available_on(uuid) from public, anon, authenticated;

-- ── get_reveal_status ────────────────────────────────────────────────────
create or replace function public.get_reveal_status(p_pair_id uuid)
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
  v_avail   boolean;
  v_me      public.pair_reveals%rowtype;
  v_partner public.pair_reveals%rowtype;
  v_revealed boolean;
begin
  if v_uid is null then raise exception 'Not authenticated'; end if;

  select * into v_pair from public.pairs where id = p_pair_id;
  if not found or v_uid not in (v_pair.user1_id, v_pair.user2_id) then
    raise exception 'Not a member of this pair';
  end if;

  v_on    := public._reveal_available_on(p_pair_id);
  v_avail := v_pair.active and current_date >= v_on;

  select * into v_me from public.pair_reveals
   where pair_id = p_pair_id and user_id = v_uid;
  select * into v_partner from public.pair_reveals
   where pair_id = p_pair_id and user_id <> v_uid;

  -- Both opted in => revealed (final; stays visible even if the pair later ends).
  v_revealed := v_me.user_id is not null and v_partner.user_id is not null;

  return jsonb_build_object(
    'available',        v_avail,
    'available_on',     v_on,
    'my_opted_in',      v_me.user_id is not null,
    'my_first_name',    v_me.share_name,
    'my_contact',       v_me.share_contact,
    -- Only meaningful once the caller has opted in; null otherwise.
    'waiting_for_partner', case when v_me.user_id is not null and not v_revealed then true else null end,
    'revealed',         v_revealed,
    'confirmed',        v_me.confirmed_at is not null,
    'partner_first_name', case when v_revealed then v_partner.share_name end,
    'partner_contact',    case when v_revealed then v_partner.share_contact end,
    'filter_relaxed',   v_revealed
  );
end;
$$;

-- ── request_reveal (opt in, or update shared info before mutual) ─────────
create or replace function public.request_reveal(
  p_pair_id uuid,
  p_first_name text,
  p_contact text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_pair  public.pairs%rowtype;
  v_name  text := nullif(btrim(coalesce(p_first_name, '')), '');
  v_contact text := nullif(btrim(coalesce(p_contact, '')), '');
begin
  if v_uid is null then raise exception 'Not authenticated'; end if;

  select * into v_pair from public.pairs where id = p_pair_id for update;
  if not found or v_uid not in (v_pair.user1_id, v_pair.user2_id) then
    raise exception 'Not a member of this pair';
  end if;
  if not v_pair.active then raise exception 'This conversation has ended'; end if;
  if current_date < public._reveal_available_on(p_pair_id) then
    raise exception 'Reveal is not available yet';
  end if;
  if v_name is null or char_length(v_name) > 40 then
    raise exception 'Enter a first name (40 characters max)';
  end if;
  if v_contact is not null and char_length(v_contact) > 100 then
    raise exception 'Contact info is too long (100 characters max)';
  end if;

  -- Final once both have opted in.
  if (select count(*) from public.pair_reveals where pair_id = p_pair_id) = 2 then
    raise exception 'Reveal is already final';
  end if;

  insert into public.pair_reveals (pair_id, user_id, share_name, share_contact)
  values (p_pair_id, v_uid, v_name, v_contact)
  on conflict (pair_id, user_id) do update
    set share_name = excluded.share_name,
        share_contact = excluded.share_contact;

  return public.get_reveal_status(p_pair_id);
end;
$$;

-- ── withdraw_reveal ──────────────────────────────────────────────────────
create or replace function public.withdraw_reveal(p_pair_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid  uuid := auth.uid();
  v_pair public.pairs%rowtype;
begin
  if v_uid is null then raise exception 'Not authenticated'; end if;

  select * into v_pair from public.pairs where id = p_pair_id for update;
  if not found or v_uid not in (v_pair.user1_id, v_pair.user2_id) then
    raise exception 'Not a member of this pair';
  end if;

  if (select count(*) from public.pair_reveals where pair_id = p_pair_id) = 2 then
    raise exception 'Reveal is already final';
  end if;

  delete from public.pair_reveals where pair_id = p_pair_id and user_id = v_uid;
  return public.get_reveal_status(p_pair_id);
end;
$$;

-- ── confirm_reveal: caller acknowledges the completed reveal ─────────────
-- Only valid once both have opted in; records that the caller has seen it
-- (used to stop prompting with the chat banner). Does not change what is shared.
create or replace function public.confirm_reveal(p_pair_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid  uuid := auth.uid();
  v_pair public.pairs%rowtype;
begin
  if v_uid is null then raise exception 'Not authenticated'; end if;

  select * into v_pair from public.pairs where id = p_pair_id;
  if not found or v_uid not in (v_pair.user1_id, v_pair.user2_id) then
    raise exception 'Not a member of this pair';
  end if;

  if (select count(*) from public.pair_reveals where pair_id = p_pair_id) <> 2 then
    raise exception 'Reveal is not complete';
  end if;

  update public.pair_reveals
     set confirmed_at = coalesce(confirmed_at, now())
   where pair_id = p_pair_id and user_id = v_uid;

  return public.get_reveal_status(p_pair_id);
end;
$$;

revoke all on function public.get_reveal_status(uuid) from public, anon;
revoke all on function public.request_reveal(uuid, text, text) from public, anon;
revoke all on function public.withdraw_reveal(uuid) from public, anon;
revoke all on function public.confirm_reveal(uuid) from public, anon;
grant execute on function public.get_reveal_status(uuid) to authenticated;
grant execute on function public.request_reveal(uuid, text, text) to authenticated;
grant execute on function public.withdraw_reveal(uuid) to authenticated;
grant execute on function public.confirm_reveal(uuid) to authenticated;
