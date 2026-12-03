select t.suite('account_export_delete');
select t.reset();

-- Fully populated matched user A (1) with partner B (2); spare waiting C (3) ---------------
select set_config('t.pair', t.pair(1, 2, 2025)::text, false);
select t.waiting(3, 2025, null, '30 days');   -- will be re-matched to B on A's deletion
select t.waiting(9, 2025); select t.make_admin(9);
select t.msg(1, 'A says hello unique-A-text', '30 minutes');
select t.msg(2, 'B says hi unique-B-text', '20 minutes');
select set_config('t.bmsg', (select id::text from public.messages where content like '%unique-B-text%'), false);

select t.as_user(1);
select public.register_push_token('ExponentPushToken[A1]', 'ios');
select public.set_push_prefs(true, null, null, 0);
select public.touch_push_presence();
select public.mark_read(current_setting('t.pair')::uuid);
select public.set_read_receipts(true);
select public.complete_onboarding(true);
select public.log_event('opened_app', '{"k":"v"}');
select public.request_reveal(current_setting('t.pair')::uuid, 'Alice', '@alice');
select public.report_conversation(current_setting('t.pair')::uuid, 'B is rude', current_setting('t.bmsg')::uuid);
insert into public.blocks(blocker_id, blocked_user_id) values (t.uid(1), t.uid(2));
select t.as_user(2);
select public.report_conversation(current_setting('t.pair')::uuid, 'A is rude too');
select public.request_reveal(current_setting('t.pair')::uuid, 'Bob', '@bob');
select t.as_super();
-- crisis flag by A, a warning for A, admin actions targeting A
select t.msg(1, 'I want to end my life tonight');
select t.as_user(9);
select public.admin_warn_user(t.uid(1), 'Please be kind');
select public.admin_mute_user(t.uid(1), 1);
select t.as_super();
select t.eq('fixture: A has rows in every user-linked table',
  (select count(*) from (select 1 from public.push_tokens where user_id = t.uid(1)
    union all select 1 from public.push_prefs where user_id = t.uid(1)
    union all select 1 from public.pair_reads where user_id = t.uid(1)
    union all select 1 from public.pair_reveals where user_id = t.uid(1)
    union all select 1 from public.reports where reporter_id = t.uid(1)
    union all select 1 from public.blocks where blocker_id = t.uid(1)
    union all select 1 from public.analytics_events where user_id = t.uid(1)
    union all select 1 from public.safety_flags where sender_id = t.uid(1)
    union all select 1 from public.user_warnings where user_id = t.uid(1)
    union all select 1 from public.admin_actions where target_user_id = t.uid(1)
    union all select 1 from public.rate_limit_events where user_id = t.uid(1)) x)::int >= 11, true);

-- export_my_data: no partner identifiers -------------------------------------------------------
select t.as_user(1);
select set_config('t.export', public.export_my_data()::text, false);
select t.as_super();
select t.ok('export: contains own email', current_setting('t.export') like '%u1@test.edu%');
select t.ok('export: contains own message', current_setting('t.export') like '%unique-A-text%');
select t.ok('export: NO partner email', current_setting('t.export') not like '%u2@test.edu%');
select t.ok('export: NO partner uuid', current_setting('t.export') not like '%' || t.uid(2)::text || '%');
select t.ok('export: NO partner message text', current_setting('t.export') not like '%unique-B-text%');
select t.ok('export: NO pair id', current_setting('t.export') not like '%' || current_setting('t.pair') || '%');
select t.ok('export: NO reveal data from partner', current_setting('t.export') not like '%Bob%' and current_setting('t.export') not like '%@bob%');
select t.ok('export: NO own uuid needed / no other user ids',
  current_setting('t.export') not like '%' || t.uid(3)::text || '%' and current_setting('t.export') not like '%' || t.uid(9)::text || '%');
select t.ok('export: NO admin warnings/mute/safety flags leaked', current_setting('t.export') not like '%Please be kind%');
select t.as_user(2);
select set_config('t.export_b', public.export_my_data()::text, false);
select t.as_super();
select t.ok('export (B): no A identifiers', current_setting('t.export_b') not like '%u1@test.edu%' and current_setting('t.export_b') not like '%unique-A-text%' and current_setting('t.export_b') not like '%' || t.uid(1)::text || '%');
select t.as_anon();
select t.throws('anon export rejected', $$select public.export_my_data()$$);
select t.as_user(1);
select t.eq('complete_onboarding persisted', (select onboarding_completed from public.users where id = auth.uid()), true);
select t.as_super();

-- delete_my_account_full for matched A ----------------------------------------------------------
select set_config('t.report_a', (select id::text from public.reports where reporter_id = t.uid(1)), false);
select set_config('t.report_b', (select id::text from public.reports where reporter_id = t.uid(2)), false);
select t.as_user(1);
select t.lives('delete_my_account_full (matched, all tables populated) raises no FK error', $$select public.delete_my_account_full()$$);
select t.as_super();
select t.eq('A removed from auth.users', (select count(*)::int from auth.users where id = t.uid(1)), 0);
select t.eq('A removed from public.users', (select count(*)::int from public.users where id = t.uid(1)), 0);
select t.eq('no leftover rows for A in user-linked tables',
  (select count(*) from (select 1 from public.push_tokens where user_id = t.uid(1)
    union all select 1 from public.push_prefs where user_id = t.uid(1)
    union all select 1 from public.pair_reads where user_id = t.uid(1)
    union all select 1 from public.pair_reveals where user_id = t.uid(1)
    union all select 1 from public.blocks where blocker_id = t.uid(1)
    union all select 1 from public.user_warnings where user_id = t.uid(1)
    union all select 1 from public.rate_limit_events where user_id = t.uid(1)
    union all select 1 from public.analytics_events where user_id = t.uid(1)
    union all select 1 from public.messages where sender_id = t.uid(1)) x)::int, 0);
select t.eq('partner B no longer in dead pair', (select pair_id is distinct from current_setting('t.pair')::uuid from public.users where id = t.uid(2)), true);
select t.eq('partner B re-matched with waiting C (or waiting)',
  (select status::text from public.users where id = t.uid(2)) in ('matched','waiting'), true);
select t.eq('partner B matched to longest-waiting C', (select pair_id is not null and pair_id = (select pair_id from public.users where id = t.uid(3)) from public.users where id = t.uid(2)), true);
select t.eq('old pair is not active', (select count(*)::int from public.pairs where id = current_setting('t.pair')::uuid and active), 0);
select t.eq('B pair-reveal row for dead pair not exposing A', (select count(*)::int from public.pair_reveals where user_id = t.uid(1)), 0);
-- report evidence survives
select t.eq('A''s report row survived (reporter nulled)', (select count(*)::int from public.reports where id = current_setting('t.report_a')::uuid and reporter_id is null), 1);
select t.eq('B''s report against A survived (reported_user nulled)', (select count(*)::int from public.reports where id = current_setting('t.report_b')::uuid and reported_user_id is null), 1);
select t.eq('report_evidence rows survive account deletion', (select count(*)::int from public.report_evidence where report_id in (current_setting('t.report_a')::uuid, current_setting('t.report_b')::uuid)), 2);
select t.ok('evidence snapshot still contains the reported message text',
  (select snapshot::text like '%unique-B-text%' and snapshot::text like '%unique-A-text%' from public.report_evidence where report_id = current_setting('t.report_a')::uuid));
select t.as_user(9);
select t.ok('admin_get_report_evidence returns snapshot after deletion',
  (select jsonb_array_length(snapshot) >= 2 from public.admin_get_report_evidence(current_setting('t.report_a')::uuid)));
select t.ok('admin_get_reports works with deleted reporter',
  (select count(*) from public.admin_get_reports(null)) = 2);
select t.ok('admin_get_reports shows placeholder email for deleted reporter',
  (select reporter_email from public.admin_get_reports(null) where id = current_setting('t.report_a')::uuid) = 'deleted-user@deleted.invalid');
select t.as_super();
select t.eq('crisis safety_flag retained (sender nulled)', (select count(*)::int from public.safety_flags where sender_id is null), 1);
select t.eq('admin audit rows retained (target nulled)', (select count(*)::int from public.admin_actions where target_user_id is null and action in ('warn','mute')), 2);

-- delete: waiting user with no pair; admin user with audit rows; banned user; unauthenticated
select t.reset();
select t.waiting(1); select t.waiting(2); select t.make_admin(2);
select t.as_user(1);
select t.lives('delete_my_account_full for waiting user', $$select public.delete_my_account_full()$$);
select t.as_user(2);
select public.admin_get_pilot_stats();
select public.admin_mute_user(t.uid(2), 1);
select t.lives('delete_my_account_full for admin with audit rows', $$select public.delete_my_account_full()$$);
select t.as_super();
select t.eq('admin audit row kept with admin_id null', (select count(*)::int from public.admin_actions where admin_id is null), 1);
select t.as_anon();
select t.throws('anon cannot delete account', $$select public.delete_my_account_full()$$);
select t.as_user(77);
select t.throws('delete_my_account() (service-only) not callable by authenticated', $$select public.delete_my_account()$$, '%permission denied%');
select t.as_super();

-- Deleting the REPORTED user, and deleting a user who has an unresolved report against partner
select t.reset();
select set_config('t.pair', t.pair(1, 2)::text, false);
select t.as_user(1);
select public.report_conversation(current_setting('t.pair')::uuid, 'bad');
select t.as_user(2);
select t.lives('reported user can delete their account', $$select public.delete_my_account_full()$$);
select t.as_super();
select t.eq('report survives deletion of reported user', (select count(*)::int from public.reports where reported_user_id is null and reporter_id = t.uid(1)), 1);
select t.eq('reporter returned to waiting', (select status::text from public.users where id = t.uid(1)), 'waiting');
select t.reset();
