select t.suite('graduation');
select t.reset();
-- pair A/B: class of 2025 (reveal open), with a message history
select set_config('t.p', t.pair(1, 2, 2025)::text, false);
select set_config('t.future', t.pair(3, 4, 2040)::text, false);
select t.waiting(7, 2025);   -- outsider, no pair
update public.pairs set created_at = now() - interval '40 days' where id = current_setting('t.p')::uuid;

select t.msg(1, 'SECRET-one-a', '30 days');
select t.msg(2, 'SECRET-two-a', '29 days');
select t.msg(1, 'SECRET-one-b', '28 days');
select t.msg(2, 'SECRET-two-b', '10 days');   -- 18-day silence before this
select t.msg(1, 'SECRET-one-c', '10 days' - interval '1 hour');
select t.msg(1, 'SECRET-one-d', '9 days');
select t.msg(2, 'SECRET-two-c', '9 days' - interval '1 hour');
select t.msg(2, 'SECRET-two-d', '8 days');
select t.msg(1, 'SECRET-one-e', '8 days' - interval '1 hour');
select t.msg(1, 'SECRET-one-f', '7 days');
-- a deleted message must not be counted
select t.msg(1, 'SECRET-deleted', '6 days');
update public.messages set deleted_at = now() where content = 'SECRET-deleted';

-- u1 sent a,b,c,d,e,f = 6 ; u2 sent a,b,c,d = 4
select t.as_user(1);
select set_config('t.j1', public.get_journey_summary()::text, false);
select t.eq('sent counts (own, non-deleted)', (current_setting('t.j1')::jsonb ->> 'messages_sent')::int, 6);
select t.eq('received counts', (current_setting('t.j1')::jsonb ->> 'messages_received')::int, 4);
select t.eq('available', (current_setting('t.j1')::jsonb ->> 'available')::boolean, true);
select t.eq('days together >= 40', (current_setting('t.j1')::jsonb ->> 'days_together')::int >= 40, true);
select t.eq('first message date', current_setting('t.j1')::jsonb ->> 'first_message_on', (current_date - 30)::text);
select t.eq('reply streak = 3 days both-sides in a row', (current_setting('t.j1')::jsonb ->> 'longest_reply_streak_days')::int, 3);
select t.eq('one silence gap survived (>=7d)', (current_setting('t.j1')::jsonb ->> 'silence_gaps_survived')::int, 1);
select t.eq('longest silence 18 days', (current_setting('t.j1')::jsonb ->> 'longest_silence_days')::int, 18);
select t.ok('milestones include first_message and days_30', current_setting('t.j1')::jsonb -> 'milestones' @> '[{"key":"first_message"}]'::jsonb and current_setting('t.j1')::jsonb -> 'milestones' @> '[{"key":"days_30"}]'::jsonb);
select t.ok('no 100-message milestone yet', not (current_setting('t.j1')::jsonb -> 'milestones' @> '[{"key":"messages_100"}]'::jsonb));
select t.eq('no content leaked', current_setting('t.j1') like '%SECRET%', false);
select t.eq('no partner id/email leaked', current_setting('t.j1') like '%' || t.uid(2)::text || '%' or current_setting('t.j1') like '%u2@test.edu%' or current_setting('t.j1') like '%' || current_setting('t.p') || '%', false);
select t.eq('no earlier pairs', (current_setting('t.j1')::jsonb ->> 'earlier_pairs')::int, 0);

-- partner sees the mirror image, and only their own pair
select t.as_user(2);
select t.eq('partner: sent/received swapped', (public.get_journey_summary() ->> 'messages_sent')::int, 4);
select t.eq('partner: received', (public.get_journey_summary() ->> 'messages_received')::int, 6);
select t.eq('explicit pair id ok for member', (public.get_journey_summary(current_setting('t.p')::uuid) ->> 'available')::boolean, true);

-- membership / auth
select t.as_user(7);
select t.throws('non-member with pair id rejected', format($f$select public.get_journey_summary(%L)$f$, current_setting('t.p')), '%Not a member%');
select t.eq('pairless user: has_pair=false, nothing else', public.get_journey_summary()::text, '{"has_pair": false}');
select t.as_user(3);
select t.throws('user 3 cannot read other pair', format($f$select public.get_journey_summary(%L)$f$, current_setting('t.p')), '%Not a member%');
select t.as_anon();
select t.throws('anon rejected', $$select public.get_journey_summary()$$);
select t.ok('anon cannot read graduation_reminders', t.try('select count(*) from public.graduation_reminders') like 'ERR:42501%');
select t.as_user(1);
select t.ok('client cannot read graduation_reminders', t.try('select count(*) from public.graduation_reminders') like 'ERR:42501%');
select t.ok('client cannot run send_graduation_reminders', t.try('select public.send_graduation_reminders()') like 'ERR:42501%');
select t.ok('client cannot run admin_send_graduation_reminders', t.try('select public.admin_send_graduation_reminders()') like 'ERR:%');

-- date gating: class of 2040 gets only the countdown
select t.as_user(3);
select set_config('t.j3', public.get_journey_summary()::text, false);
select t.eq('2040 pair: available=false', (current_setting('t.j3')::jsonb ->> 'available')::boolean, false);
select t.eq('2040 pair: available_on', current_setting('t.j3')::jsonb ->> 'available_on', '2040-05-01');
select t.ok('2040 pair: days_until positive', (current_setting('t.j3')::jsonb ->> 'days_until')::int > 0);
select t.eq('2040 pair: no stats before the day', current_setting('t.j3')::jsonb ? 'messages_sent', false);

-- different grad years: the LATER one gates
select t.as_super();
select t.waiting(11, 2025); select t.waiting(12, 2040);
insert into public.pairs(user1_id, user2_id) values (t.uid(11), t.uid(12));
update public.users set status='matched', pair_id=(select id from public.pairs where user1_id=t.uid(11)) where id in (t.uid(11), t.uid(12));
select t.as_user(11);
select t.eq('mixed years: gated by later year', (public.get_journey_summary() ->> 'available')::boolean, false);
select t.eq('mixed years: available_on later year', public.get_journey_summary() ->> 'available_on', '2040-05-01');

-- rematch: earlier pairs are counts only; most recent ended pair still summarised when pairless
select t.as_super();
select t.waiting(8, 2025);
insert into public.pairs(id, user1_id, user2_id, active, created_at, last_message_at)
values ('10000000-0000-0000-0000-0000000000a1', t.uid(1), t.uid(8), false, now() - interval '100 days', now() - interval '90 days');
insert into public.messages(pair_id, sender_id, content, created_at) values
 ('10000000-0000-0000-0000-0000000000a1', t.uid(1), 'OLD-ONE', now() - interval '95 days'),
 ('10000000-0000-0000-0000-0000000000a1', t.uid(8), 'OLD-TWO', now() - interval '94 days'),
 ('10000000-0000-0000-0000-0000000000a1', t.uid(1), 'OLD-THREE', now() - interval '93 days');
select t.as_user(1);
select set_config('t.j1b', public.get_journey_summary()::text, false);
select t.eq('rematched: summary still the CURRENT pair', (current_setting('t.j1b')::jsonb ->> 'messages_sent')::int, 6);
select t.eq('rematched: earlier_pairs = 1', (current_setting('t.j1b')::jsonb ->> 'earlier_pairs')::int, 1);
select t.eq('rematched: earlier messages total only', (current_setting('t.j1b')::jsonb ->> 'earlier_pairs_messages')::int, 3);
select t.eq('rematched: no earlier content/identity', current_setting('t.j1b') like '%OLD-%' or current_setting('t.j1b') like '%' || t.uid(8)::text || '%', false);
select t.as_user(8);
select t.eq('pairless user sees their most recent (ended) pair', (public.get_journey_summary() ->> 'pair_active')::boolean, false);
select t.eq('ended pair counts', (public.get_journey_summary() ->> 'messages_sent')::int, 1);

-- reminders: once per user+pair, only in the 14 days after the reveal opens, generic payload
select t.as_super();
select t.pair(21, 22, 2027);
insert into public.push_tokens(user_id, token) values (t.uid(21), 'ExponentPushToken[GRAD]');
truncate net.calls_log;
select t.eq('before the day: nothing queued', public.send_graduation_reminders('2027-04-30'), 0);
select t.eq('long after the day: nothing queued', public.send_graduation_reminders('2027-06-01'), 0);
select t.eq('on the day: both members queued', public.send_graduation_reminders('2027-05-01'), 2);
select t.eq('re-run is a no-op (sent once)', public.send_graduation_reminders('2027-05-02'), 0);
select t.eq('one push call recorded (only user 21 has a token)', (select count(*)::int from net.calls_log), 1);
select t.ok('push payload is generic', (select body::text from net.calls_log limit 1) like '%graduation%' and (select body::text from net.calls_log limit 1) not like '%' || t.uid(22)::text || '%');
-- inactive pairs are skipped
select t.as_super();
select t.pair(23, 24, 2027);
update public.pairs set active = false where user1_id = t.uid(23);
select t.eq('inactive pair not reminded', public.send_graduation_reminders('2027-05-03'), 0);
-- admin entry point
select t.make_admin(7);
select t.as_user(7);
select t.lives('admin can queue reminders', $$select public.admin_send_graduation_reminders()$$);
select t.as_super();

-- alumni mode: the server-side identity filter is skipped for a revealed pair only
select t.ok('server filter blocks emails before reveal', public.identity_filter_blocked('mail me at alice@example.com'));
select t.eq('edit_message identity relaxation keys off 2 pair_reveals rows', (select count(*)::int from pg_proc where proname = 'edit_message' and prosrc like '%pair_reveals%'), 1);
