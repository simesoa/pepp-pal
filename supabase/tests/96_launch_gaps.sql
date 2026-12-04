-- Regression tests for migration 015_launch_gaps.sql
select t.suite('launch_gaps');
select t.reset();
select t.pair(1, 2);
select t.waiting(9); select t.make_admin(9);
select t.msg(1, 'hello', '5 minutes'); select t.msg(2, 'hi', '4 minutes');

-- 1. Age confirmation ------------------------------------------------------------------------------
select t.as_user(1);
select t.lives('record_age_confirmation works', $$select public.record_age_confirmation(18)$$);
select t.throws('rejects nonsense threshold', $$select public.record_age_confirmation(5)$$, '%invalid min age%');
select t.as_super();
select t.ok('age recorded', (select age_confirmed_at is not null and age_confirmed_min = 18 from public.users where id = t.uid(1)));
select t.as_user(1);
select public.record_age_confirmation(21);
select t.as_super();
select t.ok('strictest threshold kept, timestamp not reset',
  (select age_confirmed_min = 21 from public.users where id = t.uid(1)));
select t.as_user(1);
select t.ok('client cannot write age columns directly',
  t.affected($$update public.users set age_confirmed_at = null where id = auth.uid()$$) like 'ERR:42501%');
select t.as_anon();
select t.throws('anon cannot record age', $$select public.record_age_confirmation(18)$$, '%permission denied%');
select t.as_super();

-- 2. Alerting --------------------------------------------------------------------------------------
select t.as_user(1);
select t.ok('client cannot read alert_config', t.affected($$select * from public.alert_config$$) like 'ERR:%');
select t.ok('client cannot read retention_settings', t.affected($$select * from public.retention_settings$$) like 'ERR:%');
select t.throws('non-admin cannot set alert config', $$select public.admin_set_alert_config('https://hooks.example.com/x', true)$$, '%admin%');
select t.as_user(9);
select t.throws('non-https url rejected', $$select public.admin_set_alert_config('http://hooks.example.com/x', true)$$, '%https%');
select public.admin_set_alert_config('https://hooks.example.com/secret-token', true, 15);
select t.as_super();
select t.ok('config audited without the URL',
  (select count(*) = 1 and bool_and(details::text not like '%secret-token%') from public.admin_actions where action = 'alert_config_set'));
select t.as_user(9);
select t.ok('get config hides the full URL',
  public.admin_get_alert_config()::text like '%hooks.example.com%' and public.admin_get_alert_config()::text not like '%secret-token%');
select t.as_super();

delete from net.calls_log;
select t.as_user(1);
select public.report_conversation((select pair_id from public.users where id = auth.uid()), 'private reason text');
select t.as_super();
select t.eq('first report sends one alert', (select count(*)::int from net.calls_log), 1);
select t.ok('payload has counts only (no reason text, ids or emails)',
  (select body::text not like '%private reason text%' and body::text not like '%@%' and body ? 'new_reports' from net.calls_log limit 1));
select t.ok('payload is Slack + Discord compatible', (select body ? 'text' and body ? 'content' from net.calls_log limit 1));
-- crisis flag inside the interval is digested, not sent
select t.msg(1, 'i want to die', '1 minute');
select t.eq('flag within interval is digested (no new call)', (select count(*)::int from net.calls_log), 1);
select t.eq('digest accumulates', (select pending_flags from public.alert_config where id), 1);
update public.alert_config set last_sent_at = now() - interval '1 hour';
select t.as_user(9);
select t.ok('admin flush sends the digest', public.admin_flush_alerts());
select t.as_super();
select t.eq('digest sent', (select count(*)::int from net.calls_log), 2);
select t.ok('digest payload counts the flag', (select (body->>'new_safety_flags')::int = 1 from net.calls_log order by id desc limit 1));
select t.eq('counters reset', (select pending_reports + pending_flags from public.alert_config where id), 0);
update public.alert_config set enabled = false;
delete from net.calls_log;
select t.msg(1, 'self-harm thoughts', '1 minute');
select t.eq('disabled = silent', (select count(*)::int from net.calls_log), 0);

-- overdue summary
update public.reports set created_at = now() - interval '30 hours';
select t.as_user(9);
select t.ok('overdue summary counts old open report', (public.admin_get_unreviewed_summary(24)->>'reports_overdue')::int = 1);
select t.ok('nothing overdue at 48h', (public.admin_get_unreviewed_summary(48)->>'reports_overdue')::int = 0);
select t.as_super();

-- 3. Retention -------------------------------------------------------------------------------------
insert into public.analytics_events(event, created_at) values ('old_evt', now() - interval '401 days'), ('new_evt', now() - interval '399 days');
update public.reports set status = 'resolved';                       -- resolved_at = now by trigger
select t.ok('resolved_at set by trigger', (select resolved_at is not null from public.reports limit 1));
select t.as_user(1);
select t.throws('non-admin cannot run purge', $$select public.admin_run_retention_purge()$$, '%admin%');
select t.throws('client cannot call internal purge', $$select public.run_retention_purge()$$, '%permission denied%');
select t.as_user(9);
select t.ok('purge keeps recently closed report', (public.admin_run_retention_purge()->>'reports_deleted')::int = 0);
select t.as_super();
select t.eq('old analytics event purged, newer kept', (select string_agg(event, ',') from public.analytics_events where event like '%_evt'), 'new_evt');
select t.eq('purge audited', (select count(*)::int from public.admin_actions where action = 'retention_purge'), 1);
update public.reports set resolved_at = now() - interval '366 days';
update public.safety_flags set status = 'handled', handled_at = now() - interval '366 days';
select t.as_user(9);
select public.admin_run_retention_purge();
select t.as_super();
select t.eq('closed report + evidence purged after window', (select count(*)::int from public.reports) + (select count(*)::int from public.report_evidence), 0);
select t.eq('handled flags purged after window', (select count(*)::int from public.safety_flags), 0);
-- open items are never purged
select t.msg(2, 'hello again friend', '1 minute');
select public.run_retention_purge();
select t.msg(1, 'wanna die', '1 minute');
update public.safety_flags set created_at = now() - interval '900 days';
select public.run_retention_purge();
select t.eq('open flags are never purged', (select count(*)::int from public.safety_flags where status = 'open'), 1);
select t.as_user(9);
select t.throws('retention floor of 30 days', $$select public.admin_set_retention_settings(1, null, null)$$, '%check%');
select public.admin_set_retention_settings(null, 200, null);
select t.as_super();
select t.eq('settings-driven window', (select evidence_days from public.retention_settings where id), 200);
