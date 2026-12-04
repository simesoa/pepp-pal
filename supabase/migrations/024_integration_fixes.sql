-- ============================================================
-- Penn Pal – Migration 024: integration fixes (run AFTER 001–023). Idempotent.
--
-- 015–023 were written in isolation, each on top of 014. Where two of them
-- redefine the same function, the later FILE silently wins and drops the
-- earlier one's logic. This file holds the MERGED definitions; earlier files are
-- untouched (they apply cleanly on a fresh database).
--
--   1. match_user()      020 (pause awareness + soft-preference ordering) was
--                        clobbered by 022 (requester row lock / no double
--                        pairing / no deadlock). Merged: 022's locking +
--                        020's pause checks and soft ordering + 014's
--                        block / previous-partner exclusions.
--   2. Staff roles       019 re-pointed only the admin_* RPCs that existed at
--                        the time. admin_* RPCs added by 020/021/023 and
--                        016's flag-count RPC were admin-only, so moderators
--                        and analysts hit "Forbidden" on screens they can open.
--                        Re-pointed to the intended role (same technique as 019).
--   3. export_my_data()  012's export knew nothing about the tables added in
--                        015–023. Extended; still ONLY the caller's own data,
--                        never a partner's identity, alias, school or content.
-- ============================================================

-- ── 1. match_user: one merged definition ─────────────────────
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
  -- 022: lock the requester row FIRST (waits), then re-check status under the
  -- lock. Every session holds its own row before touching anyone else's, so no
  -- wait cycle (deadlock) can form and nobody is double-booked.
  select grad_year, status, school_domain, coalesce(match_prefs, '{}'::jsonb), created_at,
         coalesce((match_prefs ->> 'same_school_only')::boolean, false)
    into v_grad_year, v_status, v_school, v_prefs, v_created, v_same_school
  from public.users
  where id = requesting_user_id
  for update;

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
  -- 020: soft preferences only while the feature is on, the requester has not
  -- waited past the admin limit and is not on the waitlist.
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
    and not u.is_banned
    -- my preference
    and (not v_same_school or u.school_domain is not distinct from v_school)
    -- their preference
    and (coalesce((u.match_prefs ->> 'same_school_only')::boolean, false) = false
         or u.school_domain is not distinct from v_school)
    -- 020: never match someone who is taking a break
    and not public._is_paused(u.id)
    -- 014: never re-pair a blocked user (either direction)
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = requesting_user_id and b.blocked_user_id = u.id)
         or (b.blocker_id = u.id and b.blocked_user_id = requesting_user_id))
    -- 014: never re-pair previous partners (rematch / block / stale / close)
    and not exists (
      select 1 from public.pairs p
      where (p.user1_id = requesting_user_id and p.user2_id = u.id)
         or (p.user1_id = u.id and p.user2_id = requesting_user_id))
  order by
    s.starved desc,                                                    -- waited past the limit / waitlisted: FIFO, prefs ignored
    case when v_soft and not s.starved then s.score else 0 end desc,   -- soft tie-break only among the rest
    u.created_at asc                                                   -- FIFO fairness
  limit 1
  for update of u skip locked;       -- 022: never wait on someone else's row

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
revoke all on function public.match_user(uuid) from public, anon, authenticated;
grant execute on function public.match_user(uuid) to service_role;

-- ── 2. Staff roles for RPCs added after 019 ──────────────────
--   moderator          day-to-day safety + support work
--   read_only_analyst  aggregates only (no user-level data)
--   admin              everything (assert_role always lets admin through)
-- Everything not listed stays admin-only (settings, retention, roles, resources
-- editing, raw research export, alias lookup, waitlist contacts, canned-reply edits).
do $$
declare
  r record; v_def text; v_new text;
begin
  for r in
    select p.oid, p.proname,
           case
             when p.proname in ('admin_list_support_requests', 'admin_get_support_thread', 'admin_reply_support_request',
                                'admin_set_support_status', 'admin_list_canned_replies',
                                'admin_list_care_alerts', 'admin_set_care_alert_status',
                                'admin_get_safety_flag_counts')
               then 'array[''moderator'']'
             when p.proname in ('admin_get_waitlist_summary', 'admin_research_overview', 'admin_research_aggregate')
               then 'array[''read_only_analyst'']'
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

-- ── 3. export_my_data: every table that holds the caller's own data ──
-- Own data only. NOT exported (by design): the partner's anything; staff notes
-- (care_alerts.admin_note); other people's identifiers; the research respondent
-- id and the e-mail hash (internal pseudonyms, not content the user provided);
-- staff warnings/mutes (010 deliberately keeps these out of the export, see 60_account.sql).
create or replace function public.export_my_data()
returns jsonb
language plpgsql stable security definer set search_path = public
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
               'school_domain', u.school_domain,
               'prompt', u.prompt,
               'status', u.status,
               'onboarding_completed', u.onboarding_completed,
               'read_receipts_enabled', u.read_receipts_enabled,
               'age_confirmed_at', u.age_confirmed_at,
               'age_confirmed_min', u.age_confirmed_min,
               'created_at', u.created_at)
        from public.users u where u.id = uid),
    'alias', (
      select jsonb_build_object('alias', u.alias, 'show_school', u.show_school)
        from public.users u where u.id = uid),
    'alias_history', coalesce((
      select jsonb_agg(jsonb_build_object('old_alias', h.old_alias, 'new_alias', h.new_alias,
                                          'reason', h.reason, 'created_at', h.created_at)
                       order by h.created_at)
        from public.alias_history h where h.user_id = uid), '[]'::jsonb),
    'matching_preferences', (
      select coalesce(u.match_prefs, '{}'::jsonb) from public.users u where u.id = uid),
    'pause', (
      select jsonb_build_object('paused_at', s.paused_at, 'resume_at', s.resume_at,
                                'share_return', s.share_return, 'ended_at', s.ended_at)
        from public.pause_states s where s.user_id = uid),
    'terms_acceptances', coalesce((
      select jsonb_agg(jsonb_build_object('doc', a.doc, 'version', a.version,
                                          'accepted_at', a.accepted_at, 'platform', a.platform)
                       order by a.accepted_at, a.doc)
        from public.terms_acceptances a where a.user_id = uid), '[]'::jsonb),
    'consents', jsonb_build_object(
      'current', (
        select jsonb_build_object('analytics', c.analytics_consent, 'analytics_version', c.analytics_version,
                                  'analytics_at', c.analytics_at, 'research', c.research_consent,
                                  'research_version', c.research_version, 'research_at', c.research_at)
          from public.research_consents c where c.user_id = uid),
      'log', coalesce((
        select jsonb_agg(jsonb_build_object('kind', l.kind, 'granted', l.granted,
                                            'version', l.version, 'created_at', l.created_at)
                         order by l.created_at, l.id)
          from public.research_consent_log l where l.user_id = uid), '[]'::jsonb)),
    'survey_responses', coalesce((
      select jsonb_agg(jsonb_build_object('survey', s.key, 'title', s.title, 'anchor', r.anchor_ref,
                                          'answers', r.answers, 'free_text', r.free_text,
                                          'submitted_at', r.submitted_at)
                       order by r.submitted_at)
        from public.survey_responses r join public.surveys s on s.id = r.survey_id
       where r.user_id = uid), '[]'::jsonb),
    'survey_dismissals', coalesce((
      select jsonb_agg(jsonb_build_object('survey', d.survey_key, 'anchor', d.anchor_ref,
                                          'dismissed_at', d.dismissed_at)
                       order by d.dismissed_at)
        from public.survey_dismissals d where d.user_id = uid), '[]'::jsonb),
    'support_requests', coalesce((
      select jsonb_agg(jsonb_build_object(
               'category', q.category, 'status', q.status, 'allow_email_reply', q.allow_email_reply,
               'platform', q.platform, 'app_version', q.app_version, 'created_at', q.created_at,
               'messages', coalesce((
                 select jsonb_agg(jsonb_build_object('from', case m.sender when 'admin' then 'Penn Pal team' else 'you' end,
                                                     'body', m.body, 'sent_at', m.created_at)
                                  order by m.created_at)
                   from public.support_messages m where m.request_id = q.id), '[]'::jsonb))
               order by q.created_at)
        from public.support_requests q where q.user_id = uid), '[]'::jsonb),
    'care_alerts_filed', coalesce((
      select jsonb_agg(jsonb_build_object('concern', a.concern, 'status', a.status, 'created_at', a.created_at)
                       order by a.created_at)
        from public.care_alerts a where a.reporter_id = uid), '[]'::jsonb),
    'ban_appeals', coalesce((
      select jsonb_agg(jsonb_build_object('message', b.message, 'status', b.status,
                                          'response', b.response, 'created_at', b.created_at,
                                          'handled_at', b.handled_at)
                       order by b.created_at)
        from public.ban_appeals b where b.user_id = uid), '[]'::jsonb),
    'notification_settings', (
      select jsonb_build_object('enabled', p.enabled, 'quiet_start_hour', p.quiet_start_hour,
                                'quiet_end_hour', p.quiet_end_hour)
        from public.push_prefs p where p.user_id = uid),
    'graduation_reminders_sent', coalesce((
      select jsonb_agg(g.sent_at order by g.sent_at)
        from public.graduation_reminders g where g.user_id = uid), '[]'::jsonb),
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
