-- Regression tests for migration 017_identity_pseudonyms.sql
select t.suite('identity');
select t.reset();
select t.pair(1, 2);
select t.pair(3, 4);
select t.waiting(9); select t.make_admin(9);

-- 1. Aliases ---------------------------------------------------------------------------------------
select t.as_super();
select t.ok('every user has alias + mark', (select bool_and(alias ~ '^[A-Z][a-z]+ [A-Z][a-z]+$' and alias_mark is not null) from public.users));
select t.ok('alias not derived from email', (select bool_and(lower(alias) not like '%' || split_part(email, '@', 1) || '%') from public.users));
select t.eq('assign audited', (select count(*)::int from public.alias_history where reason = 'assign'), 5);
select t.ok('word list gives thousands of combos', (select count(distinct public._alias_generate()) > 500 from generate_series(1, 3000)));
create temp table _p as select (select pair_id from public.users where id = t.uid(1)) p12, (select pair_id from public.users where id = t.uid(3)) p34;
grant select on _p to authenticated;
select t.as_user(1);
select t.throws('client cannot set alias', $$update public.users set alias = 'Evil Name' where id = auth.uid()$$, '%permission denied%');
select t.throws('client cannot set show_school directly', $$update public.users set show_school = 'mutual' where id = auth.uid()$$, '%permission denied%');
select t.ok('client cannot read alias_history', t.affected($$select * from public.alias_history$$) like 'ERR:%');
select t.ok('client cannot read identity_settings', t.affected($$select * from public.identity_settings$$) like 'ERR:%');
select t.ok('client cannot call generator', t.affected($$select public._alias_generate()$$) like 'ERR:%');
select t.as_anon();
select t.throws('anon cannot get card', $$select public.get_partner_card((select p12 from _p))$$, '%permission denied%');
select t.throws('anon cannot regenerate', $$select public.regenerate_my_alias()$$, '%permission denied%');

-- 2. Partner card: alias only by default ----------------------------------------------------------
select t.as_super(); create temp table _a2 as select alias from public.users where id = t.uid(2); grant select on _a2 to authenticated;
select t.as_user(1);
select t.eq('partner sees partner alias', public.get_partner_card((select p12 from _p))->>'alias', (select alias from _a2));
select t.ok('default: no school key content', (public.get_partner_card((select p12 from _p))->'school') = 'null'::jsonb);
select t.ok('card carries only alias/mark/school keys',
  (select array_agg(k order by k) = array['alias','mark','school'] from jsonb_object_keys(public.get_partner_card((select p12 from _p))) k));
select t.throws('non-member cannot read card', format($$select public.get_partner_card(%L)$$, (select p34 from _p)), '%Not a member%');

-- 3. School visibility ----------------------------------------------------------------------------
-- 30 users at test.edu would be needed: add filler users to cross the threshold.
select t.as_super();
insert into auth.users(id, email, aud, role)
  select ('bbbbbbbb-0000-0000-0000-' || lpad(g::text, 12, '0'))::uuid, 'f' || g || '@test.edu', 'authenticated', 'authenticated' from generate_series(1, 30) g;
insert into public.users(id, email, grad_year, status)
  select ('bbbbbbbb-0000-0000-0000-' || lpad(g::text, 12, '0'))::uuid, 'f' || g || '@test.edu', 2027, 'waiting' from generate_series(1, 30) g;
update public.identity_settings set min_school_users = 25;

select t.as_user(1); select public.set_show_school('mutual');
select t.as_user(2);
select t.ok('only one side opted in: hidden', public.get_partner_card((select p12 from _p))->'school' = 'null'::jsonb);
select t.throws('invalid mode rejected', $$select public.set_show_school('everyone')$$, '%invalid mode%');
select public.set_show_school('mutual');
select t.ok('both mutual: school visible', public.get_partner_card((select p12 from _p))->'school'->>'label' is not null);
select t.ok('monogram present', length(public.get_partner_card((select p12 from _p))->'school'->>'monogram') between 1 and 3);
select t.ok('school card has no domain/email/id', public.get_partner_card((select p12 from _p))::text !~* '(@|test\.edu|aaaaaaaa)');

select t.as_user(1); select public.set_show_school('reveal');
select t.as_user(2);
select t.ok('reveal mode + no reveal: hidden', public.get_partner_card((select p12 from _p))->'school' = 'null'::jsonb);
select t.as_super();
insert into public.pair_reveals(pair_id, user_id, share_name) values ((select p12 from _p), t.uid(1), 'A'), ((select p12 from _p), t.uid(2), 'B');
select t.as_user(2);
select t.ok('reveal mode + revealed: visible', public.get_partner_card((select p12 from _p))->'school'->>'label' is not null);
select t.as_user(1); select public.set_show_school('off');
select t.as_user(2);
select t.ok('one side off after reveal: hidden', public.get_partner_card((select p12 from _p))->'school' = 'null'::jsonb);

-- threshold: raise above the user count => never shown
select t.as_user(1); select public.set_show_school('mutual');
select t.as_super(); update public.identity_settings set min_school_users = 100;
select t.as_user(2);
select t.ok('school too small: hidden even when both opted in', public.get_partner_card((select p12 from _p))->'school' = 'null'::jsonb);
select t.as_super();
select t.throws('threshold floor enforced', $$update public.identity_settings set min_school_users = 2$$, '%check%');
update public.identity_settings set min_school_users = 25;

-- 4. Regeneration limit + audit -------------------------------------------------------------------
select t.as_user(3);
select t.eq('regens left initially', public.get_my_identity()->>'regens_left', '3');
select public.regenerate_my_alias(); select public.regenerate_my_alias(); select public.regenerate_my_alias();
select t.throws('fourth regeneration blocked', $$select public.regenerate_my_alias()$$, '%alias_limit_reached%');
select t.as_super();
select t.eq('regenerations audited', (select count(*)::int from public.alias_history where user_id = t.uid(3) and reason = 'regenerate'), 3);
update public.alias_history set created_at = now() - interval '31 days' where user_id = t.uid(3) and reason = 'regenerate';
select t.as_user(3);
select t.eq('limit is per rolling month', public.get_my_identity()->>'regens_left', '3');
select t.as_super(); create temp table _a3 as select alias from public.users where id = t.uid(3); grant select on _a3 to authenticated;
select t.as_user(4);
select t.eq('partner sees the new alias', public.get_partner_card((select p34 from _p))->>'alias', (select alias from _a3));

-- 5. Leakage: nothing readable about the partner -------------------------------------------------
select t.as_user(1);
select t.eq('own row only via users table', (select count(*)::int from public.users), 1);
select t.eq('cannot select partner row by id', (select count(*)::int from public.users where id = t.uid(2)), 0);
select t.ok('own identity has no email/school domain', public.get_my_identity()::text !~* '(@|test\.edu)');
select t.ok('cannot read pair_reveals', t.affected($$select * from public.pair_reveals$$) like 'ERR:%');
select t.ok('cannot select partner alias via query', (select count(*) from public.users where id <> auth.uid()) = 0);

-- 6. Admin ----------------------------------------------------------------------------------------
select t.as_user(1);
select t.throws('non-admin cannot view alias', format($$select public.admin_get_alias(%L)$$, t.uid(2)), '%admin%');
select t.throws('non-admin cannot search', $$select * from public.admin_find_by_alias('Quiet Fox')$$, '%admin%');
select t.throws('non-admin cannot set settings', $$select public.admin_set_identity_settings(30, 3)$$, '%admin%');
select t.as_user(9);
select t.ok('admin sees alias + history', public.admin_get_alias(t.uid(3))->>'alias' is not null and jsonb_array_length(public.admin_get_alias(t.uid(3))->'history') = 4);
select t.ok('admin find by alias', (select count(*) from public.admin_find_by_alias((select alias from _a2))) >= 1);
select public.admin_set_identity_settings(30, 5);
select t.as_super();
select t.ok('admin alias actions audited',
  (select count(*) filter (where action = 'alias_view') >= 1 and count(*) filter (where action = 'identity_settings_set') = 1 from public.admin_actions));
update public.identity_settings set min_school_users = 25, max_regens_per_month = 3;
