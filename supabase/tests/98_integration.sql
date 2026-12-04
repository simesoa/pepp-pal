-- Regression tests for migration 024_integration_fixes.sql (cross-feature seams of 015–023)
select t.suite('integration');
select t.reset();

-- 1. match_user(): ONE definition carrying every earlier layer ---------------------------------
select t.ok('match_user keeps 022 requester lock, 020 pause + soft ordering, 014 exclusions',
  (select pg_get_functiondef('public.match_user(uuid)'::regprocedure) ~ 'for update;'
      and pg_get_functiondef('public.match_user(uuid)'::regprocedure) like '%_is_paused%'
      and pg_get_functiondef('public.match_user(uuid)'::regprocedure) like '%soft_pref_max_wait_hours%'
      and pg_get_functiondef('public.match_user(uuid)'::regprocedure) like '%public.blocks%'
      and pg_get_functiondef('public.match_user(uuid)'::regprocedure) like '%public.pairs%'));
select t.ok('match_user is not client-callable',
  not has_function_privilege('authenticated', 'public.match_user(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.match_user(uuid)', 'execute'));

-- a banned user (kept as status=waiting by admin_set_ban) must never be handed out as a partner
select t.waiting(1, 2027, null, '3 days'); select t.waiting(2, 2027);
update public.users set is_banned = true where id = t.uid(1);
select t.mkuser(3);        -- registers + matches: oldest waiting is banned user 1, must be skipped
select t.eq('new user is matched with the non-banned waiting user, not the banned one',
  (select pair_id is not null and status = 'matched' from public.users where id = t.uid(2)), true);
select t.eq('banned waiting user stays unmatched', (select status::text from public.users where id = t.uid(1)), 'waiting');

-- pause + soft preference both honoured by the merged function
select t.reset();
select t.waiting(1, 2027, null, '3 hours'); select t.waiting(2, 2027, null, '2 hours'); select t.waiting(3, 2027, null, '1 hour');
select t.as_user(1); select public.pause_me(2, false); select t.as_super();
select public.match_user(t.uid(3));
select t.eq('paused oldest user skipped; requester matched with next', (select status::text from public.users where id = t.uid(2)), 'matched');
select t.eq('paused user still waiting', (select status::text from public.users where id = t.uid(1)), 'waiting');

-- 2. Staff roles on RPCs added after 019 -------------------------------------------------------
select t.reset();
select t.pair(1, 2);
select t.waiting(5, 2027, 'mod@test.edu'); select t.waiting(6, 2027, 'analyst@test.edu'); select t.waiting(7, 2027, 'plain@test.edu');
select t.waiting(9); select t.make_admin(9);
select t.as_user(9);
select public.admin_set_role('mod@test.edu', 'moderator');
select public.admin_set_role('analyst@test.edu', 'read_only_analyst');
select t.as_user(1);
select public.submit_care_alert((select pair_id from public.users where id = auth.uid()), 'other');
select public.submit_support_request('question', 'hello there');
select t.as_user(5);
select t.lives('moderator can list care alerts', $$select public.admin_list_care_alerts()$$);
select t.lives('moderator can list the support queue', $$select public.admin_list_support_requests()$$);
select t.lives('moderator can see safety flag counts', $$select * from public.admin_get_safety_flag_counts()$$);
select t.throws('moderator cannot read research aggregates', $$select public.admin_research_aggregate('checkin_2w')$$, '%Forbidden%');
select t.throws('moderator cannot list resources (admin-only)', $$select public.admin_list_resources()$$, '%Forbidden%');
select t.throws('moderator cannot export the research dataset', $$select public.admin_research_export_dataset()$$, '%Forbidden%');
select t.as_user(6);
select t.lives('analyst can read waitlist summary', $$select public.admin_get_waitlist_summary()$$);
select t.lives('analyst can read research overview', $$select public.admin_research_overview()$$);
select t.throws('analyst cannot list care alerts', $$select public.admin_list_care_alerts()$$, '%Forbidden%');
select t.throws('analyst cannot read the support queue', $$select public.admin_list_support_requests()$$, '%Forbidden%');
select t.as_user(7);
select t.throws('plain user cannot list care alerts', $$select public.admin_list_care_alerts()$$, '%Forbidden%');
select t.throws('plain user cannot see safety flag counts', $$select * from public.admin_get_safety_flag_counts()$$, '%Forbidden%');
select t.as_super();
-- every admin_* function must call a role check (assert_admin / assert_role) first
select t.ok('every admin_* RPC is role-gated',
  not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'admin\_%'
              and pg_get_functiondef(p.oid) !~ 'assert_(admin|role)\('),
  (select string_agg(p.proname, ',') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'admin\_%'
              and pg_get_functiondef(p.oid) !~ 'assert_(admin|role)\('));

-- 3. Account deletion + export across EVERY table added in 015–023 ----------------------------
select t.reset();
select t.pair(1, 2); select t.waiting(3); select t.waiting(9); select t.make_admin(9);
update public.users set school_domain = 'test.edu';
select t.msg(1, 'export-me-A', '1 hour'); select t.msg(2, 'partner-secret-B', '50 minutes');
select t.as_user(1);
select public.accept_terms(1, 'web');
select public.record_age_confirmation(18);
select public.set_show_school('mutual');
select public.regenerate_my_alias();
select public.set_match_soft_prefs('early', 60, array['music']);
select public.set_my_consent('research', true, 'research-v1');
select public.set_my_consent('analytics', true, 'analytics-v1');
select public.submit_support_request('bug', 'my-support-text', true, '1.0.0', 'web');
select public.submit_care_alert((select pair_id from public.users where id = auth.uid()), 'other');
select public.set_push_prefs(true, 22::smallint, 8::smallint, 0);
select t.as_super();
select set_config('t.req', (select id::text from public.support_requests where user_id = t.uid(1) limit 1), false);
select t.as_user(9);
select public.admin_reply_support_request(current_setting('t.req')::uuid, 'admin-reply-text');
select public.admin_warn_user(t.uid(1), 'Please be kind');
select t.as_super();
-- rows no client RPC creates in a single call: insert directly
insert into public.surveys(key, version, title, questions, active)
  values ('it_survey', 1, 'IT', '[{"id":"q1","type":"scale","prompt":"p","min":1,"max":5}]', true);
insert into public.survey_responses(survey_id, user_id, respondent_id, anchor_ref, answers, free_text)
  select id, t.uid(1), gen_random_uuid(), 'a1', '{"q1":4}', '{"q2":"survey-free-text"}' from public.surveys where key = 'it_survey';
insert into public.survey_dismissals(user_id, survey_key, anchor_ref) values (t.uid(1), 'it_survey', 'a2');
insert into public.ban_appeals(user_id, message) values (t.uid(1), 'appeal-text');
insert into public.ban_evasion_flags(user_id, reason) values (t.uid(1), 'school_grad_year_after_ban');
insert into public.banned_emails(email_hash, banned_user_id, banned_by) values ('h-1', t.uid(1), t.uid(1));
insert into public.user_roles(user_id, role, granted_by) values (t.uid(3), 'moderator', t.uid(1));
insert into public.graduation_reminders(pair_id, user_id) select pair_id, t.uid(1) from public.users where id = t.uid(1);
insert into public.pause_states(user_id, paused_at) values (t.uid(3), now()) on conflict do nothing;

select t.as_user(1);
select set_config('t.exp', public.export_my_data()::text, false);
select t.as_super();
select t.ok('export: support request + both sides of the thread', current_setting('t.exp') like '%my-support-text%' and current_setting('t.exp') like '%admin-reply-text%');
select t.ok('export: care alert filed', current_setting('t.exp') like '%"care_alerts_filed": [{%');
select t.ok('export: terms acceptance', current_setting('t.exp') like '%"terms_acceptances": [{%');
select t.ok('export: consents', current_setting('t.exp') like '%research-v1%');
select t.ok('export: survey response incl. free text', current_setting('t.exp') like '%survey-free-text%');
select t.ok('export: appeal', current_setting('t.exp') like '%appeal-text%');
select t.ok('export: alias + school setting + matching prefs', current_setting('t.exp') like '%"show_school": "mutual"%' and current_setting('t.exp') like '%"chronotype": "early"%');
select t.ok('export: own messages', current_setting('t.exp') like '%export-me-A%');
select t.ok('export: NO partner content / identity',
  current_setting('t.exp') not like '%partner-secret-B%' and current_setting('t.exp') not like '%u2@test.edu%'
  and current_setting('t.exp') not like '%' || t.uid(2)::text || '%'
  and current_setting('t.exp') not like '%' || (select alias from public.users where id = t.uid(2)) || '%');
select t.ok('export: NO pair id, respondent id, e-mail hash, staff notes',
  current_setting('t.exp') not like '%' || (select pair_id::text from public.users where id = t.uid(1)) || '%'
  and current_setting('t.exp') not like '%' || (select respondent_id::text from public.survey_responses limit 1) || '%'
  and current_setting('t.exp') not like '%' || (select email_hash from public.users where id = t.uid(1)) || '%'
  and current_setting('t.exp') not like '%admin_note%');
select t.ok('export: NO staff warning text (010 keeps it out)', current_setting('t.exp') not like '%Please be kind%');

-- Deleting the account must work and leave nothing that references the user, in ANY table.
select t.as_user(1);
select t.lives('delete_my_account_full with data in every table', $$select public.delete_my_account_full()$$);
select t.as_super();
select t.ok('auth + profile rows gone', not exists (select 1 from auth.users where id = t.uid(1)) and not exists (select 1 from public.users where id = t.uid(1)));
create or replace function t.refs_to(p_uid uuid) returns text language plpgsql as $$
declare r record; n bigint; out text := '';
begin
  for r in select c.conrelid::regclass::text as tbl, a.attname as col
             from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
            where c.contype = 'f' and c.confrelid in ('public.users'::regclass, 'auth.users'::regclass) loop
    execute format('select count(*) from %s where %I = %L', r.tbl, r.col, p_uid) into n;
    if n > 0 then out := out || r.tbl || '.' || r.col || ' '; end if;
  end loop;
  return out;
end $$;
select t.eq('NO row anywhere still references the deleted user (generic FK sweep over every table)', t.refs_to(t.uid(1)), '');
select t.eq('support threads, survey rows, appeals, consents deleted',
  (select (select count(*) from public.support_requests) + (select count(*) from public.survey_responses)
        + (select count(*) from public.ban_appeals) + (select count(*) from public.research_consents where user_id = t.uid(1))
        + (select count(*) from public.terms_acceptances where user_id = t.uid(1)))::int, 0);
select t.ok('partner is back in the pool (waiting, or re-matched with the other waiting user) and the old pair is gone',
  (select (status = 'waiting' and pair_id is null) or pair_id in (select id from public.pairs where active) from public.users where id = t.uid(2)));
select t.ok('ban-evasion hash kept after deletion, detached from the user (retention disclosed in the privacy policy)',
  exists (select 1 from public.banned_emails where email_hash = 'h-1' and banned_user_id is null));
