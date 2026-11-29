-- ============================================================
-- Penn Pal – Migration 006: registration recovery hardening
-- Run in Supabase SQL Editor after 004 (idempotent).
-- ============================================================

-- 1. register_from_metadata()
-- Lets an authenticated user whose public.users row is missing recover
-- using the grad_year/prompt saved in auth user metadata at signUp
-- (works across browsers/devices). Returns null if no valid grad_year
-- is in metadata (client then asks the user and calls register_and_match).
create or replace function public.register_from_metadata()
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid  uuid := auth.uid();
  v_meta jsonb;
  v_year int;
  v_prompt text;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  select raw_user_meta_data into v_meta from auth.users where id = v_uid;

  begin
    v_year := (v_meta ->> 'grad_year')::int;
  exception when others then
    v_year := null;
  end;

  if v_year is null or v_year < 2024 or v_year > 2040 then
    return null;
  end if;

  v_prompt := nullif(left(v_meta ->> 'prompt', 200), '');
  return public.register_and_match(v_year, v_prompt);
end;
$$;

revoke all on function public.register_from_metadata() from public;
grant execute on function public.register_from_metadata() to authenticated;

-- 2. Tighten users_insert_own so the direct-insert fallback in the app
-- cannot be used to self-assign admin/pair/banned/matched state.
drop policy if exists "users_insert_own" on public.users;
create policy "users_insert_own"
  on public.users for insert
  with check (
    auth.uid() = id
    and status = 'waiting'
    and pair_id is null
    and coalesce(is_admin, false) = false
    and coalesce(is_banned, false) = false
  );

-- 3. Backfill: create profile rows for existing auth users that have a valid
-- grad_year in metadata but no public.users row.
insert into public.users (id, email, grad_year, prompt, status)
select u.id, u.email, (u.raw_user_meta_data ->> 'grad_year')::int,
       nullif(left(u.raw_user_meta_data ->> 'prompt', 200), ''), 'waiting'
from auth.users u
where not exists (select 1 from public.users p where p.id = u.id)
  and (u.raw_user_meta_data ->> 'grad_year') ~ '^[0-9]{4}$'
  and (u.raw_user_meta_data ->> 'grad_year')::int between 2024 and 2040
  and u.email is not null
on conflict (id) do nothing;
