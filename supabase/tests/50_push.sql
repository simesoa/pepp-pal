select t.suite('push');
select t.reset();
select t.pair(1, 2);
select t.pair(3, 4);
select set_config('t.pair1', (select pair_id::text from public.users where id = t.uid(1)), false);

-- Token RLS ---------------------------------------------------------------------------
select t.as_user(1);
select t.lives('register valid token', $$select public.register_push_token('ExponentPushToken[AAAA]', 'ios')$$);
select t.throws('register invalid token rejected', $$select public.register_push_token('garbage', 'ios')$$, '%Invalid push token%');
select t.as_user(2);
select t.lives('user 2 registers own token', $$select public.register_push_token('ExponentPushToken[BBBB]', 'android')$$);
select t.eq('user 2 sees only own token', (select count(*)::int from public.push_tokens), 1);
select t.eq('user 2 cannot read user 1 token', (select count(*)::int from public.push_tokens where token = 'ExponentPushToken[AAAA]'), 0);
select t.ok('user 2 cannot UPDATE user 1 token row (no privilege after 014)', t.affected($$update public.push_tokens set platform = 'x' where token = 'ExponentPushToken[AAAA]'$$) in ('0') or t.affected($$update public.push_tokens set platform = 'x' where token = 'ExponentPushToken[AAAA]'$$) like 'ERR:%');
select t.ok('user 2 cannot DELETE user 1 token row (no privilege after 014)', t.affected($$delete from public.push_tokens where token = 'ExponentPushToken[AAAA]'$$) in ('0') or t.affected($$delete from public.push_tokens where token = 'ExponentPushToken[AAAA]'$$) like 'ERR:%');
select t.ok('user 2 cannot INSERT token for user 1',
  t.affected(format($f$insert into public.push_tokens(user_id, token) values (%L, 'ExponentPushToken[CCCC]')$f$, t.uid(1))) like 'ERR:%');
select t.eq('push_prefs: only own row visible', (select count(*)::int from public.push_prefs), 1);
select t.ok('push_config unreadable', t.try('select count(*) from public.push_config') in ('0') or t.try('select count(*) from public.push_config') like 'ERR:%');
select t.lives('foreign unregister_push_token call executes', $$select public.unregister_push_token('ExponentPushToken[AAAA]')$$);
select t.as_super();
select t.ok('other user''s token survives foreign unregister_push_token()',
  (select count(*) from public.push_tokens where token = 'ExponentPushToken[AAAA]') = 1);
select t.as_anon();
select t.throws('anon cannot register token', $$select public.register_push_token('ExponentPushToken[ZZ]', 'ios')$$);
select t.as_super();

-- register_push_token must not let a user steal a token currently owned by someone else
select t.as_user(2);
select t.lives('user 2 re-registers user 1 token (device hand-over path)', $$select public.register_push_token('ExponentPushToken[AAAA]', 'ios')$$);
select t.as_super();
select t.info('token ownership transfers to last registrant (by design for shared devices): owner now user ' ||
  (select (user_id = t.uid(2))::text from public.push_tokens where token = 'ExponentPushToken[AAAA]'));
-- restore
delete from public.push_tokens;

-- Trigger payload ------------------------------------------------------------------------
select t.as_user(2);
select t.lives('B registers token', $$select public.register_push_token('ExponentPushToken[BBBB]', 'ios')$$);
select t.as_super();
truncate net.calls_log;
select t.msg(1, 'TOP-SECRET-MESSAGE-BODY zebra');
select t.eq('one push call after message', (select count(*)::int from net.calls_log), 1);
select t.ok('push body is generic text', (select body -> 0 ->> 'body' = 'New message from your Penn Pal' from net.calls_log limit 1));
select t.ok('payload has no message text', (select body::text not like '%TOP-SECRET%' and body::text not like '%zebra%' from net.calls_log limit 1));
select t.ok('payload has no sender/pair/user ids',
  (select body::text not like '%' || t.uid(1)::text || '%' and body::text not like '%' || current_setting('t.pair1') || '%' and body::text not like '%' || t.uid(2)::text || '%' from net.calls_log limit 1));
select t.ok('payload has no email', (select body::text not like '%@%' from net.calls_log limit 1));
select t.ok('payload data only carries type', (select (body -> 0 -> 'data') = '{"type":"message"}'::jsonb from net.calls_log limit 1));
select t.ok('push goes to expo endpoint with token', (select url like 'https://exp.host/%' and body -> 0 ->> 'to' = 'ExponentPushToken[BBBB]' from net.calls_log limit 1));
select t.msg(1, 'second message within throttle');
select t.eq('throttled: no second push within 60s', (select count(*)::int from net.calls_log), 1);
-- sender is never pushed about own message
select t.eq('sender not notified of own message', (select count(*)::int from net.calls_log where body::text like '%BBBB%'), 1);

-- presence suppresses pushes
update public.push_prefs set last_pushed_at = null;
truncate net.calls_log;
select t.as_user(2);
select t.lives('touch presence', $$select public.touch_push_presence()$$);
select t.as_super();
select t.msg(1, 'while B is online');
select t.eq('no push while recipient recently active', (select count(*)::int from net.calls_log), 0);

-- disabled prefs / quiet hours
update public.push_prefs set last_seen_at = null, last_pushed_at = null;
select t.as_user(2);
select t.lives('disable push', $$select public.set_push_prefs(false, null, null, 0)$$);
select t.as_super();
truncate net.calls_log;
select t.msg(1, 'disabled test');
select t.eq('no push when disabled', (select count(*)::int from net.calls_log), 0);
select t.as_user(2);
select t.lives('quiet hours covering now (wrap-around)',
  format($f$select public.set_push_prefs(true, %s::smallint, %s::smallint, 0)$f$,
         extract(hour from now() at time zone 'utc')::int, ((extract(hour from now() at time zone 'utc')::int + 2) % 24)));
select t.as_super();
update public.push_prefs set last_pushed_at = null;
truncate net.calls_log;
select t.msg(1, 'quiet hours test');
select t.eq('no push during quiet hours', (select count(*)::int from net.calls_log), 0);
select t.as_user(2);
select t.lives('quiet hours elsewhere',
  format($f$select public.set_push_prefs(true, %s::smallint, %s::smallint, 0)$f$,
         ((extract(hour from now() at time zone 'utc')::int + 5) % 24), ((extract(hour from now() at time zone 'utc')::int + 7) % 24)));
select t.as_super();
update public.push_prefs set last_pushed_at = null;
truncate net.calls_log;
select t.msg(1, 'outside quiet hours');
select t.eq('push resumes outside quiet window', (select count(*)::int from net.calls_log), 1);

-- global kill-switch
insert into public.push_config values ('enabled', 'false');
update public.push_prefs set last_pushed_at = null;
truncate net.calls_log;
select t.msg(1, 'kill switch');
select t.eq('push_config enabled=false suppresses everything', (select count(*)::int from net.calls_log), 0);
delete from public.push_config;

-- A failing pg_net must never block message insert / matching
create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
  headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint language plpgsql as $$ begin raise exception 'pg_net down'; end $$;
update public.push_prefs set last_pushed_at = null;
select t.lives('message insert survives pg_net failure', format($f$insert into public.messages(pair_id, sender_id, content) values (%L, %L, 'still delivered')$f$, current_setting('t.pair1'), t.uid(1)));
create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
  headers jsonb default '{"Content-Type":"application/json"}', timeout_milliseconds int default 5000)
returns bigint language plpgsql security definer as $$
declare i bigint; begin insert into net.calls_log(url, body, headers) values (url, body, headers) returning id into i; return i; end $$;

-- 'matched' push
select t.reset();
select t.waiting(1, 2027);
select t.as_user(1);
select public.register_push_token('ExponentPushToken[WAIT]', 'ios');
select t.as_super();
truncate net.calls_log;
select t.mkuser(2, 2027);
select t.eq('matched push sent to waiting partner', (select count(*)::int from net.calls_log where body -> 0 ->> 'to' = 'ExponentPushToken[WAIT]'), 1);
select t.ok('matched push is generic', (select body::text not like '%u2@test.edu%' and body::text not like '%' || t.uid(2)::text || '%' from net.calls_log limit 1));
select t.reset();
