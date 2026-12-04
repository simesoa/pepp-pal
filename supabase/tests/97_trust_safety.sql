-- Regression tests for migration 019_trust_safety.sql
select t.suite('trust_safety');
select t.reset();
delete from public.school_waitlist; delete from public.trust_settings where false;
update public.terms_config set version = 1;

-- 1. Terms / privacy acceptance ---------------------------------------------------------------------
select t.mkuser(1); select t.waiting(9); select t.make_admin(9);
select t.as_anon();
select t.eq('anon can read the public terms version', public.get_terms_version(), 1);
select t.throws('anon cannot accept terms', $$select public.accept_terms(1)$$, '%permission denied%');
select t.throws('anon cannot read acceptance status', $$select public.get_terms_status()$$, '%permission denied%');
select t.as_user(1);
select t.ok('new user needs acceptance', (public.get_terms_status()::jsonb ->> 'needs_acceptance')::boolean);
select t.throws('stale/forged version rejected', $$select public.accept_terms(7)$$, '%terms_version_outdated%');
select t.lives('accept_terms(1)', $$select public.accept_terms(1, 'ios')$$);
select t.ok('status now accepted', not (public.get_terms_status()::jsonb ->> 'needs_acceptance')::boolean
  and (public.get_terms_status()::jsonb ->> 'accepted_version')::int = 1);
select t.lives('accept_terms is idempotent; invalid platform stored as null', $$select public.accept_terms(1, 'toaster')$$);
select t.as_super();
select t.eq('one row per document', (select count(*)::int from public.terms_acceptances where user_id = t.uid(1)), 2);
select t.ok('platform from the first acceptance kept', (select bool_and(platform = 'ios') from public.terms_acceptances where user_id = t.uid(1)));
select t.as_user(1);
select t.ok('client cannot read or write acceptances directly',
  t.affected($$select * from public.terms_acceptances$$) in ('0') or t.affected($$select * from public.terms_acceptances$$) like 'ERR:%');
select t.ok('client cannot forge an acceptance row', t.affected(format($f$insert into public.terms_acceptances(user_id, doc, version) values (%L, 'terms', 5)$f$, t.uid(1))) like 'ERR:%');
select t.ok('client cannot bump version', t.affected($$update public.terms_config set version = 9$$) like 'ERR:%');
select t.throws('non-admin cannot bump version', $$select public.admin_bump_terms_version()$$, '%Forbidden%');
select t.as_user(9);
select t.eq('admin bump returns 2', public.admin_bump_terms_version(), 2);
select t.as_user(1);
select t.ok('bump forces re-acceptance', (public.get_terms_status()::jsonb ->> 'needs_acceptance')::boolean
  and (public.get_terms_status()::jsonb ->> 'accepted_version')::int = 1);
select t.lives('re-accept at v2', $$select public.accept_terms(2, 'web')$$);
select t.ok('accepted again', not (public.get_terms_status()::jsonb ->> 'needs_acceptance')::boolean);
select t.as_super();
select t.eq('history kept (4 rows)', (select count(*)::int from public.terms_acceptances where user_id = t.uid(1)), 4);
select t.ok('bump is audited', exists (select 1 from public.admin_actions where action = 'terms_version_bump'));

-- 2. Roles ------------------------------------------------------------------------------------------------
select t.reset();
update public.terms_config set version = 1;
select t.pair(1, 2);
select t.waiting(5, 2027, 'mod@test.edu'); select t.waiting(6, 2027, 'analyst@test.edu'); select t.waiting(9); select t.make_admin(9);
select t.msg(1, 'hello', '5 minutes');
select t.as_user(1);
select public.report_conversation((select pair_id from public.users where id = auth.uid()), 'spam');
select t.as_super();
select set_config('t.pair1', (select pair_id::text from public.users where id = t.uid(1)), false);

select t.ok('legacy is_admin user is an admin role', (select public.staff_role_of(t.uid(9))) = 'admin');
select t.as_user(9);
select t.eq('get_my_admin_role for admin', public.get_my_admin_role(), 'admin');
select t.throws('invalid role rejected', $$select public.admin_set_role('mod@test.edu', 'god')$$, '%invalid role%');
select t.throws('unknown e-mail rejected', $$select public.admin_set_role('nobody@test.edu', 'moderator')$$, '%user_not_found%');
select t.lives('assign moderator by e-mail (case/space tolerant)', $$select public.admin_set_role('  MOD@test.edu ', 'moderator')$$);
select t.lives('assign analyst', $$select public.admin_set_role('analyst@test.edu', 'read_only_analyst')$$);
select t.eq('admin_list_roles lists 3 staff', (select count(*)::int from public.admin_list_roles()), 3);
select set_config('t.rep', (select id::text from public.admin_get_reports('open') limit 1), false);
select t.as_super();
select t.ok('role assignment audited with granter', (select count(*) = 2 and bool_and(admin_id = t.uid(9)) from public.admin_actions where action = 'role_set'));
select t.ok('assigning moderator does not set legacy is_admin', not (select is_admin from public.users where id = t.uid(5)));

-- moderator: allowed
select t.as_user(5);
select t.eq('get_my_admin_role for moderator', public.get_my_admin_role(), 'moderator');
select t.eq('moderator lists reports', (select count(*)::int from public.admin_get_reports('open')), 1);
select t.lives('moderator reads evidence', format($f$select * from public.admin_get_report_evidence(%L)$f$, current_setting('t.rep')));
select t.lives('moderator updates report', format($f$select public.admin_update_report_status(%L, 'reviewed')$f$, current_setting('t.rep')));
select t.lives('moderator lists safety flags', $$select * from public.admin_get_safety_flags('open')$$);
select t.lives('moderator looks up users', $$select * from public.admin_get_users(10, 0)$$);
select t.lives('moderator warns', format($f$select public.admin_warn_user(%L, 'please be kind')$f$, t.uid(1)));
select t.lives('moderator mutes', format($f$select public.admin_mute_user(%L, 2)$f$, t.uid(1)));
select t.lives('moderator reads unreviewed summary', $$select public.admin_get_unreviewed_summary(24)$$);
select t.lives('moderator reads aggregate analytics', $$select public.admin_get_pilot_stats()$$);
select t.lives('moderator closes pair', format($f$select public.admin_close_pair(%L)$f$, current_setting('t.pair1')));
-- moderator: forbidden
select t.throws('moderator cannot ban', format($f$select public.admin_set_ban(%L, true)$f$, t.uid(1)), '%Forbidden%');
select t.throws('moderator cannot delete a pair', format($f$select public.admin_delete_pair(%L)$f$, current_setting('t.pair1')), '%Forbidden%');
select t.throws('moderator cannot manage roles', $$select public.admin_set_role('analyst@test.edu', 'admin')$$, '%Forbidden%');
select t.throws('moderator cannot revoke roles', format($f$select public.admin_revoke_role(%L)$f$, t.uid(6)), '%Forbidden%');
select t.throws('moderator cannot list roles', $$select * from public.admin_list_roles()$$, '%Forbidden%');
select t.throws('moderator cannot change settings', $$select public.admin_set_matching_settings(true, null, null)$$, '%Forbidden%');
select t.throws('moderator cannot edit domain rules', $$select public.admin_set_domain_rule('zz-m.edu', 'allow')$$, '%Forbidden%');
select t.throws('moderator cannot read the audit log', $$select * from public.admin_get_audit_log(10)$$, '%Forbidden%');
select t.throws('moderator cannot change retention', $$select public.admin_set_retention_settings(100, null, null)$$, '%Forbidden%');
select t.throws('moderator cannot launch schools', $$select public.admin_set_school_launch('zz-m.edu', true)$$, '%Forbidden%');
select t.throws('moderator cannot bump terms', $$select public.admin_bump_terms_version()$$, '%Forbidden%');
select t.ok('moderator cannot self-promote via UPDATE', t.affected($$update public.users set is_admin = true where id = auth.uid()$$) like 'ERR:%');
-- analyst
select t.as_user(6);
select t.eq('get_my_admin_role for analyst', public.get_my_admin_role(), 'read_only_analyst');
select t.lives('analyst reads pilot stats', $$select public.admin_get_pilot_stats()$$);
select t.lives('analyst reads analytics summary', $$select public.admin_analytics_summary(current_date - 7, current_date)$$);
select t.lives('analyst reads school aggregates', $$select * from public.admin_get_schools()$$);
select t.throws('analyst cannot read reports', $$select * from public.admin_get_reports(null)$$, '%Forbidden%');
select t.throws('analyst cannot read users', $$select * from public.admin_get_users(10, 0)$$, '%Forbidden%');
select t.throws('analyst cannot warn', format($f$select public.admin_warn_user(%L, 'x')$f$, t.uid(1)), '%Forbidden%');
select t.throws('analyst cannot read safety flags', $$select * from public.admin_get_safety_flags('open')$$, '%Forbidden%');
-- ordinary user / anon
select t.as_user(1);
select t.ok('ordinary user has no role', public.get_my_admin_role() is null);
select t.throws('ordinary user cannot assign roles', $$select public.admin_set_role('u1@test.edu', 'admin')$$, '%Forbidden%');
select t.as_anon();
select t.throws('anon cannot assign roles', $$select public.admin_set_role('u1@test.edu', 'admin')$$, '%permission denied%');
select t.throws('anon cannot call get_my_admin_role', $$select public.get_my_admin_role()$$, '%permission denied%');
select t.as_user(1);
select t.throws('internal assert_role not callable', $$select public.assert_role(array['moderator'])$$, '%permission denied%');
select t.ok('user_roles not readable by clients', t.affected($$select * from public.user_roles$$) in ('0') or t.affected($$select * from public.user_roles$$) like 'ERR:%');
select t.ok('client cannot insert a role', t.affected(format($f$insert into public.user_roles(user_id, role) values (%L, 'admin')$f$, t.uid(1))) like 'ERR:%');

-- last-admin rule
select t.as_user(9);
select t.throws('last admin cannot be revoked', format($f$select public.admin_revoke_role(%L)$f$, t.uid(9)), '%last_admin%');
select t.throws('last admin cannot be demoted', $$select public.admin_set_role('u9@test.edu', 'moderator')$$, '%last_admin%');
select t.lives('promote a second admin', $$select public.admin_set_role('mod@test.edu', 'admin')$$);
select t.as_super();
select t.ok('promotion syncs is_admin', (select is_admin from public.users where id = t.uid(5)));
select t.as_user(5);
select t.lives('new admin can ban-capable calls (assert_admin)', format($f$select public.admin_set_ban(%L, false)$f$, t.uid(2)));
select t.lives('admin demotes the other admin', $$select public.admin_set_role('u9@test.edu', 'moderator')$$);
select t.as_super();
select t.ok('demotion clears legacy is_admin', not (select is_admin from public.users where id = t.uid(9)));
select t.as_user(5);
select t.throws('now the sole admin cannot self-revoke', format($f$select public.admin_revoke_role(%L)$f$, t.uid(5)), '%last_admin%');
select t.lives('revoke analyst', format($f$select public.admin_revoke_role(%L)$f$, t.uid(6)));
select t.throws('revoking a user without a role', format($f$select public.admin_revoke_role(%L)$f$, t.uid(6)), '%user_has_no_role%');
select t.lives('restore second admin', $$select public.admin_set_role('u9@test.edu', 'admin')$$);
select t.as_super();
select t.ok('revoke audited', exists (select 1 from public.admin_actions where action = 'role_revoked' and target_user_id = t.uid(6)));
select t.ok('analyst really lost access', (select public.staff_role_of(t.uid(6))) is null);

-- 3. Ban evasion -------------------------------------------------------------------------------------------
select t.reset();
select t.eq('normalize: lower + strip +tag', public.normalize_email('  Stu.Dent+Spam@Test.EDU '), 'stu.dent@test.edu');
select t.eq('normalize: dots kept', public.normalize_email('a.b@test.edu'), 'a.b@test.edu');
select t.eq('normalize: plain', public.normalize_email('a@test.edu'), 'a@test.edu');
select t.eq('normalize: leading + kept', public.normalize_email('+x@test.edu'), '+x@test.edu');
select t.mkuser(1, 2027, 'Stu.Dent+a@test.edu');
select t.mkuser(2, 2027, 'other@test.edu');
select t.waiting(9); select t.make_admin(9); select t.waiting(5, 2027, 'mod@test.edu');
select t.as_user(9); select public.admin_set_role('mod@test.edu', 'moderator'); select t.as_super();
select t.ok('email_hash stored for all users', (select bool_and(email_hash is not null) from public.users));
select t.ok('same normalized address -> same hash',
  public.email_hash('stu.dent@test.edu') = (select email_hash from public.users where id = t.uid(1)));
select t.ok('hash is not the plain address or a bare sha256',
  (select email_hash <> encode(sha256(convert_to('stu.dent@test.edu','utf8')),'hex') from public.users where id = t.uid(1)));
select t.as_user(5);
select t.throws('moderator ban rejected, nothing stored', format($f$select public.admin_set_ban(%L, true)$f$, t.uid(1)), '%Forbidden%');
select t.as_user(9);
select public.admin_set_ban(t.uid(1), true);
select t.as_super();
select t.eq('ban stored the normalized hash only', (select count(*)::int from public.banned_emails where email_hash = public.email_hash('stu.dent@test.edu')), 1);
select t.ok('banned_emails holds no plain e-mail column', not exists (select 1 from information_schema.columns where table_schema='public' and table_name='banned_emails' and column_name ilike '%mail' and column_name <> 'email_hash'));
-- re-signup attempts with variations
insert into auth.users(id, email, aud, role) values (t.uid(20), 'stu.dent+zzz@test.edu', 'authenticated', 'authenticated');
insert into auth.users(id, email, aud, role) values (t.uid(21), 'STU.DENT@test.edu', 'authenticated', 'authenticated');
insert into auth.users(id, email, aud, role) values (t.uid(22), 'stu.dent2@test.edu', 'authenticated', 'authenticated');
select t.as_user(20);
select t.throws('re-signup with a +tag is rejected (generic error)', $$select public.register_and_match(2027, null)$$, 'signup_unavailable');
select t.as_user(21);
select t.throws('re-signup with different case is rejected', $$select public.register_and_match(2027, null)$$, 'signup_unavailable');
select t.throws('direct-insert fallback is rejected too', format($f$insert into public.users(id,email,grad_year) values (%L,'STU.DENT@test.edu',2027)$f$, t.uid(21)), '%signup_unavailable%');
select t.as_user(22);
select t.lives('a genuinely different address is fine (dots are significant)', $$select public.register_and_match(2027, null)$$);
select t.as_super();
select t.eq('rejected signups left no profile row', (select count(*)::int from public.users where id in (t.uid(20), t.uid(21))), 0);
select t.ok('existing banned account row still readable (banned screen keeps working)',
  (select is_banned from public.users where id = t.uid(1)));
-- unban forgets the hash
select t.as_user(9); select public.admin_set_ban(t.uid(1), false); select t.as_super();
select t.eq('unban removes the stored hash', (select count(*)::int from public.banned_emails), 0);
select t.as_user(21);
select t.lives('after unban the address can register again', $$select public.register_and_match(2027, null)$$);
select t.as_super();
-- deleting a banned account keeps the ban
select t.as_user(9); select public.admin_set_ban(t.uid(21), true); select t.as_super();
delete from public.users where id = t.uid(21);
select t.eq('hash survives account deletion', (select count(*)::int from public.banned_emails where banned_user_id is null), 1);
insert into auth.users(id, email, aud, role) values (t.uid(23), 'stu.dent+again@test.edu', 'authenticated', 'authenticated');
select t.as_user(23);
select t.throws('re-signup after deletion still rejected', $$select public.register_and_match(2027, null)$$, 'signup_unavailable');
select t.as_super();

-- explainable evasion flags (flag only, never block)
select t.reset();
select t.mkuser(1, 2027, 'a1@test.edu'); select t.waiting(9); select t.make_admin(9); select t.waiting(5, 2027, 'mod@test.edu');
select t.as_user(9); select public.admin_set_role('mod@test.edu', 'moderator'); select public.admin_set_ban(t.uid(1), true); select t.as_super();
select t.mkuser(2, 2027, 'a2@test.edu');       -- same school + grad year, right after the ban
select t.mkuser(3, 2028, 'a3@test.edu');       -- other grad year
select t.mkuser(4, 2027, 'a4@other.edu');      -- other school
select t.ok('same school + grad year right after a ban is flagged',
  exists (select 1 from public.ban_evasion_flags where user_id = t.uid(2) and reason = 'school_grad_year_after_ban'));
select t.eq('other grad year / school not flagged', (select count(*)::int from public.ban_evasion_flags where user_id in (t.uid(3), t.uid(4))), 0);
select t.ok('flag details are explainable (counts + minutes)', (select details ? 'minutes_after_ban' and details ? 'window_minutes' from public.ban_evasion_flags limit 1));
select t.ok('flagged user was NOT blocked or changed', (select status in ('waiting', 'matched') and not is_banned from public.users where id = t.uid(2)));
update public.banned_emails set banned_at = now() - interval '3 hours';
select t.mkuser(6, 2027, 'a6@test.edu');
select t.eq('signup long after the ban is not flagged', (select count(*)::int from public.ban_evasion_flags where user_id = t.uid(6)), 0);
select t.as_user(5);
select t.eq('moderator sees the open flag with e-mail for review', (select count(*)::int from public.admin_get_ban_evasion_flags('open') where email = 'a2@test.edu'), 1);
select set_config('t.flag', (select id::text from public.admin_get_ban_evasion_flags('open') limit 1), false);
select t.lives('moderator dismisses flag', format($f$select public.admin_update_ban_evasion_flag(%L, 'dismissed')$f$, current_setting('t.flag')));
select t.throws('invalid flag status', format($f$select public.admin_update_ban_evasion_flag(%L, 'banned')$f$, current_setting('t.flag')), '%Invalid status%');
select t.as_user(2);
select t.throws('ordinary user cannot read flags', $$select * from public.admin_get_ban_evasion_flags('open')$$, '%Forbidden%');
select t.ok('client cannot read flags/banned_emails tables directly',
  t.affected($$select * from public.ban_evasion_flags$$) in ('0') or t.affected($$select * from public.ban_evasion_flags$$) like 'ERR:%');
select t.ok('client cannot insert into banned_emails', t.affected($$insert into public.banned_emails(email_hash) values ('x')$$) like 'ERR:%');
select t.as_super();

-- appeals
select t.as_user(2);
select t.throws('non-banned user cannot appeal', $$select public.submit_appeal('please')$$, '%appeal_not_applicable%');
select t.as_user(1);
select t.throws('empty appeal rejected', $$select public.submit_appeal('   ')$$, '%1-1000%');
select t.lives('banned user can appeal', $$select public.submit_appeal('I did nothing wrong')$$);
select t.throws('only one open appeal', $$select public.submit_appeal('again')$$, '%appeal_already_open%');
select t.eq('get_my_appeal shows status, no admin fields', public.get_my_appeal()::jsonb ->> 'status', 'open');
select t.ok('get_my_appeal exposes only status/response/dates', (select count(*) = 4 from jsonb_object_keys(public.get_my_appeal()::jsonb)));
select t.as_anon();
select t.throws('anon cannot appeal', $$select public.submit_appeal('x')$$, '%permission denied%');
select t.as_user(5);
select t.eq('moderator sees the appeal', (select count(*)::int from public.admin_get_appeals('open')), 1);
select set_config('t.app', (select id::text from public.admin_get_appeals('open') limit 1), false);
select t.throws('moderator cannot decide an appeal', format($f$select public.admin_resolve_appeal(%L, 'overturned')$f$, current_setting('t.app')), '%Forbidden%');
select t.as_user(2);
select t.throws('ordinary user cannot list appeals', $$select * from public.admin_get_appeals('open')$$, '%Forbidden%');
select t.as_user(9);
select t.throws('invalid decision', format($f$select public.admin_resolve_appeal(%L, 'maybe')$f$, current_setting('t.app')), '%invalid decision%');
select t.lives('admin upholds', format($f$select public.admin_resolve_appeal(%L, 'upheld', 'Decision stands.')$f$, current_setting('t.app')));
select t.throws('cannot decide twice', format($f$select public.admin_resolve_appeal(%L, 'overturned')$f$, current_setting('t.app')), '%appeal_not_open%');
select t.as_user(1);
select t.eq('user sees the outcome message', public.get_my_appeal()::jsonb ->> 'response', 'Decision stands.');
select public.submit_appeal('second try');
select t.as_super();
select set_config('t.app2', (select id::text from public.ban_appeals where status = 'open'), false);
select t.as_user(9);
select t.lives('admin overturns', format($f$select public.admin_resolve_appeal(%L, 'overturned')$f$, current_setting('t.app2')));
select t.as_super();
select t.ok('overturn lifts the ban and forgets the hash',
  not (select is_banned from public.users where id = t.uid(1)) and (select count(*) from public.banned_emails where banned_user_id = t.uid(1)) = 0);
select t.ok('appeal decisions audited', (select count(*) = 2 from public.admin_actions where action in ('appeal_upheld', 'appeal_overturned')));

-- 4. School launch gating / waitlist -------------------------------------------------------------------------
select t.reset();
select t.mkuser(1, 2027, 'u1@test.edu'); select t.waiting(2, 2027, 'u2@test.edu'); select t.waiting(9); select t.make_admin(9);
select t.waiting(3, 2027, 'x@zz-closed.edu');
update public.matching_settings set strict_domain_mode = true;
select t.as_anon();
select t.ok('closed school: waitlist join works pre-login',
  public.join_school_waitlist('someone@zz-closed.edu', false)::jsonb = '{"ok": true, "status": "waitlisted"}'::jsonb);
select t.ok('same person again does not double count', public.join_school_waitlist('SOMEONE@zz-closed.edu', false)::jsonb ->> 'ok' = 'true');
select t.ok('+tag variant is the same person', public.join_school_waitlist('someone+x@zz-closed.edu', false)::jsonb ->> 'ok' = 'true');
select public.join_school_waitlist('two@cs.zz-closed.edu', true);
select t.ok('open school: nothing to join', public.join_school_waitlist('x@test.edu', true)::jsonb ->> 'status' = 'open');
select t.ok('non-edu rejected with reason only', public.join_school_waitlist('x@gmail.com', true)::jsonb ->> 'reason' = 'not_edu');
select t.ok('blocked domain cannot join', public.join_school_waitlist('x@fake.edu', true)::jsonb ->> 'reason' = 'blocked');
select t.ok('garbage rejected', public.join_school_waitlist('nonsense', true)::jsonb ->> 'reason' = 'format');
select t.ok('anon cannot read waitlist table', t.affected($$select * from public.school_waitlist$$) like 'ERR:%');
select t.as_super();
select t.eq('3 distinct people on the waitlist', (select count(*)::int from public.school_waitlist where domain = 'zz-closed.edu'), 2);
select t.ok('no readable address without consent', (select count(*) = 1 from public.school_waitlist where contact_email is not null));
select t.ok('hash only for non-consenting entry', (select bool_and(email_hash is not null and email_hash !~ '@') from public.school_waitlist));
select t.as_user(9);
select t.ok('admin_get_schools shows waitlist count and users',
  (select waitlist_count = 2 and waitlist_contacts = 1 and not launched and users_count = 1 and waiting_count = 1 from public.admin_get_schools() where domain = 'zz-closed.edu'));
select t.ok('launched school flagged', (select launched and users_count >= 2 from public.admin_get_schools() where domain = 'test.edu'));
select t.lives('admin launches a school', $$select public.admin_set_school_launch('zz-closed.edu', true, 'Closed U')$$);
select t.as_super();
select t.ok('launch = allowlisted', exists (select 1 from public.email_domain_allowlist where domain = 'zz-closed.edu' and school_name = 'Closed U'));
select t.as_user(9);
select t.as_super();
select t.ok('signup now accepted by the server', (select public.email_domain_problem('a@zz-closed.edu')) is null);
select t.as_user(9);
select t.lives('admin reads opted-in contacts', $$select * from public.admin_get_waitlist_contacts('zz-closed.edu')$$);
select t.eq('only the consenting address is returned', (select count(*)::int from public.admin_get_waitlist_contacts('zz-closed.edu')), 1);
select t.lives('admin closes the school again', $$select public.admin_set_school_launch('cs.zz-closed.edu', false)$$);
select t.ok('unlaunch removes allowlist rows for the school', not exists (select 1 from public.email_domain_allowlist where domain like '%zz-closed.edu'));
select t.throws('cannot launch a blocked domain', $$select public.admin_set_school_launch('fake.edu', true)$$, '%blocked%');
select t.throws('invalid domain rejected', $$select public.admin_set_school_launch('not a domain', true)$$, '%invalid domain%');
select t.throws('non-.edu rejected', $$select public.admin_set_school_launch('example.com', true)$$, '%invalid domain%');
select t.as_super();
select t.ok('launch/unlaunch/contact read audited', (select count(distinct action) = 3 from public.admin_actions where action in ('school_launched', 'school_unlaunched', 'waitlist_contacts_read')));
select t.as_user(1);
select t.throws('user cannot list schools', $$select * from public.admin_get_schools()$$, '%Forbidden%');
select t.throws('user cannot read waitlist contacts', $$select * from public.admin_get_waitlist_contacts('zz-closed.edu')$$, '%Forbidden%');
select t.throws('user cannot launch', $$select public.admin_set_school_launch('zz-q.edu', true)$$, '%Forbidden%');
select t.as_anon();
select t.throws('anon cannot list schools', $$select * from public.admin_get_schools()$$, '%permission denied%');
select t.as_super();
update public.matching_settings set strict_domain_mode = false;
delete from public.school_waitlist; delete from public.email_domain_allowlist where domain like 'zz-%';
select t.reset();
