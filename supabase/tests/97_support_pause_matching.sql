-- Regression tests for migration 020_support_pause_matching.sql
select t.suite('support_pause_matching');
select t.reset();

-- helper: which test-user number is n's partner (null if none)
create or replace function t.partner(n int) returns uuid language sql stable as $$
  select case when p.user1_id = t.uid(n) then p.user2_id else p.user1_id end
    from public.pairs p join public.users u on u.pair_id = p.id where u.id = t.uid(n) and p.active
$$;

-- ═══════════════════════ 1. SUPPORT ═══════════════════════
select t.pair(1, 2);
select t.waiting(9, 2031); select t.make_admin(9);

select t.as_user(1);
select set_config('t.req1', public.submit_support_request('bug', 'The chat froze when I sent a photo', false, '1.2.3', 'ios')::text, false);
select t.ok('submit returns an id', current_setting('t.req1')::uuid is not null);
select t.throws('bad category rejected', $$select public.submit_support_request('nope', 'hello there')$$, '%invalid category%');
select t.throws('too-short message rejected', $$select public.submit_support_request('question', 'hi')$$, '%too short%');
select t.throws('too-long message rejected', $$select public.submit_support_request('question', repeat('a', 2001))$$, '%too long%');
select t.ok('client cannot write support_requests directly',
  t.affected(format($f$insert into public.support_requests(user_id, category) values (%L, 'bug')$f$, t.uid(1))) like 'ERR:%');
select t.ok('client cannot read support tables directly',
  t.try('select count(*) from public.support_requests') in ('0') or t.try('select count(*) from public.support_requests') like 'ERR:%');
select t.as_super();
select t.eq('app version/platform stored', (select app_version || '/' || platform from public.support_requests where id = current_setting('t.req1')::uuid), '1.2.3/ios');

-- caps: 5 open requests, then 5/hour (PP429)
select t.as_user(1);
select public.submit_support_request('question', 'question number two ok');
select public.submit_support_request('question', 'question number three');
select public.submit_support_request('question', 'question number four');
select public.submit_support_request('question', 'question number five');
select t.throws('open-request cap (5) enforced', $$select public.submit_support_request('question', 'question six')$$, '%too_many_open_requests%');
select t.as_super();
update public.support_requests set status = 'resolved' where user_id = t.uid(1);
select t.as_user(1);
select t.throws('rate limited after 5 per hour', $$select public.submit_support_request('question', 'question number six')$$, '%rate_limited:support%');
select t.as_super();
delete from public.support_requests where id <> current_setting('t.req1')::uuid;
update public.support_requests set status = 'open' where id = current_setting('t.req1')::uuid;
delete from public.rate_limit_events;

-- isolation
select t.as_user(2);
select t.eq('partner sees none of user 1''s requests', (public.get_my_support_requests()::jsonb), '[]'::jsonb);
select t.throws('partner cannot read user 1 thread', format($f$select public.get_support_thread(%L)$f$, current_setting('t.req1')), '%not_found%');
select t.throws('partner cannot reply to user 1 thread', format($f$select public.reply_support_request(%L, 'hey')$f$, current_setting('t.req1')), '%not_found%');
select t.as_anon();
select t.throws('anon cannot submit', $$select public.submit_support_request('question', 'hello hello')$$, '%permission denied%');
select t.as_user(1);
select t.throws('non-admin cannot list queue', $$select public.admin_list_support_requests()$$, '%Forbidden%');
select t.throws('non-admin cannot reply as admin', format($f$select public.admin_reply_support_request(%L, 'hi')$f$, current_setting('t.req1')), '%Forbidden%');
select t.throws('non-admin cannot list canned replies', $$select public.admin_list_canned_replies()$$, '%Forbidden%');

-- admin queue + reply + push
select t.as_super();
delete from net.calls_log;
select t.as_user(1); select public.register_push_token('ExponentPushToken[S1]', 'ios');
select t.as_user(9);
select t.ok('admin queue lists the request', (public.admin_list_support_requests('open')::jsonb) @> format('[{"id":"%s"}]', current_setting('t.req1'))::jsonb);
select t.ok('queue hides the email unless the user allowed it', (select (x->>'reply_email') is null from json_array_elements(public.admin_list_support_requests()) x limit 1));
select t.ok('queue never exposes user ids', public.admin_list_support_requests()::text not like '%' || t.uid(1)::text || '%');
select t.ok('canned replies seeded', json_array_length(public.admin_list_canned_replies()) >= 3);
select public.admin_reply_support_request(current_setting('t.req1')::uuid, 'Thanks, we are on it – secret-body-text', 'in_progress');
select t.as_super();
select t.eq('generic push sent once', (select count(*)::int from net.calls_log), 1);
select t.ok('push carries no reply text', (select body::text not like '%secret-body-text%' and body::text like '%reply%' from net.calls_log limit 1));
select t.ok('audit log has no message text', (select count(*) = 1 and bool_and(details::text not like '%secret-body-text%') from public.admin_actions where action = 'support_reply'));
select t.as_user(1);
select t.eq('unread count 1', public.get_support_unread_count(), 1);
select t.ok('list shows unread', (public.get_my_support_requests()::jsonb)->0->>'unread' = '1');
select t.ok('thread shows the reply and no admin id', public.get_support_thread(current_setting('t.req1')::uuid)::text like '%secret-body-text%'
  and public.get_support_thread(current_setting('t.req1')::uuid)::text not like '%admin_id%');
select t.eq('reading marks as read', public.get_support_unread_count(), 0);
select t.lives('user follow-up works', format($f$select public.reply_support_request(%L, 'thank you!')$f$, current_setting('t.req1')));
select t.as_user(9);
select public.admin_set_support_status(current_setting('t.req1')::uuid, 'closed');
select t.throws('invalid status rejected', format($f$select public.admin_set_support_status(%L, 'bogus')$f$, current_setting('t.req1')), '%invalid status%');
select t.as_user(1);
select t.throws('closed request cannot be replied to', format($f$select public.reply_support_request(%L, 'more')$f$, current_setting('t.req1')), '%request_closed%');
select t.as_user(9);
select public.admin_set_support_status(current_setting('t.req1')::uuid, 'resolved');
select t.as_user(1);
select public.reply_support_request(current_setting('t.req1')::uuid, 'actually one more thing');
select t.as_super();
select t.eq('reply on a resolved request reopens it', (select status from public.support_requests where id = current_setting('t.req1')::uuid), 'open');

-- email reply opt-in
select t.as_user(1);
select set_config('t.req2', public.submit_support_request('account', 'please write me back', true, null, 'plan9')::text, false);
select t.as_user(9);
select t.eq('email visible to admin only when opted in',
  (select x->>'reply_email' from json_array_elements(public.admin_list_support_requests()) x where x->>'id' = current_setting('t.req2')), 'u1@test.edu');
select t.eq('unknown platform stored as unknown', (select x->>'platform' from json_array_elements(public.admin_list_support_requests()) x where x->>'id' = current_setting('t.req2')), 'unknown');
select t.as_super();

-- canned reply CRUD
select t.as_user(9);
select set_config('t.canned', public.admin_upsert_canned_reply(null, 'Test', 'Body')::text, false);
select public.admin_upsert_canned_reply(current_setting('t.canned')::uuid, 'Test2', 'Body2', false);
select public.admin_delete_canned_reply(current_setting('t.canned')::uuid);
select t.ok('canned reply deleted', (select count(*) = 0 from json_array_elements(public.admin_list_canned_replies()) x where x->>'id' = current_setting('t.canned')));
select t.as_super();

-- ═══════════════════════ 2. PAUSE ═══════════════════════
select t.as_user(1);
select t.throws('0 weeks rejected', $$select public.pause_me(0)$$, '%between 1 and 8%');
select t.throws('9 weeks rejected', $$select public.pause_me(9)$$, '%between 1 and 8%');
select t.eq('not paused initially', (public.get_pause_state()->>'paused')::boolean, false);
select t.as_user(2);
select t.eq('partner state: not paused', (public.get_partner_pause_state()->>'paused')::boolean, false);
select t.as_super();

-- stale pair setup: last message 60 days ago; also a control stale pair (3,4)
select t.pair(3, 4);
update public.pairs set last_message_at = now() - interval '60 days', created_at = now() - interval '90 days';
select t.as_user(1);
select t.ok('baseline: pair 1-2 is stale', (public.get_my_pair_staleness()->>'stale')::boolean);

select t.as_user(1);
select t.ok('pause_me(2) returns paused state', (public.pause_me(2, false)->>'paused')::boolean);
select t.ok('own state has resume_at', public.get_pause_state()->>'resume_at' is not null);
select t.as_user(2);
select t.eq('partner sees paused', (public.get_partner_pause_state()->>'paused')::boolean, true);
select t.ok('no return date unless shared', public.get_partner_pause_state()->>'return_date' is null);
select t.ok('partner payload has no ids / reason', public.get_partner_pause_state()::text not like '%' || t.uid(1)::text || '%'
  and public.get_partner_pause_state()::text not like '%reason%' and public.get_partner_pause_state()::text not like '%paused_at%');
select t.ok('inactive nudge suppressed while paused', (public.get_partner_pause_state()->>'inactive_grace')::boolean);
select t.ok('PAUSED pair is not stale (partner view)', not (public.get_my_pair_staleness()->>'stale')::boolean);
select t.throws('cannot rematch_if_stale a paused pair', $$select public.rematch_if_stale()$$, '%not inactive%');
select t.as_user(1);
select t.ok('PAUSED pair is not stale (own view)', not (public.get_my_pair_staleness()->>'stale')::boolean);
select t.as_super();
select t.eq('auto_rematch_inactive skips the paused pair (control pair 3-4 is rematched)', public.auto_rematch_inactive(30, true), 1);
select t.ok('pair 1-2 still active and matched', (select active from public.pairs where id = (select pair_id from public.users where id = t.uid(1))));
select t.ok('pair 3-4 deactivated and both users waiting again', (select count(*) from public.users where id in (t.uid(3), t.uid(4)) and status = 'waiting') = 2
  and (select count(*) from public.pairs where active) = 1);

-- share_return
select t.as_user(1);
select public.pause_me(3, true);
select t.as_user(2);
select t.ok('opt-in return date shown (date only)', (public.get_partner_pause_state()->>'return_date') ~ '^\d{4}-\d{2}-\d{2}$');
select t.as_user(1);
select public.pause_me(null, true);
select t.as_user(2);
select t.ok('until-resumed pause never shows a date', public.get_partner_pause_state()->>'return_date' is null);
select t.as_super();
select t.eq('indefinite pause survives auto_rematch (force)', public.auto_rematch_inactive(30, true), 0);

-- notifications muted while paused
select t.as_user(1); select public.register_push_token('ExponentPushToken[P1]', 'ios');
select t.as_super();
delete from net.calls_log;
select public.send_push_to_user(t.uid(1), 'x', 'message', false, 0);
select t.eq('push muted for paused user', (select count(*)::int from net.calls_log), 0);

-- resume: clock restarts, welcome card, push works again
select t.as_user(1);
select t.ok('resume_me', not (public.resume_me()->>'paused')::boolean);
select t.ok('welcome_back pending', (public.get_pause_state()->>'welcome_back')::boolean);
select t.ok('after resume pair is NOT immediately stale (clock restarts)', not (public.get_my_pair_staleness()->>'stale')::boolean);
select public.dismiss_welcome_back();
select t.ok('welcome_back dismissed', not (public.get_pause_state()->>'welcome_back')::boolean);
select t.as_super();
select t.eq('auto_rematch does not take a just-resumed pair', public.auto_rematch_inactive(30, true), 0);
select public.send_push_to_user(t.uid(1), 'x', 'message', false, 0);
select t.eq('push flows again after resume', (select count(*)::int from net.calls_log), 1);

-- auto-resume by expiry (no cron): resume_at in the past, ended_at null
select t.as_user(1); select public.pause_me(1, false);
select t.as_super();
update public.pause_states set resume_at = now() - interval '1 hour' where user_id = t.uid(1);
select t.as_user(1);
select t.ok('expired pause = not paused', not (public.get_pause_state()->>'paused')::boolean);
select t.ok('expired pause shows welcome-back card', (public.get_pause_state()->>'welcome_back')::boolean);
select t.ok('expired pause: pair not stale (clock = expiry)', not (public.get_my_pair_staleness()->>'stale')::boolean);
select t.as_user(2);
select t.eq('partner no longer sees a break', (public.get_partner_pause_state()->>'paused')::boolean, false);
select t.ok('inactive nudge still suppressed shortly after a break', (public.get_partner_pause_state()->>'inactive_grace')::boolean);
select t.as_super();
select t.eq('auto_rematch (force) leaves the expired-pause pair alone', public.auto_rematch_inactive(30, true), 0);
-- 40 days later with silence it is stale again
update public.pause_states set resume_at = now() - interval '40 days', ended_at = null where user_id = t.uid(1);
select t.eq('stale again 40 days after the break ended', public.auto_rematch_inactive(30, true), 1);

-- matching skips paused users, both ways
select t.reset();
select t.waiting(5, 2027, null, '3 hours'); select t.waiting(6, 2027, null, '2 hours'); select t.waiting(9, 2031); select t.make_admin(9);
select t.as_user(5); select public.pause_me(1, false);
select t.as_super();
select public.match_user(t.uid(6));
select t.ok('waiting user is not matched with a paused one', t.partner(6) is null and t.partner(5) is null);
select public.match_user(t.uid(5));
select t.ok('paused requester is not matched', t.partner(5) is null);
select t.as_user(5); select public.resume_me();
select t.as_super();
select t.eq('resume_me re-attempts matching', t.partner(5), t.uid(6));

-- ═══════════════════════ 3. MATCHING PREFERENCES ═══════════════════════
select t.reset();
select t.waiting(9, 2031); select t.make_admin(9);

-- validation
select t.waiting(1);
select t.as_user(1);
select t.throws('6 interests rejected', $$select public.set_match_soft_prefs(null, null, array['music','books','gaming','travel','pets','science'], null)$$, '%at most 5%');
select t.throws('unknown interest rejected', $$select public.set_match_soft_prefs(null, null, array['music','hacking'], null)$$, '%unknown interest%');
select t.throws('bad chronotype rejected', $$select public.set_match_soft_prefs('owl')$$, '%invalid chronotype%');
select t.throws('bad comm style rejected', $$select public.set_match_soft_prefs(null, null, null, 'loud')$$, '%invalid comm style%');
select t.throws('tz out of range rejected', $$select public.set_match_soft_prefs(null, 900)$$, '%time zone%');
select t.lives('valid prefs saved', $$select public.set_match_soft_prefs('night', -300, array['music','music','books'], 'steady')$$);
select t.ok('prefs round-trip (interests de-duplicated)', public.get_my_match_soft_prefs()::jsonb @> '{"chronotype":"night","tz_offset_minutes":-300,"comm_style":"steady"}'
  and jsonb_array_length((public.get_my_match_soft_prefs()::jsonb)->'interests') = 2);
select t.lives('clearing prefs works', $$select public.set_match_soft_prefs()$$);
select t.eq('cleared', (public.get_my_match_soft_prefs()::jsonb)->>'chronotype', null);
select t.as_anon();
select t.throws('anon cannot set prefs', $$select public.set_match_soft_prefs('early')$$, '%permission denied%');
select t.as_super();

-- tie-break among eligible waiting users (default max wait 24h)
select t.eq('default soft max wait is 24h', (select soft_pref_max_wait_hours from public.matching_settings where id), 24);
-- A: oldest, no overlap; B: newer, shares 2 interests with R. R is brand new.
select t.reset();
select t.waiting(1, 2027, null, '3 hours', '{"interests":["sports_fitness"]}');
select t.waiting(2, 2027, null, '2 hours', '{"interests":["music","books"]}');
select t.waiting(3, 2027, null, '1 minute', '{"interests":["music","books","gaming"]}');
select public.match_user(t.uid(3));
select t.eq('soft tie-break: shared interests beat FIFO among equals', t.partner(3), t.uid(2));

-- chronotype + tz
select t.reset();
select t.waiting(1, 2027, null, '3 hours', '{"chronotype":"early","tz_offset_minutes":-300}');
select t.waiting(2, 2027, null, '2 hours', '{"chronotype":"night","tz_offset_minutes":-360}');
select t.waiting(3, 2027, null, '1 minute', '{"chronotype":"night","tz_offset_minutes":-300}');
select public.match_user(t.uid(3));
select t.eq('chronotype/time-zone tie-break', t.partner(3), t.uid(2));

-- no prefs anywhere => pure FIFO
select t.reset();
select t.waiting(1, 2027, null, '3 hours'); select t.waiting(2, 2027, null, '2 hours'); select t.waiting(3, 2027, null, '1 minute');
select public.match_user(t.uid(3));
select t.eq('no prefs: FIFO (oldest waiter)', t.partner(3), t.uid(1));

-- prefs never reduce match speed: a single zero-score candidate is still matched at once
select t.reset();
select t.waiting(1, 2027, null, '1 hour', '{"interests":["pets"]}');
select t.waiting(2, 2027, null, '1 minute', '{"interests":["music"],"chronotype":"early"}');
select public.match_user(t.uid(2));
select t.eq('zero-score candidate still matched immediately', t.partner(2), t.uid(1));

-- max wait: starved candidate (waited > 24h) wins over a better-scoring newer one
select t.reset();
select t.waiting(1, 2027, null, '30 hours', '{}');
select t.waiting(2, 2027, null, '2 hours', '{"interests":["music","books"]}');
select t.waiting(3, 2027, null, '1 minute', '{"interests":["music","books"]}');
select public.match_user(t.uid(3));
select t.eq('waited past the limit: FIFO beats soft prefs', t.partner(3), t.uid(1));

-- requester who waited past the limit ignores their own soft prefs too
select t.reset();
select t.waiting(1, 2027, null, '3 hours', '{}');
select t.waiting(2, 2027, null, '2 hours', '{"interests":["music","books"]}');
select t.waiting(3, 2027, null, '30 hours', '{"interests":["music","books"]}');
select public.match_user(t.uid(3));
select t.eq('starved requester: plain FIFO', t.partner(3), t.uid(1));

-- admin max wait 0 disables soft prefs entirely; admin controls validated + audited
select t.reset();
select t.waiting(9, 2031); select t.make_admin(9);
select t.as_user(9);
select t.throws('max wait > 336 rejected', $$select public.admin_set_soft_pref_max_wait(400)$$, '%between 0 and 336%');
select public.admin_set_soft_pref_max_wait(0);
select t.as_super();
select t.eq('max wait persisted', (select soft_pref_max_wait_hours from public.matching_settings where id), 0);
select t.ok('change audited', (select count(*) = 1 from public.admin_actions where action = 'set_soft_pref_max_wait'));
select t.waiting(1, 2027, null, '3 hours', '{}');
select t.waiting(2, 2027, null, '2 hours', '{"interests":["music","books"]}');
select t.waiting(3, 2027, null, '1 minute', '{"interests":["music","books"]}');
select public.match_user(t.uid(3));
select t.eq('max wait 0 = soft prefs off (FIFO)', t.partner(3), t.uid(1));
select t.as_user(1);
select t.throws('non-admin cannot change max wait', $$select public.admin_set_soft_pref_max_wait(5)$$, '%admin%');
select t.as_super();
update public.matching_settings set soft_pref_max_wait_hours = 24;

-- hard filters still win over soft score
select t.reset();
select t.waiting(1, 2027, null, '3 hours', '{}');
select t.waiting(2, 2027, null, '2 hours', '{"interests":["music","books"]}');
select t.waiting(3, 2028, null, '1 hour', '{"interests":["music","books"]}');   -- other class year
select t.waiting(4, 2027, null, '1 minute', '{"interests":["music","books"]}');
insert into public.blocks(blocker_id, blocked_user_id) values (t.uid(4), t.uid(2));
select public.match_user(t.uid(4));
select t.eq('blocked user excluded even with a perfect score; other class year excluded', t.partner(4), t.uid(1));

-- waitlist: waitlisted candidate is first in line, ahead of soft score
select t.reset();
select t.waiting(9, 2031); select t.make_admin(9);
select t.waiting(1, 2027, null, '3 hours', '{}');
select t.as_user(1);
select t.lives('join waitlist', $$select public.join_rematch_waitlist()$$);
select t.ok('waitlisted flag visible to self', (public.get_my_match_soft_prefs()->>'waitlisted')::boolean);
select t.ok('wait info says waitlisted, median unknown with few samples',
  (public.get_my_wait_info()->>'waitlisted')::boolean and public.get_my_wait_info()->>'median_wait_hours' is null);
select t.ok('wait info reports hours waited', (public.get_my_wait_info()->>'hours_waiting')::int >= 2);
select t.as_super();
select t.waiting(2, 2027, null, '2 hours', '{"interests":["music","books"]}');
select t.waiting(3, 2027, null, '1 minute', '{"interests":["music","books"]}');
select public.match_user(t.uid(3));
select t.eq('waitlisted waiter is matched first', t.partner(3), t.uid(1));
select t.ok('waitlist flag cleared once matched', (select not (match_prefs ? 'waitlist_since') from public.users where id = t.uid(1)));
select t.as_user(1);
select t.throws('matched user cannot join the waitlist', $$select public.join_rematch_waitlist()$$, '%not_waiting%');
select t.as_user(2);
select t.lives('leave waitlist is harmless', $$select public.leave_rematch_waitlist()$$);
select t.as_user(9);
select t.ok('admin waitlist summary has counts, no ids', public.admin_get_waitlist_summary()::text not like '%' || t.uid(2)::text || '%');
select t.as_super();

-- anonymity: nothing returns the partner's preferences except chat style
select t.reset();
select t.waiting(1, 2027, null, '1 hour', '{"interests":["music"],"chronotype":"night","tz_offset_minutes":-300,"comm_style":"chatty"}');
select t.waiting(2, 2027, null, '1 minute', '{"interests":["books"],"comm_style":"steady"}');
select public.match_user(t.uid(2));
select t.as_user(2);
select t.eq('partner comm style is shared (opt-in)', public.get_partner_comm_style()->>'theirs', 'chatty');
select t.ok('...and nothing else about them', public.get_partner_comm_style()::text not like '%music%'
  and public.get_partner_comm_style()::text not like '%night%' and public.get_partner_comm_style()::text not like '%-300%');
select t.eq('client cannot read partner row in users', (select count(*)::int from public.users where id = t.uid(1)), 0);
select t.ok('own soft prefs never include partner data', public.get_my_match_soft_prefs()::text not like '%music%');
select t.as_super();

-- ═══════════════════════ 4. GRANTS / DELETION ═══════════════════════
select t.as_user(1);
select t.throws('client cannot call match_user', format($f$select public.match_user(%L)$f$, t.uid(1)), '%permission denied%');
select t.throws('client cannot call _is_paused', format($f$select public._is_paused(%L)$f$, t.uid(1)), '%permission denied%');
select t.throws('client cannot call send_push_to_user', format($f$select public.send_push_to_user(%L, 'x', 'x', false, 0)$f$, t.uid(2)), '%permission denied%');
select t.throws('client cannot call resume_expired_pauses', $$select public.resume_expired_pauses()$$, '%permission denied%');
select t.as_anon();
select t.throws('anon cannot pause', $$select public.pause_me(1)$$, '%permission denied%');
select t.throws('anon cannot read partner pause state', $$select public.get_partner_pause_state()$$, '%permission denied%');
select t.throws('anon cannot admin-list support', $$select public.admin_list_support_requests()$$, '%permission denied%');
select t.as_user(1);
select t.ok('pause_states unreadable directly', t.try('select count(*) from public.pause_states') in ('0') or t.try('select count(*) from public.pause_states') like 'ERR:%');
select t.ok('pause_states not writable directly', t.affected(format($f$insert into public.pause_states(user_id) values (%L)$f$, t.uid(1))) like 'ERR:%');
select t.as_super();

-- deleting a user removes their support requests, messages and pause state
select t.reset();
select t.pair(1, 2);
select t.as_user(1);
select public.submit_support_request('question', 'delete me later please');
select public.pause_me(1, false);
select t.as_super();
delete from public.users where id = t.uid(1);
select t.ok('support + pause rows cascade on account deletion',
  (select count(*) from public.support_requests) = 0 and (select count(*) from public.support_messages) = 0
  and (select count(*) from public.pause_states) = 0);
select t.reset();
