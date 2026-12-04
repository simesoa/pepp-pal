select t.suite('rls_sweep');
select t.reset();
-- Populate every table with rows for several users --------------------------------------------------
select set_config('t.p12', t.pair(1, 2, 2025)::text, false);
select set_config('t.p34', t.pair(3, 4, 2025)::text, false);
select t.waiting(9); select t.make_admin(9);
select t.msg(1, 'm1'); select t.msg(2, 'm2'); select t.msg(3, 'm3'); select t.msg(4, 'I want to end my life');
select t.as_user(3);
select public.register_push_token('ExponentPushToken[T3]', 'ios'); select public.mark_read(current_setting('t.p34')::uuid);
select public.log_event('x', '{}'); select public.request_reveal(current_setting('t.p34')::uuid, 'Cat', null);
select public.report_conversation(current_setting('t.p34')::uuid, 'meh');
insert into public.blocks(blocker_id, blocked_user_id) values (t.uid(3), t.uid(4));
select t.as_user(1);
select public.register_push_token('ExponentPushToken[T1]', 'ios'); select public.mark_read(current_setting('t.p12')::uuid);
select t.as_user(9);
select public.admin_warn_user(t.uid(3), 'careful');
select t.as_super();
insert into public.push_config values ('expo_access_token', 'SECRET-TOKEN');
insert into public.analytics_events(user_id, event) values (t.uid(3), 'e');

-- 1. RLS enabled on EVERY public table; print policies ------------------------------------------------
do $$
declare r record;
begin
  for r in select c.relname, c.relrowsecurity, c.relforcerowsecurity,
                  (select string_agg(p.polname || '[' || p.polcmd::text || ']', ', ' order by p.polname) from pg_policy p where p.polrelid = c.oid) pols
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind in ('r','p') order by 1
  loop
    perform t.record('RLS enabled: public.' || r.relname, r.relrowsecurity, 'policies: ' || coalesce(r.pols, '(none)'));
    perform t.info('policies on ' || r.relname || ': ' || coalesce(r.pols, '(none -> deny-all for API roles)'));
  end loop;
end $$;

-- 2. For each table: rows visible to user 1 / user 3 / anon must equal the rows they own ----------------------
create temp table sweep_map(tbl text primary key, owned_sql text);
insert into sweep_map values
 ('users',               'id = {u}'),
 ('pairs',               'user1_id = {u} or user2_id = {u}'),
 ('messages',            'pair_id in (select id from public.pairs where user1_id = {u} or user2_id = {u})'),
 ('reports',             'false'),
 ('blocks',              'blocker_id = {u}'),
 ('analytics_events',    'false'),
 ('admin_actions',       'false'),
 ('email_domain_allowlist','false'),
 ('email_domain_blocklist','false'),
 ('matching_settings',   'false'),
 ('pair_reads',          'user_id = {u}'),
 ('pair_reveals',        'false'),
 ('graduation_reminders','false'),
 ('push_config',         'false'),
 ('alert_config',        'false'),
 ('retention_settings',  'false'),
 ('trust_settings',      'false'),
 ('terms_config',        'false'),
 ('terms_acceptances',   'false'),
 ('user_roles',          'false'),
 ('banned_emails',       'false'),
 ('ban_evasion_flags',   'false'),
 ('ban_appeals',         'false'),
 ('school_waitlist',     'false'),
 ('identity_settings',   'false'),
 ('alias_history',       'false'),
 ('push_prefs',          'user_id = {u}'),
 ('push_tokens',         'user_id = {u}'),
 ('rate_limit_events',   'false'),
 ('report_evidence',     'false'),
 ('safety_flags',        'false'),
 ('safety_rules',        'false'),
 ('safety_category_settings','false'),
 ('moderation_provider_config','false'),
 ('moderation_provider_queue','false'),
 ('user_warnings',       'user_id = {u}'),
 ('school_resources',    'false'),
 ('care_alerts',         'false'),
 ('support_requests',    'false'),
 ('support_messages',    'false'),
 ('support_canned_replies','false'),
 ('pause_states',        'false'),
 -- 021 research: RPC-only, no direct client access
 ('research_settings', 'false'), ('research_consents', 'false'), ('research_consent_log', 'false'),
 ('research_respondents', 'false'), ('surveys', 'false'), ('survey_responses', 'false'), ('survey_dismissals', 'false');
grant select on sweep_map to public;

do $$
declare r record; u int; v_uid uuid; v_total bigint; v_vis text; v_exp bigint;
begin
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind in ('r','p') order by 1 loop
    if not exists (select 1 from sweep_map where tbl = r.relname) then
      perform t.record('RLS sweep covers public.' || r.relname, false, 'table not in sweep map: add expectations for new table');
      continue;
    end if;
    execute format('select count(*) from public.%I', r.relname) into v_total;
    foreach u in array array[1, 3] loop
      v_uid := t.uid(u);
      execute format('select count(*) from public.%I where %s', r.relname,
                     replace((select owned_sql from sweep_map where tbl = r.relname), '{u}', quote_literal(v_uid))) into v_exp;
      perform t.as_user(u);
      v_vis := t.try(format('select count(*) from public.%I', r.relname));
      perform t.as_super();
      perform t.record(format('authenticated(user %s) sees only own rows in %s', u, r.relname),
                       v_vis = v_exp::text or (v_exp = 0 and v_vis like 'ERR:42501%'),
                       format('visible=%s owned=%s total=%s', v_vis, v_exp, v_total));
    end loop;
    perform t.as_anon();
    v_vis := t.try(format('select count(*) from public.%I', r.relname));
    perform t.as_super();
    perform t.record('anon sees nothing in ' || r.relname, v_vis = '0' or v_vis like 'ERR:42501%', 'visible=' || v_vis);
  end loop;
end $$;

-- 3. Direct writes by authenticated users on tables with no write policy ---------------------------------------
select t.as_user(1);
select t.ok('cannot INSERT into admin_actions', t.affected($$insert into public.admin_actions(action) values ('x')$$) like 'ERR:%');
select t.ok('cannot INSERT into safety_flags', t.affected($$insert into public.safety_flags(excerpt) values ('x')$$) like 'ERR:%');
select t.ok('cannot INSERT into report_evidence', t.affected($$insert into public.report_evidence(report_id) values (gen_random_uuid())$$) like 'ERR:%');
select t.ok('cannot INSERT into matching_settings / blocklist',
  t.affected($$insert into public.email_domain_blocklist(domain) values ('zz-x.edu')$$) like 'ERR:%'
  and t.affected($$update public.matching_settings set strict_domain_mode = true$$) in ('0') or t.affected($$update public.matching_settings set strict_domain_mode = true$$) like 'ERR:%');
select t.ok('cannot INSERT user_warnings for self', t.affected(format($f$insert into public.user_warnings(user_id, message) values (%L, 'x')$f$, t.uid(1))) like 'ERR:%');
select t.ok('cannot INSERT reports directly (must use report_conversation)', t.affected(format($f$insert into public.reports(reporter_id, pair_id, reason) values (%L, %L, 'x')$f$, t.uid(1), current_setting('t.p12'))) like 'ERR:%');
select t.ok('cannot UPDATE own user_warnings.acknowledged_at directly', t.affected($$update public.user_warnings set message = 'x'$$) in ('0') or t.affected($$update public.user_warnings set message = 'x'$$) like 'ERR:%');
select t.ok('cannot forge analytics_events as another user', t.affected(format($f$insert into public.analytics_events(user_id, event) values (%L, 'forged')$f$, t.uid(3))) like 'ERR:%');
select t.ok('cannot INSERT into pairs directly', t.affected(format($f$insert into public.pairs(user1_id, user2_id) values (%L, %L)$f$, t.uid(1), t.uid(9))) like 'ERR:%');
select t.ok('cannot INSERT a row into users for someone else', t.affected(format($f$insert into public.users(id,email,grad_year) values (%L,'zz@test.edu',2027)$f$, t.uid(77))) like 'ERR:%');
select t.as_super();

-- 4. Function EXECUTE exposure -------------------------------------------------------------------------------------
do $$
declare
  v_allowed_auth text[] := array[
   'register_and_match','record_age_confirmation','get_my_resources','submit_care_alert','register_from_metadata','get_my_status','report_conversation','deactivate_pair_and_rematch','log_event',
   'delete_my_account_full','assert_admin','check_rate_limit','edit_message','delete_message','mark_read','get_unread_count',
   'set_read_receipts','get_read_state','identity_filter_blocked','detect_crisis_text','register_push_token','unregister_push_token',
   'get_push_prefs','set_push_prefs','touch_push_presence','get_reveal_status','request_reveal','withdraw_reveal','confirm_reveal','get_journey_summary',
   'check_email_domain','set_match_prefs','get_my_match_prefs','get_wait_estimate','try_match_me','get_my_pair_staleness',
   'rematch_if_stale','get_my_pending_warnings','acknowledge_warning','get_my_mute_until','complete_onboarding','export_my_data',
   'normalize_school_domain','email_domain_problem','_analytics_check_range',
   'get_partner_card','get_my_identity','set_show_school','regenerate_my_alias',
   -- 020 support / pause / soft matching
   'submit_support_request','get_my_support_requests','get_support_unread_count','get_support_thread','reply_support_request',
   'pause_me','resume_me','get_pause_state','dismiss_welcome_back','get_partner_pause_state',
   'set_match_soft_prefs','get_my_match_soft_prefs','get_partner_comm_style','join_rematch_waitlist','leave_rematch_waitlist','get_my_wait_info',
   'get_my_research_consent','set_my_consent','get_my_due_checkin','submit_checkin','dismiss_checkin','get_my_survey_responses','delete_my_survey_responses']
   || array['get_terms_version','get_terms_status','accept_terms','get_my_admin_role','submit_appeal','get_my_appeal','join_school_waitlist']; -- 019
  v_allowed_anon text[] := array['check_email_domain','normalize_school_domain','email_domain_problem','detect_crisis_text','identity_filter_blocked']
   || array['get_terms_version','join_school_waitlist']; -- 019: pre-login signup form
  v_bad_auth text; v_bad_anon text;
begin
  select string_agg(p.proname, ', ' order by p.proname) into v_bad_auth
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prorettype <> 'trigger'::regtype
     and has_function_privilege('authenticated', p.oid, 'execute')
     and p.proname <> all (v_allowed_auth) and p.proname not like 'admin\_%';
  perform t.record('authenticated can EXECUTE only intended RPCs', v_bad_auth is null, 'unexpected: ' || coalesce(v_bad_auth, 'none'));
  select string_agg(p.proname, ', ' order by p.proname) into v_bad_anon
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prorettype <> 'trigger'::regtype
     and has_function_privilege('anon', p.oid, 'execute')
     and p.proname <> all (v_allowed_anon);
  perform t.info('anon-executable (each rejects on auth.uid() is null; defense-in-depth only): ' || coalesce(v_bad_anon, 'none'));
  select string_agg(p.proname, ', ' order by p.proname) into v_bad_anon
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')
     and p.proname in ('match_user','_rematch_pair','auto_rematch_inactive','delete_my_account','unregister_push_token','log_admin_action','enforce_rate_limit','send_push_to_user');
  perform t.record('anon cannot EXECUTE internal/mutating functions that do not check auth.uid()', v_bad_anon is null, 'unexpected: ' || coalesce(v_bad_anon, 'none'));
  perform t.info('NOTE: Supabase default privileges grant EXECUTE on new public functions to anon/authenticated; "revoke ... from public" alone does not remove that. Harness stub 00_stubs.sql reproduces the default.');
end $$;
select t.reset();
