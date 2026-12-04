select t.suite('messages_moderation');
select t.reset();
select t.pair(1, 2);
select t.pair(3, 4);
select t.waiting(5);  -- unmatched
select t.make_admin(9);   -- admin (waiting, unmatched)
select t.waiting(9);

-- RLS on insert ----------------------------------------------------------------
select t.as_user(1);
select t.lives('member can insert own message',
  format($f$insert into public.messages(pair_id, sender_id, content) values (%L, %L, 'hello there')$f$,
         (select pair_id from public.users where id = t.uid(1)), t.uid(1)));
select t.throws('cannot insert as partner (sender spoof)',
  format($f$insert into public.messages(pair_id, sender_id, content) values (%L, %L, 'spoof')$f$,
         (select pair_id from public.users where id = t.uid(1)), t.uid(2)), '%row-level security%');
select t.throws('cannot insert into a foreign pair',
  format($f$insert into public.messages(pair_id, sender_id, content) values (%L, %L, 'intrude')$f$,
         (select pair_id from public.users where id = t.uid(3)), t.uid(1)), '%row-level security%');
select t.eq('user cannot read foreign pair messages', (select count(*)::int from public.messages where sender_id = t.uid(3)), 0);
select t.eq('user reads own pair messages', (select count(*)::int from public.messages), 1);
select t.ok('direct UPDATE of messages affects 0 rows (no policy)',
  t.affected($$update public.messages set content = 'tampered'$$) in ('0') or t.affected($$update public.messages set content = 'tampered'$$) like 'ERR:42501%');
select t.ok('direct DELETE of messages affects 0 rows (no policy)',
  t.affected($$delete from public.messages$$) in ('0') or t.affected($$delete from public.messages$$) like 'ERR:42501%');

-- Trigger hygiene: client cannot pre-set edited_at/deleted_at; client_id length ----------
select t.as_user(1);
select t.lives('insert with forged deleted_at/edited_at succeeds',
  format($f$insert into public.messages(pair_id, sender_id, content, deleted_at, edited_at) values (%L, %L, 'forged', now(), now())$f$,
         (select pair_id from public.users where id = t.uid(1)), t.uid(1)));
select t.as_super();
select t.eq('forged deleted_at was reset by trigger (migration 009 intent)',
  (select deleted_at is null and edited_at is null from public.messages where content = 'forged'), true);
select t.as_user(1);
select t.throws('client_id > 64 chars rejected (migration 009 intent)',
  format($f$insert into public.messages(pair_id, sender_id, content, client_id) values (%L, %L, 'x', repeat('a', 65))$f$,
         (select pair_id from public.users where id = t.uid(1)), t.uid(1)), '%client_id too long%');
select t.as_super();

-- Rate limits: 20 / minute -------------------------------------------------------------
select t.reset();
select t.pair(1, 2);
select t.as_user(1);
do $$
declare i int := 0; v_pair uuid := (select pair_id from public.users where id = t.uid(1));
begin
  loop
    begin
      insert into public.messages(pair_id, sender_id, content) values (v_pair, t.uid(1), 'm' || i);
      i := i + 1;
      exit when i > 60;
    exception when others then
      perform t.record('rate limit error text', sqlerrm like 'rate_limited:message:%', sqlerrm);
      perform t.record('rate limit sqlstate PP429', sqlstate = 'PP429', sqlstate);
      exit;
    end;
  end loop;
  perform t.record('exactly 20 messages allowed per minute (got ' || i || ')', i = 20, 'allowed=' || i);
end $$;
select t.as_super();
select t.eq('rate_limit_events rows == messages inserted (no double counting)',
  (select count(*)::int from public.rate_limit_events where user_id = t.uid(1) and action = 'message'),
  (select count(*)::int from public.messages where sender_id = t.uid(1)));
select t.as_user(2);
select t.lives('rate limit is per-user (partner unaffected)',
  format($f$insert into public.messages(pair_id, sender_id, content) values (%L, %L, 'ok')$f$,
         (select pair_id from public.users where id = t.uid(2)), t.uid(2)));
select t.as_super();

-- Mute enforcement ----------------------------------------------------------------------
select t.reset();
select t.pair(1, 2);
select t.waiting(9); select t.make_admin(9);
select t.as_user(9);
select t.lives('admin can mute', format($f$select public.admin_mute_user(%L, 2)$f$, t.uid(1)));
select t.as_user(1);
select t.throws('muted user cannot send (PP403 muted_until)',
  format($f$insert into public.messages(pair_id, sender_id, content) values (%L, %L, 'hi')$f$,
         (select pair_id from public.users where id = t.uid(1)), t.uid(1)), '%muted_until:%');
select t.ok('get_my_mute_until returns future ts', (select public.get_my_mute_until() > now()));
select t.as_user(2);
select t.lives('partner of muted user can still send',
  format($f$insert into public.messages(pair_id, sender_id, content) values (%L, %L, 'hi')$f$,
         (select pair_id from public.users where id = t.uid(2)), t.uid(2)));
select t.as_user(1);
select t.as_user(1);
select t.ok('muted user cannot clear own mute via direct UPDATE (column escalation)',
  t.affected($$update public.users set muted_until = null where id = auth.uid()$$) like 'ERR:%');
select t.as_super();
select t.ok('mute still in force after self-clear attempt', (select muted_until > now() from public.users where id = t.uid(1)));
select t.as_user(9);
select t.throws('mute hours > 720 rejected', format($f$select public.admin_mute_user(%L, 721)$f$, t.uid(1)), '%between 0 and 720%');
select t.lives('admin can unmute', format($f$select public.admin_mute_user(%L, 0)$f$, t.uid(1)));
select t.as_user(1);
select t.lives('unmuted user can send again',
  format($f$insert into public.messages(pair_id, sender_id, content) values (%L, %L, 'back')$f$,
         (select pair_id from public.users where id = t.uid(1)), t.uid(1)));
select t.as_super();
select t.eq('mute/unmute audit entries recorded', (select count(*)::int from public.admin_actions where action in ('mute','unmute')), 2);

-- Banned user cannot send (policy from 001) -------------------------------------------------
select t.as_user(9);
select t.lives('admin bans user 1', format($f$select public.admin_set_ban(%L, true)$f$, t.uid(1)));
select t.as_super();
select t.eq('partner returned to waiting on ban', (select status::text from public.users where id = t.uid(2)), 'waiting');
select t.eq('banned user has no pair', (select pair_id is null from public.users where id = t.uid(1)), true);

-- Crisis flagging -----------------------------------------------------------------------------
select t.reset();
select t.pair(1, 2);
select t.waiting(9); select t.make_admin(9);
select t.as_user(1);
select t.lives('crisis message is still delivered',
  format($f$insert into public.messages(pair_id, sender_id, content) values (%L, %L, 'I want to die, honestly')$f$,
         (select pair_id from public.users where id = t.uid(1)), t.uid(1)));
select t.lives('benign message delivered',
  format($f$insert into public.messages(pair_id, sender_id, content) values (%L, %L, 'my exam killed me lol, I love this class')$f$,
         (select pair_id from public.users where id = t.uid(1)), t.uid(1)));
select t.eq('non-admin sees ZERO safety_flags rows', (select count(*)::int from public.safety_flags), 0);
select t.throws('non-admin admin_get_safety_flags forbidden', $$select * from public.admin_get_safety_flags('open')$$, '%Forbidden%');
select t.throws('non-admin cannot insert safety_flags', $$insert into public.safety_flags(excerpt) values ('x')$$);
select t.as_user(2);
select t.eq('partner sees ZERO safety_flags rows', (select count(*)::int from public.safety_flags), 0);
select t.as_anon();
select t.eq('anon cannot read safety_flags', t.try('select count(*) from public.safety_flags') in ('0') or t.try('select count(*) from public.safety_flags') like 'ERR:42501%', true);
select t.as_super();
select t.eq('exactly one flag created (crisis only)', (select count(*)::int from public.safety_flags), 1);
select t.eq('flag has sender + excerpt', (select sender_id = t.uid(1) and excerpt like 'I want to die%' from public.safety_flags), true);
select set_config('t.flag', (select id::text from public.safety_flags), false), set_config('t.flagmsg', (select message_id::text from public.safety_flags), false);
select t.as_user(9);
select t.eq('admin sees the flag', (select count(*)::int from public.admin_get_safety_flags('open')), 1);
select t.lives('admin can handle flag', format($f$select public.admin_update_safety_flag(%L, 'handled')$f$, current_setting('t.flag')));
select t.eq('flag status handled', (select count(*)::int from public.admin_get_safety_flags('handled')), 1);
select t.throws('invalid flag status rejected', format($f$select public.admin_update_safety_flag(%L, 'bogus')$f$, current_setting('t.flag')), '%Invalid status%');
select t.as_super();
-- detect_crisis_text unit checks
select t.eq('detect: "kill myself"', public.detect_crisis_text('i might kill myself'), true);
select t.eq('detect: curly apostrophe "don’t want to live anymore"', public.detect_crisis_text('I don’t want to live anymore'), true);
select t.eq('detect: self-harm', public.detect_crisis_text('thinking about self-harm'), true);
select t.eq('detect: not triggered by "this killed me"', public.detect_crisis_text('this exam killed me'), false);
select t.eq('detect: bare word "suicide" no longer flags (016: first-person context required)', public.detect_crisis_text('watching suicide squad'), false);
select t.eq('detect: NULL safe', public.detect_crisis_text(null), false);
-- Identity filter unit checks (server copy)
select t.eq('identity filter: phone', public.identity_filter_blocked('call 215-555-1234 now'), true);
select t.eq('identity filter: email', public.identity_filter_blocked('me at bob@gmail.com'), true);
select t.eq('identity filter: instagram', public.identity_filter_blocked('add my insta'), true);
select t.eq('identity filter: plain text passes', public.identity_filter_blocked('how was your midterm?'), false);

-- Flag survives deletion of the message; rate limit does not block flagging
select t.as_user(1);
select t.lives('sender deletes crisis message', format($f$select public.delete_message(%L)$f$, current_setting('t.flagmsg')));
select t.as_super();
select t.eq('flag retained after message deleted', (select count(*)::int from public.safety_flags), 1);
select t.reset();
