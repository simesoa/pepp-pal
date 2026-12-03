-- ============================================================
-- Penn Pal – Migration 014: security fixes found by the SQL test harness
-- Run AFTER 001–013. Idempotent and safe on a live database with real users:
-- it only tightens privileges, replaces functions (create or replace), and
-- re-points one FK; no rows are rewritten or deleted.
--
--  1. Privilege escalation: users_update_own allowed ANY column update, so a
--     user could set is_admin / is_banned / muted_until on their own row.
--     -> table privileges: clients get no UPDATE on public.users at all
--        (every legitimate change goes through SECURITY DEFINER RPCs, which
--        run as the function owner and are unaffected) and INSERT only on the
--        columns the sign-up recovery path writes. Write privileges are also
--        removed from every table that is RPC-only (defence in depth on top of
--        RLS), and anon loses all table access.
--  2. Function EXECUTE sweep: every function in public is revoked from
--     PUBLIC/anon/authenticated, then re-granted only for client RPCs
--     (admin_* RPCs call assert_admin() themselves). Internal helpers
--     (match_user, _rematch_pair, auto_rematch_inactive, delete_my_account,
--     assert_admin, enforce_rate_limit, ...) get no client grant.
--  3. match_user(): never pairs two users who blocked each other (either
--     direction) or who were ever paired before (covers rematch after
--     block / stale / deactivate_pair_and_rematch). FIFO + SKIP LOCKED kept.
--  4. unregister_push_token(): only deletes the caller's own tokens.
--  5. admin_set_domain_rule / admin_set_matching_settings are audit-logged.
--  6. edit_message(): muted users cannot edit, edits are rate limited, and the
--     crisis detector runs on edited text (flag only, never blocks).
--  7. rate_limit_events.user_id references auth.users (not public.users): the
--     'register' limit runs inside register_and_match BEFORE the public.users
--     row exists, so the old FK made first-time registration fail.
-- ============================================================

-- ── 1. users / table privileges ─────────────────────────────
revoke all on all tables in schema public from anon;

revoke truncate, references, trigger on all tables in schema public from authenticated;

-- RPC-only tables: no direct client writes (RLS already denies most of
-- these; this removes the privilege altogether).
do $$
declare t text;
begin
  foreach t in array array[
    'users','pairs','messages','pair_reads','pair_reveals','push_config','push_prefs',
    'push_tokens','rate_limit_events','report_evidence','safety_flags','user_warnings',
    'admin_actions','matching_settings','email_domain_allowlist','email_domain_blocklist',
    'reports','analytics_events'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format('revoke insert, update, delete on public.%I from authenticated', t);
    end if;
  end loop;
end $$;

-- The only direct client writes left:
--   messages INSERT (chat send; RLS-checked + triggers)  -> table privilege
--   users INSERT of the sign-up recovery row            -> column privileges
--   blocks INSERT (own rows, RLS-checked)               -> table privilege
grant insert on public.messages to authenticated;
grant insert on public.blocks   to authenticated;
grant insert (id, email, grad_year, prompt, status) on public.users to authenticated;
-- Note: no UPDATE grant on public.users. The recovery upsert in
-- lib/registration.ts is insert-only (ignoreDuplicates).

-- ── 7. rate_limit_events FK (see header) ────────────────────
do $$
begin
  if to_regclass('public.rate_limit_events') is not null then
    alter table public.rate_limit_events drop constraint if exists rate_limit_events_user_id_fkey;
    alter table public.rate_limit_events
      add constraint rate_limit_events_user_id_fkey
      foreign key (user_id) references auth.users(id) on delete cascade;
  end if;
end $$;

-- ── 3. match_user(): exclude blocks and previous partners ──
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
  v_partner_id  uuid;
  v_pair_id     uuid;
begin
  select grad_year, status, school_domain,
         coalesce((match_prefs ->> 'same_school_only')::boolean, false)
    into v_grad_year, v_status, v_school, v_same_school
  from public.users
  where id = requesting_user_id;

  if v_grad_year is null then
    raise exception 'User % not found', requesting_user_id;
  end if;

  -- Only waiting users can be matched (prevents duplicate pairs).
  if v_status <> 'waiting' then
    return;
  end if;

  select u.id into v_partner_id
  from public.users u
  where u.status = 'waiting'
    and u.grad_year = v_grad_year
    and u.id <> requesting_user_id
    -- my preference
    and (not v_same_school or u.school_domain is not distinct from v_school)
    -- their preference
    and (coalesce((u.match_prefs ->> 'same_school_only')::boolean, false) = false
         or u.school_domain is not distinct from v_school)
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
  order by u.created_at asc   -- FIFO fairness
  limit 1
  for update of u skip locked;

  if v_partner_id is null then
    return;
  end if;

  insert into public.pairs (user1_id, user2_id)
  values (requesting_user_id, v_partner_id)
  returning id into v_pair_id;

  update public.users
  set status = 'matched', pair_id = v_pair_id
  where id in (requesting_user_id, v_partner_id);
end;
$$;

-- ── 4. unregister_push_token: own tokens only ───────────────
create or replace function public.unregister_push_token(p_token text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  delete from public.push_tokens where token = p_token and user_id = auth.uid();
end $$;

-- ── 5. audit-log admin settings changes ─────────────────────
create or replace function public.admin_set_matching_settings(
  p_strict_domain_mode boolean default null,
  p_auto_rematch_enabled boolean default null,
  p_stale_days int default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  update public.matching_settings set
    strict_domain_mode   = coalesce(p_strict_domain_mode, strict_domain_mode),
    auto_rematch_enabled = coalesce(p_auto_rematch_enabled, auto_rematch_enabled),
    stale_days           = coalesce(p_stale_days, stale_days)
  where id;
  perform public.log_admin_action('set_matching_settings', null, null, null,
    jsonb_build_object('strict_domain_mode', p_strict_domain_mode,
                       'auto_rematch_enabled', p_auto_rematch_enabled,
                       'stale_days', p_stale_days));
end;
$$;

create or replace function public.admin_set_domain_rule(
  p_domain text, p_list text, p_remove boolean default false, p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare d text := lower(trim(p_domain));
begin
  perform public.assert_admin();
  if d is null or d = '' then raise exception 'domain required'; end if;
  if p_list = 'block' then
    if p_remove then delete from public.email_domain_blocklist where domain = d;
    else insert into public.email_domain_blocklist (domain, reason) values (d, p_note)
         on conflict (domain) do update set reason = excluded.reason; end if;
  elsif p_list = 'allow' then
    if p_remove then delete from public.email_domain_allowlist where domain = d;
    else insert into public.email_domain_allowlist (domain, school_name) values (d, p_note)
         on conflict (domain) do update set school_name = excluded.school_name; end if;
  else
    raise exception 'p_list must be allow or block';
  end if;
  perform public.log_admin_action('domain_rule_' || p_list || case when p_remove then '_remove' else '_set' end,
    null, null, null, jsonb_build_object('domain', d, 'list', p_list, 'remove', coalesce(p_remove, false), 'note', p_note));
end;
$$;

-- ── 6. edit_message: mute + rate limit + crisis flag ────────
create or replace function public.edit_message(p_message_id uuid, p_content text)
returns public.messages
language plpgsql
security definer
set search_path = public
as $$
declare
  v_msg     public.messages;
  v_content text := btrim(coalesce(p_content, ''));
  v_muted   timestamptz;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '42501'; end if;

  -- Same mute rule as sending (migration 010 messages_enforce_moderation)
  select muted_until into v_muted from public.users where id = auth.uid();
  if v_muted is not null and v_muted > now() then
    raise exception 'muted_until:%', to_char(v_muted at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
      using errcode = 'PP403';
  end if;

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
  -- Identity filter, relaxed once both users completed the graduation reveal.
  if public.identity_filter_blocked(v_content)
     and (select count(*) from public.pair_reveals r where r.pair_id = v_msg.pair_id) < 2 then
    raise exception 'identity_filter' using errcode = 'P0001';
  end if;

  perform public.enforce_rate_limit(auth.uid(), 'message_edit', 10, interval '1 minute', 100, interval '1 hour');

  update public.messages
     set content = v_content, edited_at = now()
   where id = p_message_id
   returning * into v_msg;

  -- Crisis language in edited text is flagged for admins (never blocked).
  begin
    if public.detect_crisis_text(v_content) then
      insert into public.safety_flags(message_id, pair_id, sender_id, excerpt)
      values (v_msg.id, v_msg.pair_id, v_msg.sender_id, left(v_content, 300));
    end if;
  exception when others then
    raise warning 'crisis flagging (edit) failed: %', sqlerrm;
  end;

  return v_msg;
end;
$$;

-- ── 2. Function EXECUTE sweep ───────────────────────────────
-- Everything in public (except objects owned by extensions) is revoked, then
-- re-granted from the allowlists below. service_role keeps its grants.
do $$
declare
  r record;
  v_client text[] := array[
    -- client RPCs (grep supabase.rpc( in app/ hooks/ lib/ + schema/web helpers)
    'acknowledge_warning','complete_onboarding','deactivate_pair_and_rematch','delete_message',
    'delete_my_account_full','edit_message','export_my_data','get_my_match_prefs','get_my_mute_until',
    'get_my_pair_staleness','get_my_pending_warnings','get_my_status','get_push_prefs','get_read_state',
    'get_reveal_status','get_unread_count','get_wait_estimate','log_event','mark_read',
    'register_and_match','register_from_metadata','register_push_token','rematch_if_stale',
    'report_conversation','request_reveal','confirm_reveal','withdraw_reveal','set_match_prefs',
    'set_push_prefs','set_read_receipts','touch_push_presence','try_match_me','unregister_push_token',
    'check_email_domain'];
  v_anon text[] := array['check_email_domain'];  -- signup pre-check runs before a session exists
begin
  for r in
    select p.oid, p.proname, pg_get_function_identity_arguments(p.oid) as args
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prokind in ('f', 'p')
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke all on function public.%I(%s) from public, anon, authenticated', r.proname, r.args);
    if r.proname = any (v_client) or r.proname like 'admin\_%' then
      execute format('grant execute on function public.%I(%s) to authenticated', r.proname, r.args);
    end if;
    if r.proname = any (v_anon) then
      execute format('grant execute on function public.%I(%s) to anon', r.proname, r.args);
    end if;
  end loop;
end $$;

-- New functions created later should not be client-callable by default.
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- Internal / cron entry points stay service-only
grant execute on function public.auto_rematch_inactive(int, boolean) to service_role;
grant execute on function public.delete_my_account() to service_role;
