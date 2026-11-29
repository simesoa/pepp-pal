-- ──────────────────────────────────────────────────────────────
-- 005: delete_my_account_full() — client-callable account deletion
--
-- Replaces the delete-account Edge Function for the web pilot (the Edge
-- Function is kept in the repo for the native launch). Runs as the
-- function owner so it can delete from auth.users, but only ever acts on
-- auth.uid() — the caller can only delete themselves.
--
-- What happens (FK behavior, see supabase/schema.sql + 001_beta.sql):
--   * Partner:   pair deactivated, partner set to status='waiting',
--                pair_id=null, then an immediate re-match is attempted.
--   * auth.users row deleted → cascades to public.users → cascades to
--     pairs (user1_id/user2_id), messages (pair_id, sender_id),
--     reports (reporter_id, pair_id) and blocks (both columns).
--     NOTE: the conversation history is therefore deleted for BOTH users;
--     messages are NOT retained anonymised.
--   * analytics_events.user_id is set null (events retained, unlinked).
--
-- Requires 001_beta.sql (delete_my_account, pairs.active) and
-- 003_analytics.sql.
-- ──────────────────────────────────────────────────────────────
create or replace function public.delete_my_account_full()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid     uuid := auth.uid();
  v_pair_id uuid;
  v_partner uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  -- Find the partner (if any) before the pair disappears
  select pair_id into v_pair_id from public.users where id = v_uid;

  if v_pair_id is not null then
    select case when user1_id = v_uid then user2_id else user1_id end
      into v_partner
    from public.pairs
    where id = v_pair_id;
  end if;

  -- Deactivate pair, return partner to waiting, anonymise + delete auth user
  -- (existing logic from 001_beta.sql; uses auth.uid())
  perform public.delete_my_account();

  -- Belt and braces: ensure the auth row is gone (no-op if already deleted)
  delete from auth.users where id = v_uid;

  -- Give the partner a fresh match straight away; non-fatal if it fails
  if v_partner is not null then
    begin
      if exists (
        select 1 from public.users
        where id = v_partner and status = 'waiting' and pair_id is null
      ) then
        perform public.match_user(v_partner);
      end if;
    exception when others then
      raise warning 'delete_my_account_full: partner rematch failed: %', sqlerrm;
    end;
  end if;
end;
$$;

revoke all on function public.delete_my_account_full() from public;
revoke all on function public.delete_my_account_full() from anon;
grant execute on function public.delete_my_account_full() to authenticated;
