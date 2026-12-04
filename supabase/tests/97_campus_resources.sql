-- Regression tests for migration 023_campus_resources_care.sql
select t.suite('campus_resources');
select t.reset();
select t.pair(1, 2);
select t.pair(3, 4);
select t.waiting(9); select t.make_admin(9);
-- Give users 1,2 a school; user 3 another; (school_domain is derived by trigger, so set as superuser)
select t.as_super();
-- school_domain is derived from email by trigger (011), so set emails.
update public.users set email = 'a1@alpha.edu' where id = t.uid(1);
update public.users set email = 'a2@alpha.edu' where id = t.uid(2);
update public.users set email = 'b3@beta.edu'  where id = t.uid(3);
select t.eq('derived school domains', (select school_domain from public.users where id = t.uid(1)) || '/' || (select school_domain from public.users where id = t.uid(3)), 'alpha.edu/beta.edu');

-- 1. Seeds are national/real-public only ----------------------------------------------------------
select t.ok('global defaults seeded incl. 988', exists (select 1 from public.school_resources where school_domain is null and phone = '988'));
select t.eq('no seeded school rows', (select count(*)::int from public.school_resources where school_domain is not null), 0);

-- 2. Admin CRUD + audit ---------------------------------------------------------------------------
select t.as_user(1);
select t.throws('non-admin cannot create', $$select public.admin_upsert_resource(null,'alpha.edu','counseling','X','555-0100')$$, '%admin%');
select t.throws('non-admin cannot list', $$select public.admin_list_resources()$$, '%admin%');
select t.throws('non-admin cannot import', $$select public.admin_import_resources_csv(E'kind,name,phone\ncounseling,Q,555-0100')$$, '%admin%');
select t.throws('non-admin cannot list care alerts', $$select public.admin_list_care_alerts()$$, '%Forbidden%');
select t.as_user(9);
select set_config('t.rid', public.admin_upsert_resource(null,'ALPHA.edu ','counseling','Alpha Counseling','555-0100',null,null,'https://alpha.example.edu/cc','9-5','notes')::text, false);
select public.admin_upsert_resource(null,'beta.edu','counseling','Beta Counseling','555-0199');
select t.throws('needs a contact method', $$select public.admin_upsert_resource(null,'alpha.edu','other','Nothing')$$, '%check%');
select t.throws('rejects http url', $$select public.admin_upsert_resource(null,'alpha.edu','other','Bad','555-0100',null,null,'http://x.example.com')$$, '%check%');
select t.throws('rejects bad kind', $$select public.admin_upsert_resource(null,'alpha.edu','nope','Bad','555-0100')$$, '%check%');
select t.lives('update works', format($$select public.admin_upsert_resource(%L,'alpha.edu','counseling','Alpha Counseling','555-0101')$$, current_setting('t.rid')));
select t.as_super();
select t.ok('domain normalised + update applied', (select school_domain = 'alpha.edu' and phone = '555-0101' from public.school_resources where id = current_setting('t.rid')::uuid));
select t.ok('create/update audited', (select count(*) >= 3 from public.admin_actions where action in ('resource_create','resource_update')));

-- 3. get_my_resources resolves caller's own school ------------------------------------------------
select t.as_user(1);
select t.ok('user1 sees alpha + global, not beta',
  (select bool_or(r->>'name' = 'Alpha Counseling') and not bool_or(r->>'name' = 'Beta Counseling') and bool_or(r->>'phone' = '988')
     from json_array_elements(public.get_my_resources()) r));
select t.ok('school rows come first', (public.get_my_resources()->0->>'scope') = 'school');
select t.as_user(3);
select t.ok('user3 sees beta only', (select bool_or(r->>'name' = 'Beta Counseling') and not bool_or(r->>'name' = 'Alpha Counseling') from json_array_elements(public.get_my_resources()) r));
select t.ok('response carries no ids of users/pairs', public.get_my_resources()::text !~* 'user|pair|email');
select t.as_anon();
select t.throws('anon cannot get resources', $$select public.get_my_resources()$$, '%permission denied%');
select t.as_super();
update public.school_resources set active = false where name = 'Beta Counseling';
select t.as_user(3);
select t.ok('inactive rows hidden', (select not bool_or(r->>'name' = 'Beta Counseling') from json_array_elements(public.get_my_resources()) r));
select t.ok('client cannot read table', t.affected($$select * from public.school_resources$$) like 'ERR:%');
select t.ok('client cannot write table', t.affected($$insert into public.school_resources(kind,name,phone) values ('other','x','911')$$) like 'ERR:%');

-- 4. CSV import -----------------------------------------------------------------------------------
select t.as_user(9);
select t.eq('csv imports rows',
  public.admin_import_resources_csv(E'school_domain,kind,name,phone,url,notes\nalpha.edu,health_services,"Alpha Health, Main",555-0111,https://alpha.example.edu/h,"say ""hi"""\nalpha.edu,counseling,Alpha Counseling,555-0102,,'), 2);
select t.as_super();
select t.ok('csv quoting honoured + existing row updated, not duplicated',
  (select count(*) = 1 and bool_and(notes = 'say "hi"') from public.school_resources where name = 'Alpha Health, Main' )
  and (select count(*) = 1 and bool_and(phone = '555-0102') from public.school_resources where name = 'Alpha Counseling'));
select t.as_user(9);
select t.throws('csv bad row reports row number and rolls back',
  $$select public.admin_import_resources_csv(E'school_domain,kind,name,phone\nalpha.edu,other,Good One,555-0120\nalpha.edu,bogus,Bad One,555-0121')$$, '%row 2%');
select t.as_super();
select t.eq('failed import left nothing behind', (select count(*)::int from public.school_resources where name = 'Good One'), 0);
select t.as_user(9);
select t.throws('csv needs header', $$select public.admin_import_resources_csv('just one line')$$, '%header%');
select public.admin_delete_resource(current_setting('t.rid')::uuid);
select t.as_super();
select t.ok('delete audited', exists (select 1 from public.admin_actions where action = 'resource_delete'));

-- 5. care alerts ----------------------------------------------------------------------------------
select set_config('t.p12', (select pair_id::text from public.users where id = t.uid(1)), false);
select t.as_user(1);
select t.lives('member can submit', format($$select public.submit_care_alert(%L,'low_mood')$$, current_setting('t.p12')));
select t.throws('non-member rejected', format($$select public.submit_care_alert(%L,'low_mood')$$, (select pair_id from public.users where id = t.uid(3))), '%Not a member%');
select t.throws('invalid concern rejected', format($$select public.submit_care_alert(%L,'x')$$, current_setting('t.p12')), '%invalid concern%');
select public.submit_care_alert(current_setting('t.p12')::uuid, 'distress');
select public.submit_care_alert(current_setting('t.p12')::uuid, 'distress');
select t.throws('rate limited after 3/hour', format($$select public.submit_care_alert(%L,'other')$$, current_setting('t.p12')), '%rate_limited%');
select t.ok('client cannot read care_alerts', t.affected($$select * from public.care_alerts$$) like 'ERR:%');
select t.as_user(2);
select t.ok('partner cannot read care_alerts or notified', t.affected($$select * from public.care_alerts$$) like 'ERR:%'
  and not exists (select 1 from public.user_warnings where user_id = t.uid(2)));
select t.as_anon();
select t.throws('anon cannot submit', format($$select public.submit_care_alert(%L,'other')$$, current_setting('t.p12')), '%permission denied%');
select t.as_user(9);
select t.ok('admin list: pair id only, no identity',
  public.admin_list_care_alerts()::text like '%' || current_setting('t.p12') || '%'
  and public.admin_list_care_alerts()::text !~* 'reporter|user_id|email|school');
select set_config('t.aid', (public.admin_list_care_alerts('open')->0->>'id'), false);
select t.throws('bad status rejected', format($$select public.admin_set_care_alert_status(%L,'bogus')$$, current_setting('t.aid')), '%invalid status%');
select public.admin_set_care_alert_status(current_setting('t.aid')::uuid, 'in_progress', 'reaching out via safety team');
select public.admin_set_care_alert_status(current_setting('t.aid')::uuid, 'resolved');
select t.as_super();
select t.ok('status workflow + audit', (select status = 'resolved' and resolved_at is not null and admin_note like 'reaching%' from public.care_alerts where id = current_setting('t.aid')::uuid)
  and (select count(*) = 2 from public.admin_actions where action in ('care_alert_in_progress','care_alert_resolved')));
