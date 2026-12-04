select t.suite('admin_rpcs');
select t.reset();
select t.pair(1, 2);
select t.waiting(8);
select t.waiting(9); select t.make_admin(9);
select t.msg(1, 'hello', '5 minutes'); select t.msg(2, 'hi', '4 minutes');
select t.as_user(1);
select public.report_conversation((select pair_id from public.users where id = auth.uid()), 'spam');
select t.as_super();

-- Every admin_* function (any migration) must reject non-admins and anon -----------------------
do $$
declare r record; v_args text; v_sql text; v_n int := 0; v_err text;
begin
  for r in
    select p.oid, p.proname, pg_get_function_identity_arguments(p.oid) as args, p.prosrc
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and (p.proname like 'admin\_%' or p.proname = 'assert_admin')
     order by 2
  loop
    -- synthesise arguments from the signature
    select coalesce(string_agg(case
        when a ~ ' uuid$' then 'gen_random_uuid()'
        when a ~ ' (integer|int)$' then '1'
        when a ~ ' boolean$' then 'true'
        when a ~ ' text$' then '''open'''
        when a ~ ' date$' then 'current_date'
        else 'null' end, ', '), '')
      into v_args
      from unnest(string_to_array(nullif(r.args, ''), ', ')) a;
    v_sql := format('select * from public.%I(%s)', r.proname, v_args);
    if r.proname <> 'assert_admin' then
      perform t.record('admin fn calls assert_admin(): ' || r.proname, r.prosrc like '%assert_admin()%' or r.prosrc like '%assert_role(%', null);
    end if;
    v_n := v_n + 1;
    -- non-admin authenticated
    perform t.as_user(1);
    begin
      execute v_sql; perform t.record('non-admin rejected: ' || r.proname, false, 'call succeeded: ' || v_sql);
    exception when others then
      perform t.record('non-admin rejected: ' || r.proname, sqlerrm ilike '%Forbidden%' or (r.proname = 'assert_admin' and sqlstate = '42501'), sqlstate || ' ' || sqlerrm);
    end;
    -- anon
    perform t.as_anon();
    begin
      execute v_sql; perform t.record('anon rejected: ' || r.proname, false, 'call succeeded');
    exception when others then
      perform t.record('anon rejected: ' || r.proname, true, sqlstate || ' ' || sqlerrm);
    end;
    perform t.as_super();
  end loop;
  perform t.record('discovered >= 20 admin_* functions (found ' || v_n || ')', v_n >= 20);
end $$;

-- Admin functional paths ------------------------------------------------------------------------
select set_config('t.pair1', (select pair_id::text from public.users where id = t.uid(1)), false);
select t.as_user(9);
select t.eq('admin_get_reports lists the report', (select count(*)::int from public.admin_get_reports('open')), 1);
select set_config('t.rep', (select id::text from public.admin_get_reports('open') limit 1), false);
select t.eq('report carries reported user + snapshot evidence', (select jsonb_array_length(snapshot) from public.admin_get_report_evidence(current_setting('t.rep')::uuid)), 2);
select t.lives('admin_update_report_status', format($f$select public.admin_update_report_status(%L, 'resolved')$f$, current_setting('t.rep')));
select t.throws('invalid report status rejected', format($f$select public.admin_update_report_status(%L, 'nope')$f$, current_setting('t.rep')), '%Invalid status%');
select t.eq('admin_get_users returns all users', (select count(*)::int from public.admin_get_users(50, 0)), 4);
select t.lives('admin_get_report_messages', format($f$select * from public.admin_get_report_messages(%L, 50)$f$, (select pair_id from public.admin_get_reports(null) limit 1)));
select t.lives('admin_warn_user', format($f$select public.admin_warn_user(%L, 'be nice')$f$, t.uid(1)));
select t.throws('empty warning rejected', format($f$select public.admin_warn_user(%L, '  ')$f$, t.uid(1)), '%required%');
select t.lives('admin_set_domain_rule add', $$select public.admin_set_domain_rule('zz-new.edu', 'allow', false, 'test')$$);
select t.lives('admin_set_domain_rule block', $$select public.admin_set_domain_rule('zz-bad.edu', 'block', false, 'test')$$);
select t.lives('admin_set_matching_settings', $$select public.admin_set_matching_settings(false, false, 30)$$);
select t.ok('admin_get_matching_settings returns json', (select public.admin_get_matching_settings()::jsonb ? 'stale_days'));
select t.lives('admin_close_pair', format($f$select public.admin_close_pair(%L)$f$, current_setting('t.pair1')));
select t.as_super();
select t.eq('close_pair returns both users to waiting', (select count(*)::int from public.users where id in (t.uid(1), t.uid(2)) and status = 'waiting' and pair_id is null), 2);
select t.as_user(9);
select t.throws('admin_close_pair unknown pair', $$select public.admin_close_pair(gen_random_uuid())$$, '%Pair not found%');
select t.as_super();
select set_config('t.pp', t.pair(20, 21)::text, false);
select t.msg(20, 'to be deleted');
select t.as_user(9);
select t.lives('admin_delete_pair', format($f$select public.admin_delete_pair(%L)$f$, current_setting('t.pp')));
select t.as_super();
select t.eq('delete_pair removed messages (cascade)', (select count(*)::int from public.messages where content = 'to be deleted'), 0);
select t.as_user(9);
select t.ok('audit log has entries for the actions above', (select count(*) from public.admin_get_audit_log(100)) >= 4);
select t.ok('domain-rule / matching-setting changes are audited (011 mutations call log_admin_action)', (select count(*) from public.admin_get_audit_log(100) where action ilike '%domain%' or action ilike '%setting%') >= 1);
select t.as_super();
select t.ok('audit log rows attribute admin_id', (select bool_and(admin_id = t.uid(9)) from public.admin_actions));

-- Ban -> unban cycle ----------------------------------------------------------------------------------
select t.reset();
select t.pair(1, 2); select t.waiting(9); select t.make_admin(9);
select t.as_user(9);
select public.admin_set_ban(t.uid(1), true);
select t.as_user(1);
select t.ok('banned user cannot insert messages', t.affected(format($f$insert into public.messages(pair_id,sender_id,content) values ((select id from public.pairs limit 1), %L, 'x')$f$, t.uid(1))) like 'ERR:%');
select t.as_user(9);
select public.admin_set_ban(t.uid(1), false);
select t.as_super();
select t.eq('unban clears flag', (select is_banned from public.users where id = t.uid(1)), false);

-- Domain rules are not readable by users ------------------------------------------------------------------
select t.as_user(1);
select t.ok('blocklist/allowlist/matching_settings not readable by users',
  t.try('select count(*) from public.email_domain_blocklist') in ('0')
  and t.try('select count(*) from public.email_domain_allowlist') in ('0')
  and t.try('select count(*) from public.matching_settings') in ('0'));
select t.as_super();
-- Self-promotion / column escalation through the users_update_own policy -------------------------
select t.reset();
select t.pair(1, 2);
select t.as_user(1);
select t.ok('user cannot set own is_admin via UPDATE', t.affected($$update public.users set is_admin = true where id = auth.uid()$$) like 'ERR:%');
select t.ok('user cannot clear own is_banned via UPDATE', t.affected($$update public.users set is_banned = false where id = auth.uid()$$) like 'ERR:%');
select t.ok('user cannot set own status/pair via UPDATE', t.affected($$update public.users set status = 'waiting', pair_id = null where id = auth.uid()$$) like 'ERR:%');
select t.ok('user cannot change grad_year via UPDATE', t.affected($$update public.users set grad_year = 2030 where id = auth.uid()$$) like 'ERR:%');
select t.ok('user cannot change email via UPDATE', t.affected($$update public.users set email = 'x@test.edu' where id = auth.uid()$$) like 'ERR:%');
select t.as_super();
select t.eq('is_admin still false after escalation attempts', (select is_admin from public.users where id = t.uid(1)), false);

select t.reset();
