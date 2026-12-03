select t.suite('matching');
select t.reset();

-- Basic registration / matching ------------------------------------------------
select t.mkuser(1, 2027);
select t.eq('first registrant is waiting', (select status::text from public.users where id = t.uid(1)), 'waiting');
select t.mkuser(2, 2028);
select t.eq('different grad year is not matched', (select status::text from public.users where id = t.uid(2)), 'waiting');
select t.mkuser(3, 2027);
select t.eq('same grad year matches (new user)', (select status::text from public.users where id = t.uid(3)), 'matched');
select t.eq('same grad year matches (waiting user)', (select status::text from public.users where id = t.uid(1)), 'matched');
select t.eq('matched users share one pair',
  (select count(distinct pair_id)::int from public.users where id in (t.uid(1), t.uid(3))), 1);
select t.eq('exactly one pair row exists', (select count(*)::int from public.pairs), 1);
select t.eq('2028 user still waiting', (select status::text from public.users where id = t.uid(2)), 'waiting');

-- Idempotent re-register does not create a second pair / change status
select t.as_user(3);
select t.lives('re-calling register_and_match is harmless', $$select public.register_and_match(2027, null)$$);
select t.as_super();
select t.eq('still one pair after re-register', (select count(*)::int from public.pairs), 1);

-- FIFO: oldest waiting user is picked --------------------------------------------
select t.reset();
select t.waiting(10, 2030, null, '5 days');   -- oldest
select t.waiting(11, 2030, null, '3 days');
select t.waiting(12, 2030, null, '1 day');
select t.waiting(13, 2031, null, '9 days');    -- older but wrong year
select t.mkuser(14, 2030);
select t.eq('FIFO: newcomer paired with OLDEST waiting same-year user',
  (select pair_id is not null and pair_id = (select pair_id from public.users where id = t.uid(10)) from public.users where id = t.uid(14)), true);
select t.eq('FIFO: younger waiting users untouched',
  (select count(*)::int from public.users where id in (t.uid(11), t.uid(12)) and status = 'waiting'), 2);
select t.eq('FIFO: other-year older user untouched', (select status::text from public.users where id = t.uid(13)), 'waiting');
select t.mkuser(15, 2030);
select t.eq('FIFO: next newcomer gets 2nd oldest',
  (select pair_id = (select pair_id from public.users where id = t.uid(11)) from public.users where id = t.uid(15)), true);

-- Grad-year validation -----------------------------------------------------------
select t.reset();
select t.waiting(20, 2027);
select t.as_uuid(t.uid(20));
select t.throws('grad_year 2023 rejected', $$select public.register_and_match(2023, null)$$, '%Invalid grad_year%');
select t.throws('grad_year 2041 rejected', $$select public.register_and_match(2041, null)$$, '%Invalid grad_year%');
select t.as_anon();
select t.throws('anon cannot register_and_match', $$select public.register_and_match(2027, null)$$);
select t.as_super();

-- .edu blocklist / strict domain --------------------------------------------------
select t.reset();
select t.as_anon();
select t.eq('check_email_domain gmail -> not_edu', (select public.check_email_domain('x@gmail.com')::jsonb ->> 'reason'), 'not_edu');
select t.eq('check_email_domain blocked.edu -> blocked', (select public.check_email_domain('x@blocked.edu')::jsonb ->> 'reason'), 'blocked');
select t.eq('check_email_domain fake.edu -> blocked', (select public.check_email_domain('x@fake.edu')::jsonb ->> 'reason'), 'blocked');
select t.eq('check_email_domain subdomain of blocked root -> blocked', (select public.check_email_domain('x@mail.blocked.edu')::jsonb ->> 'reason'), 'blocked');
select t.eq('check_email_domain garbage -> format', (select public.check_email_domain('not-an-email')::jsonb ->> 'reason'), 'format');
select t.eq('check_email_domain good .edu ok', (select (public.check_email_domain('x@cs.upenn.edu')::jsonb ->> 'ok')), 'true');
select t.eq('check_email_domain case/space tolerant', (select (public.check_email_domain('  X@CS.UPENN.EDU ')::jsonb ->> 'ok')), 'true');
select t.eq('check_email_domain .edu.evil.com -> not_edu', (select public.check_email_domain('x@upenn.edu.evil.com')::jsonb ->> 'reason'), 'not_edu');
select t.as_super();

-- registration of disallowed domains is rejected at the RPC and at the table trigger
select t.as_super();
insert into auth.users(id,email,aud,role) values
  (t.uid(30),'a@gmail.com','authenticated','authenticated'),
  (t.uid(31),'a@blocked.edu','authenticated','authenticated'),
  (t.uid(32),'a@elsewhere.edu','authenticated','authenticated');
select t.as_user(30);
select t.throws('register_and_match rejects non-.edu', $$select public.register_and_match(2027,null)$$, '%email_domain_not_allowed:not_edu%');
select t.as_user(31);
select t.throws('register_and_match rejects blocklisted domain', $$select public.register_and_match(2027,null)$$, '%email_domain_not_allowed:blocked%');
select t.throws('direct INSERT into users with blocked email rejected by trigger',
  format($f$insert into public.users(id,email,grad_year) values (%L,'a@blocked.edu',2027)$f$, t.uid(31)), '%email_domain_not_allowed%');
select t.as_user(32);
select t.lives('non-allowlisted .edu OK when strict mode off', $$select public.register_and_match(2027,null)$$);
select t.as_super();
delete from public.users where id = t.uid(32);
update public.matching_settings set strict_domain_mode = true;
select t.as_user(32);
select t.throws('strict mode rejects non-allowlisted .edu', $$select public.register_and_match(2027,null)$$, '%email_domain_not_allowed:not_allowlisted%');
select t.as_super();
insert into auth.users(id,email,aud,role) values (t.uid(33),'z@cs.upenn.edu','authenticated','authenticated');
select t.as_user(33);
select t.lives('strict mode accepts allowlisted root via subdomain', $$select public.register_and_match(2027,null)$$);
select t.as_super();
update public.matching_settings set strict_domain_mode = false;

-- Same-school preference ------------------------------------------------------------
select t.reset();
select t.waiting(40, 2032, 'old@upenn.edu', '10 days');          -- oldest, other school
select t.waiting(41, 2032, 'mid@test.edu',  '5 days');           -- same school as requester
select t.waiting(42, 2032, 'req@test.edu',  '1 day', '{"same_school_only": true}');
select t.as_user(42);
select t.lives('try_match_me works', $$select public.try_match_me()$$);
select t.as_super();
select t.eq('same_school_only requester skips older other-school user',
  (select pair_id = (select pair_id from public.users where id = t.uid(41)) from public.users where id = t.uid(42)), true);
select t.eq('other-school user remains waiting', (select status::text from public.users where id = t.uid(40)), 'waiting');

-- A waiting user who wants same-school is never picked for a different-school requester
select t.reset();
select t.waiting(43, 2033, 'picky@upenn.edu', '10 days', '{"same_school_only": true}');
select t.mkuser(44, 2033, 'other@test.edu');
select t.eq('newcomer from other school NOT paired with same_school_only user',
  (select status::text from public.users where id = t.uid(44)), 'waiting');
select t.eq('same_school_only user stays waiting', (select status::text from public.users where id = t.uid(43)), 'waiting');
select t.mkuser(45, 2033, 'friend@cs.upenn.edu');
select t.eq('same school newcomer (subdomain normalised) matches picky user',
  (select status::text from public.users where id = t.uid(45)), 'matched');
select t.eq('school_domain normalised', (select school_domain from public.users where id = t.uid(45)), 'upenn.edu');

-- set/get_match_prefs ----------------------------------------------------------------
select t.as_user(44);
select t.lives('set_match_prefs', $$select public.set_match_prefs(true)$$);
select t.eq('get_my_match_prefs reflects setting', (select public.get_my_match_prefs()::jsonb ->> 'same_school_only'), 'true');
select t.eq('get_wait_estimate returns a bucket', (select public.get_wait_estimate()::jsonb ->> 'bucket') is not null, true);
select t.as_super();

-- Exposure of internal matching functions -------------------------------------------------
select t.reset();
select t.mkuser(50, 2027);
select t.mkuser(51, 2028);
select t.as_user(50);
select t.throws('authenticated cannot call match_user() for arbitrary uuid',
  format($f$select public.match_user(%L)$f$, t.uid(51)), '%permission denied%');
select t.throws('authenticated cannot call _rematch_pair()',
  $$select public._rematch_pair(gen_random_uuid())$$, '%permission denied%');
select t.throws('authenticated cannot call auto_rematch_inactive()',
  $$select public.auto_rematch_inactive(null, true)$$, '%permission denied%');
select t.as_anon();
select t.throws('anon cannot call match_user()',
  format($f$select public.match_user(%L)$f$, t.uid(51)), '%permission denied%');
select t.as_super();
select t.reset();
