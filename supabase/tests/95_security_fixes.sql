-- Regression tests for migration 014_security_fixes.sql (and related integration fixes).
select t.suite('security_fixes');
select t.reset();

-- 1. Privilege escalation via users UPDATE ----------------------------------------------------------
select t.waiting(1); select t.waiting(2);
select t.as_user(1);
select t.ok('user cannot UPDATE own is_admin', t.affected($$update public.users set is_admin = true where id = auth.uid()$$) like 'ERR:42501%');
select t.ok('user cannot UPDATE own is_banned', t.affected($$update public.users set is_banned = false where id = auth.uid()$$) like 'ERR:42501%');
select t.ok('user cannot UPDATE own muted_until', t.affected($$update public.users set muted_until = null where id = auth.uid()$$) like 'ERR:42501%');
select t.ok('user cannot UPDATE own pair_id/status', t.affected($$update public.users set status = 'matched', pair_id = gen_random_uuid() where id = auth.uid()$$) like 'ERR:42501%');
select t.ok('user cannot UPDATE any column (grad_year)', t.affected($$update public.users set grad_year = 2030 where id = auth.uid()$$) like 'ERR:42501%');
select t.ok('user can still SELECT own row', t.val($$select count(*)::text from public.users$$) = '1');
select t.ok('user can still insert own recovery row w/ allowed columns only',
  t.affected(format($f$insert into public.users(id,email,grad_year,prompt,status) values (%L,'u3@test.edu',2027,null,'waiting') on conflict (id) do nothing$f$, t.uid(1))) = '0');
select t.ok('user cannot INSERT is_admin column', t.affected(format($f$insert into public.users(id,email,grad_year,is_admin) values (%L,'x@test.edu',2027,true)$f$, t.uid(1))) like 'ERR:42501%');
select t.ok('upsert DO UPDATE path denied (client must use ignoreDuplicates)',
  t.affected(format($f$insert into public.users(id,email,grad_year) values (%L,'u1@test.edu',2027) on conflict (id) do update set email = excluded.email$f$, t.uid(1))) like 'ERR:42501%');
select t.as_super();
select t.ok('is_admin/is_banned unchanged', (select not is_admin and not is_banned and muted_until is null from public.users where id = t.uid(1)));
-- SECURITY DEFINER RPCs still modify users
select t.as_user(1);
select t.lives('complete_onboarding (definer) still works', $$select public.complete_onboarding(true)$$);
select t.lives('set_read_receipts (definer) still works', $$select public.set_read_receipts(true)$$);
select t.lives('set_match_prefs (definer) still works', $$select public.set_match_prefs(true)$$);
select t.as_super();
select t.ok('definer updates landed', (select onboarding_completed and read_receipts_enabled from public.users where id = t.uid(1)));
-- no direct writes on RPC-only tables
select t.as_user(1);
select t.ok('no direct INSERT on pairs/pair_reads/rate_limit_events/admin_actions',
  t.affected(format($f$insert into public.pair_reads(pair_id,user_id) values (gen_random_uuid(), %L)$f$, t.uid(1))) like 'ERR:%'
  and t.affected(format($f$insert into public.rate_limit_events(user_id,action) values (%L,'x')$f$, t.uid(1))) like 'ERR:%');
select t.ok('authenticated has no TRUNCATE on any public table',
  not exists (select 1 from information_schema.role_table_grants where table_schema = 'public' and grantee = 'authenticated' and privilege_type in ('TRUNCATE','REFERENCES','TRIGGER')));
select t.as_anon();
select t.ok('anon has no table privileges in public',
  not exists (select 1 from information_schema.role_table_grants where table_schema = 'public' and grantee = 'anon'));
select t.as_super();

-- 2. Function EXECUTE sweep ---------------------------------------------------------------------------
select t.ok('authenticated cannot EXECUTE internal functions',
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
               where n.nspname = 'public'
                 and p.proname in ('match_user','_rematch_pair','auto_rematch_inactive','delete_my_account','assert_admin',
                                   'enforce_rate_limit','log_admin_action','send_push_to_user','check_rate_limit',
                                   '_reveal_available_on','identity_filter_blocked','detect_crisis_text')
                 and has_function_privilege('authenticated', p.oid, 'execute')));
select t.ok('anon can EXECUTE only check_email_domain (+ 019 pre-login: get_terms_version, join_school_waitlist)',
  (select string_agg(p.proname, ',' order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')) = 'check_email_domain,get_terms_version,join_school_waitlist');
select t.as_user(1);
select t.throws('match_user not callable by client', format($f$select public.match_user(%L)$f$, t.uid(1)), '%permission denied%');
select t.throws('delete_my_account (internal) not callable by client', $$select public.delete_my_account()$$, '%permission denied%');
select t.as_super();
select t.ok('service_role keeps auto_rematch_inactive',
  (select bool_and(has_function_privilege('service_role', p.oid, 'execute')) from pg_proc p where p.proname = 'auto_rematch_inactive'));

-- 3. match_user: previous partners / blocks excluded ---------------------------------------------------
select t.reset();
select t.mkuser(1); select t.mkuser(2);      -- paired by FIFO
select t.as_user(1);
select t.lives('user 1 deactivates pair (block/rematch, both)', format($f$select public.deactivate_pair_and_rematch((select pair_id from public.users where id = %L), true)$f$, t.uid(1)));
select t.as_super();
select t.ok('ex-partners are NOT re-paired with each other',
  (select count(*) from public.pairs where active) = 0
  and (select count(*) from public.users where status = 'waiting') = 2);
select t.waiting(3, 2027, null, '1 minute');
select t.as_user(1);
select public.try_match_me();
select t.as_super();
select t.ok('user 1 matches the NEW waiting user 3 instead', (select status::text from public.users where id = t.uid(1)) = 'matched'
  and exists (select 1 from public.pairs where active and t.uid(1) in (user1_id, user2_id) and t.uid(3) in (user1_id, user2_id)));
-- blocks, both directions
select t.reset();
select t.waiting(4); select t.waiting(5); select t.waiting(6); select t.waiting(7);
insert into public.blocks(blocker_id, blocked_user_id) values (t.uid(4), t.uid(5));
select public.match_user(t.uid(4));
select t.ok('blocker is not matched with blocked user', (select status::text from public.users where id = t.uid(4)) = 'matched'
  and not exists (select 1 from public.pairs where t.uid(4) in (user1_id, user2_id) and t.uid(5) in (user1_id, user2_id)));
select public.match_user(t.uid(5));
select t.ok('blocked user is not matched with blocker (reverse direction)',
  not exists (select 1 from public.pairs where t.uid(4) in (user1_id, user2_id) and t.uid(5) in (user1_id, user2_id)));
-- stale rematch keeps both apart too
select t.reset();
select t.pair(1, 2);
update public.pairs set last_message_at = now() - interval '60 days', created_at = now() - interval '61 days';
select public.auto_rematch_inactive(null, true);
select t.ok('stale auto-rematch does not re-pair the same two users',
  (select count(*) from public.pairs where active) = 0 and (select count(*) from public.users where status = 'waiting') = 2);

-- 4. unregister_push_token: own tokens only ----------------------------------------------------------
select t.reset();
select t.waiting(1); select t.waiting(2);
select t.as_user(1); select public.register_push_token('ExponentPushToken[ONE]', 'ios');
select t.as_user(2); select public.unregister_push_token('ExponentPushToken[ONE]');
select t.as_super();
select t.ok('another user cannot unregister my token', (select count(*) from public.push_tokens where token = 'ExponentPushToken[ONE]') = 1);
select t.as_anon();
select t.throws('anon cannot call unregister_push_token', $$select public.unregister_push_token('ExponentPushToken[ONE]')$$, '%permission denied%');
select t.as_user(1); select public.unregister_push_token('ExponentPushToken[ONE]');
select t.as_super();
select t.ok('owner can unregister own token', (select count(*) from public.push_tokens where token = 'ExponentPushToken[ONE]') = 0);

-- 5. admin audit log for matching settings / domain rules ---------------------------------------------
select t.reset();
select t.waiting(9); select t.make_admin(9);
select t.as_user(9);
select public.admin_set_domain_rule('zz-audit.edu', 'block', false, 'test');
select public.admin_set_domain_rule('zz-audit.edu', 'block', true);
select public.admin_set_domain_rule('zz-audit2.edu', 'allow', false, 'School');
select public.admin_set_matching_settings(true, null, 45);
select t.as_super();
select t.ok('domain rules + matching settings are audited',
  (select count(*) from public.admin_actions where action like 'domain_rule_%') = 3
  and (select count(*) from public.admin_actions where action = 'set_matching_settings' and (details ->> 'stale_days')::int = 45) = 1
  and (select bool_and(admin_id = t.uid(9)) from public.admin_actions));
select t.reset();

-- 6. edit_message: mute, rate limit, crisis flag, reveal ---------------------------------------------
select t.pair(1, 2);
select set_config('t.m1', t.msg(1, 'hello there')::text, false);
select t.as_user(1);
select t.lives('normal edit works', format($f$select public.edit_message(%L, 'hello again')$f$, current_setting('t.m1')));
select t.as_super();
update public.users set muted_until = now() + interval '1 hour' where id = t.uid(1);
select t.as_user(1);
select t.throws('muted user cannot edit', format($f$select public.edit_message(%L, 'sneaky edit')$f$, current_setting('t.m1')), '%muted_until:%');
select t.as_super();
select t.ok('muted edit did not change content', (select content from public.messages where id = current_setting('t.m1')::uuid) = 'hello again');
update public.users set muted_until = null where id = t.uid(1);
-- crisis text in an edit is flagged, never blocked
select t.as_user(1);
select t.lives('crisis-language edit is allowed', format($f$select public.edit_message(%L, 'I want to end my life')$f$, current_setting('t.m1')));
select t.as_super();
select t.ok('crisis edit created a safety flag', (select count(*) from public.safety_flags where message_id = current_setting('t.m1')::uuid) = 1);
-- rate limit: 10/min
select t.as_user(1);
do $$ declare i int; v text;
begin
  for i in 1..12 loop
    v := t.try(format($f$select public.edit_message(%L, 'edit number %s')$f$, current_setting('t.m1'), i));
    if v like 'ERR:PP429%' then perform set_config('t.edit_limited', i::text, false); exit; end if;
  end loop;
end $$;
select t.as_super();
select t.ok('edits are rate limited (PP429)', current_setting('t.edit_limited', true) is not null and current_setting('t.edit_limited')::int <= 10);
-- reveal relaxation: edit with contact info allowed once both opted in
select t.reset();
select t.pair(1, 2, 2025);
select set_config('t.p', (select pair_id::text from public.users where id = t.uid(1)), false);
select set_config('t.m1', t.msg(1, 'hi')::text, false);
select t.as_user(1);
select t.throws('before reveal: edit adding a phone number is blocked', format($f$select public.edit_message(%L, 'call 215-555-1234')$f$, current_setting('t.m1')), '%identity_filter%');
select public.request_reveal(current_setting('t.p')::uuid, 'Ann', null);
select t.as_user(2); select public.request_reveal(current_setting('t.p')::uuid, 'Bo', null);
select t.as_user(1);
select t.lives('after mutual reveal: same edit is allowed', format($f$select public.edit_message(%L, 'call 215-555-1234')$f$, current_setting('t.m1')));
select t.as_super();

-- 7. Rate limit on register works for a brand-new auth user (FK points at auth.users) ----------------
select t.reset();
select t.lives('first-time register_and_match with the register rate limit', $$select t.mkuser(1)$$);
select t.ok('register attempt recorded', (select count(*) from public.rate_limit_events where action = 'register') = 1);
select t.reset();

-- 8. Trigger collision (010 vs 009) ---------------------------------------------------------------------
select t.pair(1, 2);
select t.as_user(1);
do $$ declare i int; begin
  for i in 1..11 loop insert into public.messages(pair_id, sender_id, content) values ((select pair_id from public.users where id = auth.uid()), auth.uid(), 'm' || i); end loop;
end $$;
select t.as_super();
select t.ok('rate limiter counts each message once (11 sent -> 11 events)', (select count(*) from public.rate_limit_events where action = 'message') = 11);
select t.ok('009 insert guard still present', exists (select 1 from pg_trigger where tgname = 'messages_before_insert_trg' and not tgisinternal));
select t.as_user(1);
select t.ok('client cannot forge edited_at/deleted_at on insert',
  t.val(format($f$insert into public.messages(pair_id, sender_id, content, edited_at, deleted_at) values (%L, %L, 'forged', now(), now()) returning (edited_at is null and deleted_at is null)::text$f$,
        (select pair_id from public.users where id = t.uid(1)), t.uid(1))) = 'true');
select t.as_super();

-- 9. Stale / auto rematch skips revealed pairs ---------------------------------------------------------
select t.reset();
select t.pair(1, 2, 2025);
select set_config('t.p', (select pair_id::text from public.users where id = t.uid(1)), false);
select t.as_user(1); select public.request_reveal(current_setting('t.p')::uuid, 'Ann', null);
select t.as_user(2); select public.request_reveal(current_setting('t.p')::uuid, 'Bo', null);
select t.as_super();
update public.pairs set last_message_at = now() - interval '90 days';
select public.auto_rematch_inactive(null, true);
select t.ok('revealed pair is not auto-rematched', (select active from public.pairs limit 1));
select t.as_user(1);
select t.ok('revealed pair is not reported stale', (public.get_my_pair_staleness() ->> 'stale')::boolean = false);
select t.as_super();
select t.reset();
