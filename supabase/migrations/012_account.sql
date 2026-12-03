-- ──────────────────────────────────────────────────────────────
-- 012_account.sql — account management & onboarding
--   1. users.onboarding_completed flag
--   2. complete_onboarding(boolean) RPC
--   3. export_my_data() RPC (GDPR Art. 15/20, CCPA right to know)
-- Idempotent; safe to re-run in the Supabase SQL editor.
-- Existing users default to false and will see onboarding once.
-- ──────────────────────────────────────────────────────────────

alter table public.users
  add column if not exists onboarding_completed boolean not null default false;

-- Narrow RPC so the client never needs a general UPDATE on users.
create or replace function public.complete_onboarding(p_completed boolean default true)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  update public.users
     set onboarding_completed = coalesce(p_completed, true)
   where id = auth.uid();
end;
$$;

revoke all on function public.complete_onboarding(boolean) from public, anon;
grant execute on function public.complete_onboarding(boolean) to authenticated;

-- Data export. Returns ONLY the caller's own data. It deliberately omits
-- anything identifying the partner: no pair/partner ids, no partner
-- messages, no blocked_user_id (blocks are returned as dates only).
create or replace function public.export_my_data()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  uid uuid := auth.uid();
  result jsonb;
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  select jsonb_build_object(
    'exported_at', now(),
    'notice', 'Contains only your own data. Your partner''s messages and identity are not included, to protect their anonymity.',
    'profile', (
      select jsonb_build_object(
               'email', u.email,
               'grad_year', u.grad_year,
               'prompt', u.prompt,
               'status', u.status,
               'onboarding_completed', u.onboarding_completed,
               'created_at', u.created_at)
        from public.users u where u.id = uid),
    'messages_sent', coalesce((
      select jsonb_agg(jsonb_build_object('content', m.content, 'sent_at', m.created_at)
                       order by m.created_at)
        from public.messages m where m.sender_id = uid), '[]'::jsonb),
    'reports_filed', coalesce((
      select jsonb_agg(jsonb_build_object(
               'reason', r.reason, 'status', r.status, 'created_at', r.created_at)
               order by r.created_at)
        from public.reports r where r.reporter_id = uid), '[]'::jsonb),
    'blocks_made', coalesce((
      select jsonb_agg(jsonb_build_object('created_at', b.created_at)
                       order by b.created_at)
        from public.blocks b where b.blocker_id = uid), '[]'::jsonb),
    'analytics_events', coalesce((
      select jsonb_agg(jsonb_build_object(
               'event', e.event, 'properties', e.properties, 'created_at', e.created_at)
               order by e.created_at)
        from public.analytics_events e where e.user_id = uid), '[]'::jsonb)
  ) into result;

  return result;
end;
$$;

revoke all on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;
