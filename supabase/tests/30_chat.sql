select t.suite('chat_edit_read');
select t.reset();
select t.pair(1, 2);
select t.pair(3, 4);

-- Edit / delete windows and permissions -------------------------------------------
select set_config('t.m1', t.msg(1, 'first message')::text, false);
select set_config('t.m2', t.msg(2, 'partner message')::text, false);
select set_config('t.old', t.msg(1, 'old message', '6 minutes')::text, false);
select set_config('t.edge', t.msg(1, 'almost expired', '4 minutes 50 seconds')::text, false);

select t.as_user(1);
select t.lives('author edits own message within window', format($f$select public.edit_message(%L, 'edited text')$f$, current_setting('t.m1')));
select t.eq('edit persisted + edited_at set', (select content || '|' || (edited_at is not null)::text from public.messages where id = current_setting('t.m1')::uuid), 'edited text|true');
select t.lives('edit at 4m50s still allowed', format($f$select public.edit_message(%L, 'late but ok')$f$, current_setting('t.edge')));
select t.throws('edit after 5 minutes rejected', format($f$select public.edit_message(%L, 'too late')$f$, current_setting('t.old')), '%edit window expired%');
select t.throws('cannot edit PARTNER message', format($f$select public.edit_message(%L, 'hijack')$f$, current_setting('t.m2')), '%message not found%');
select t.throws('edit with identity info blocked', format($f$select public.edit_message(%L, 'text me 215-555-1234')$f$, current_setting('t.m1')), '%identity_filter%');
select t.throws('edit with empty content rejected', format($f$select public.edit_message(%L, '   ')$f$, current_setting('t.m1')), '%invalid content%');
select t.throws('edit nonexistent message', $$select public.edit_message(gen_random_uuid(), 'x')$$, '%message not found%');
select t.throws('cannot DELETE partner message', format($f$select public.delete_message(%L)$f$, current_setting('t.m2')), '%message not found%');
select t.lives('author deletes own message', format($f$select public.delete_message(%L)$f$, current_setting('t.m1')));
select t.eq('delete is a tombstone', (select content || '|' || (deleted_at is not null)::text from public.messages where id = current_setting('t.m1')::uuid), 'Message deleted|true');
select t.lives('delete is idempotent', format($f$select public.delete_message(%L)$f$, current_setting('t.m1')));
select t.throws('cannot edit a deleted message', format($f$select public.edit_message(%L, 'zombie')$f$, current_setting('t.m1')), '%message deleted%');
select t.as_user(3);
select t.throws('non-member cannot edit', format($f$select public.edit_message(%L, 'x')$f$, current_setting('t.m2')), '%message not found%');
select t.throws('non-member cannot delete', format($f$select public.delete_message(%L)$f$, current_setting('t.m2')), '%message not found%');
select t.as_anon();
select t.throws('anon cannot edit', format($f$select public.edit_message(%L, 'x')$f$, current_setting('t.m2')));
select t.throws('anon cannot delete', format($f$select public.delete_message(%L)$f$, current_setting('t.m2')));
select t.as_super();
-- inactive pair
select set_config('t.m4', t.msg(4, 'in pair 2')::text, false);
update public.pairs set active = false where id = (select pair_id from public.users where id = t.uid(4));
select t.as_user(4);
select t.throws('cannot edit in inactive conversation', format($f$select public.edit_message(%L, 'x')$f$, current_setting('t.m4')), '%not active%');
select t.as_super();

-- mark_read / unread --------------------------------------------------------------
select t.reset();
select t.pair(1, 2);
select t.pair(3, 4);
select t.msg(2, 'p1', '3 minutes'); select t.msg(2, 'p2', '2 minutes'); select t.msg(2, 'p3', '1 minute');
select t.msg(1, 'mine', '90 seconds');
select set_config('t.pair1', (select pair_id::text from public.users where id = t.uid(1)), false),
       set_config('t.pair2', (select pair_id::text from public.users where id = t.uid(3)), false);
select t.as_user(1);
select t.eq('unread = partner messages only', public.get_unread_count(current_setting('t.pair1')::uuid), 3);
select t.eq('unread default arg uses my pair', public.get_unread_count(), 3);
select t.lives('mark_read', format($f$select public.mark_read(%L)$f$, current_setting('t.pair1')));
select t.eq('unread after mark_read = 0', public.get_unread_count(current_setting('t.pair1')::uuid), 0);
select t.as_super();
select t.msg(2, 'p4 future', '-1 minute'); select t.msg(2, 'p5 future', '-2 minutes');
select set_config('t.p6', t.msg(2, 'p6 future', '-3 minutes')::text, false);
select t.as_user(1);
select t.eq('new messages after mark_read counted', public.get_unread_count(current_setting('t.pair1')::uuid), 3);
select t.as_user(2);
select t.eq('partner own messages do not count as unread for sender', public.get_unread_count(), 1);
select t.as_user(2);
select t.lives('partner deletes a message', format($f$select public.delete_message(%L)$f$, current_setting('t.p6')));
select t.as_user(1);
select t.eq('deleted messages not counted unread', public.get_unread_count(current_setting('t.pair1')::uuid), 2);
select t.throws('mark_read non-member rejected', format($f$select public.mark_read(%L)$f$, current_setting('t.pair2')), '%not a member%');
select t.as_user(3);
select t.eq('unread of someone else''s pair is 0 (no info leak)', public.get_unread_count(current_setting('t.pair1')::uuid), 0);
select t.as_super();
select t.eq('mark_read never moves backwards', (select count(*)::int from public.pair_reads where user_id = t.uid(1) and last_read_at > '2000-01-01'), 1);
select t.as_user(1);
select t.eq('pair_reads: user sees only own row', (select count(*)::int from public.pair_reads), 1);
select t.ok('pair_reads: direct INSERT denied', t.affected(format($f$insert into public.pair_reads(pair_id,user_id) values (%L, %L)$f$, current_setting('t.pair1'), t.uid(2))) like 'ERR:%');
select t.as_user(2);
select t.lives('partner mark_read', format($f$select public.mark_read(%L)$f$, current_setting('t.pair1')));
select t.as_user(1);
select t.eq('pair_reads still hides partner row', (select count(*)::int from public.pair_reads where user_id = t.uid(2)), 0);

-- Read receipts opt-in semantics ---------------------------------------------------------
select t.as_user(1);
select t.eq('default: receipts off', (select enabled from public.get_read_state(current_setting('t.pair1')::uuid)), false);
select t.eq('default: partner read time hidden', (select partner_last_read_at is null from public.get_read_state(current_setting('t.pair1')::uuid)), true);
select t.lives('user1 enables receipts', $$select public.set_read_receipts(true)$$);
select t.eq('only I opted in: enabled shown, partner read hidden', (select partner_last_read_at is null from public.get_read_state(current_setting('t.pair1')::uuid)), true);
select t.as_user(2);
select t.eq('partner (not opted in): cannot see my read time', (select partner_last_read_at is null from public.get_read_state(current_setting('t.pair1')::uuid)), true);
select t.lives('user2 enables receipts', $$select public.set_read_receipts(true)$$);
select t.eq('both opted in: user2 sees user1 read time', (select partner_last_read_at is not null from public.get_read_state(current_setting('t.pair1')::uuid)), true);
select t.as_user(1);
select t.eq('both opted in: user1 sees user2 read time', (select partner_last_read_at is not null from public.get_read_state(current_setting('t.pair1')::uuid)), true);
select t.lives('user1 opts out again', $$select public.set_read_receipts(false)$$);
select t.eq('opt-out hides partner read time again', (select partner_last_read_at is null from public.get_read_state(current_setting('t.pair1')::uuid)), true);
select t.as_user(2);
select t.eq('opt-out is symmetric (partner also loses visibility)', (select partner_last_read_at is null from public.get_read_state(current_setting('t.pair1')::uuid)), true);
select t.as_user(3);
select t.throws('non-member get_read_state rejected', format($f$select * from public.get_read_state(%L)$f$, current_setting('t.pair1')), '%not a member%');
select t.as_anon();
select t.throws('anon set_read_receipts rejected', $$select public.set_read_receipts(true)$$);
select t.as_super();
select t.reset();
