select t.suite('reveal');
select t.reset();
-- pair A/B grad 2025 (reveal open since 2025-05-01), pair C/D grad 2040 (not yet), E/F other, G outsider
select set_config('t.p_ab', t.pair(1, 2, 2025)::text, false);
select set_config('t.p_cd', t.pair(3, 4, 2040)::text, false);
select t.waiting(7, 2025);

select t.as_user(1);
select t.eq('status before opt-in: available', (public.get_reveal_status(current_setting('t.p_ab')::uuid) ->> 'available')::boolean, true);
select t.eq('status before opt-in: not revealed', (public.get_reveal_status(current_setting('t.p_ab')::uuid) ->> 'revealed')::boolean, false);
select t.ok('status before opt-in: no partner fields', (public.get_reveal_status(current_setting('t.p_ab')::uuid) ->> 'partner_first_name') is null);

-- date gating
select t.as_user(3);
select t.eq('2040 pair: available=false', (public.get_reveal_status(current_setting('t.p_cd')::uuid) ->> 'available')::boolean, false);
select t.eq('2040 pair: available_on 2040-05-01', public.get_reveal_status(current_setting('t.p_cd')::uuid) ->> 'available_on', '2040-05-01');
select t.throws('request_reveal before date rejected', format($f$select public.request_reveal(%L, 'Cara', '@cara')$f$, current_setting('t.p_cd')), '%not available yet%');
select t.as_super();
select t.eq('no pair_reveals row for early request', (select count(*)::int from public.pair_reveals where pair_id = current_setting('t.p_cd')::uuid), 0);

-- membership
select t.as_user(7);
select t.throws('non-member get_reveal_status rejected', format($f$select public.get_reveal_status(%L)$f$, current_setting('t.p_ab')), '%Not a member%');
select t.throws('non-member request_reveal rejected', format($f$select public.request_reveal(%L, 'Eve', 'x')$f$, current_setting('t.p_ab')), '%Not a member%');
select t.throws('non-member withdraw_reveal rejected', format($f$select public.withdraw_reveal(%L)$f$, current_setting('t.p_ab')), '%Not a member%');
select t.throws('non-member confirm_reveal rejected', format($f$select public.confirm_reveal(%L)$f$, current_setting('t.p_ab')), '%Not a member%');
select t.as_anon();
select t.throws('anon get_reveal_status rejected', format($f$select public.get_reveal_status(%L)$f$, current_setting('t.p_ab')));
select t.throws('anon request_reveal rejected', format($f$select public.request_reveal(%L, 'x', 'y')$f$, current_setting('t.p_ab')));

-- A opts in; B must see NOTHING of A
select t.as_user(1);
select t.throws('empty name rejected', format($f$select public.request_reveal(%L, '  ', 'x')$f$, current_setting('t.p_ab')), '%first name%');
select t.throws('41-char name rejected', format($f$select public.request_reveal(%L, repeat('a',41), 'x')$f$, current_setting('t.p_ab')), '%first name%');
select t.throws('contact > 100 rejected', format($f$select public.request_reveal(%L, 'Alice', repeat('c',101))$f$, current_setting('t.p_ab')), '%too long%');
select t.eq('A opts in -> waiting_for_partner', (public.request_reveal(current_setting('t.p_ab')::uuid, 'Alice', '@alice_ig') ->> 'waiting_for_partner')::boolean, true);
select t.eq('A sees own submitted name', public.get_reveal_status(current_setting('t.p_ab')::uuid) ->> 'my_first_name', 'Alice');
select t.eq('A sees revealed=false', (public.get_reveal_status(current_setting('t.p_ab')::uuid) ->> 'revealed')::boolean, false);
select t.eq('A sees no partner name', (public.get_reveal_status(current_setting('t.p_ab')::uuid) ->> 'partner_first_name') is null, true);
select t.as_user(2);
select t.eq('B status: A has NOT leaked (name)', public.get_reveal_status(current_setting('t.p_ab')::uuid)::text like '%Alice%', false);
select t.eq('B status: A has NOT leaked (contact)', public.get_reveal_status(current_setting('t.p_ab')::uuid)::text like '%alice_ig%', false);
select t.eq('B status: does not even reveal that A opted in (no waiting_for_partner)', public.get_reveal_status(current_setting('t.p_ab')::uuid) ->> 'waiting_for_partner', null);
select t.eq('B status: revealed=false', (public.get_reveal_status(current_setting('t.p_ab')::uuid) ->> 'revealed')::boolean, false);
select t.ok('B cannot read pair_reveals directly (table privileges revoked)', t.try('select count(*) from public.pair_reveals') like 'ERR:42501%');
select t.ok('B cannot insert pair_reveals directly', t.affected(format($f$insert into public.pair_reveals(pair_id,user_id,share_name) values (%L, %L, 'x')$f$, current_setting('t.p_ab'), t.uid(2))) like 'ERR:%');
select t.as_anon();
select t.ok('anon cannot read pair_reveals', t.try('select count(*) from public.pair_reveals') like 'ERR:42501%');
select t.as_super();

-- withdraw semantics
select t.as_user(1);
select t.eq('A withdraws -> my_opted_in false', (public.withdraw_reveal(current_setting('t.p_ab')::uuid) ->> 'my_opted_in')::boolean, false);
select t.as_super();
select t.eq('withdraw deleted stored data', (select count(*)::int from public.pair_reveals where pair_id = current_setting('t.p_ab')::uuid), 0);
select t.as_user(1);
select t.lives('withdraw when nothing to withdraw is harmless', format($f$select public.withdraw_reveal(%L)$f$, current_setting('t.p_ab')));
select t.throws('confirm before mutual opt-in rejected', format($f$select public.confirm_reveal(%L)$f$, current_setting('t.p_ab')), '%not complete%');

-- B opts in first, then A; mutual reveal
select t.as_user(2);
select t.lives('B opts in', format($f$select public.request_reveal(%L, 'Bob', 'bob@x.com')$f$, current_setting('t.p_ab')));
select t.as_user(1);
select t.eq('A sees nothing from B before A opts in', public.get_reveal_status(current_setting('t.p_ab')::uuid)::text like '%Bob%', false);
select t.eq('A opts in (completes) -> revealed', (public.request_reveal(current_setting('t.p_ab')::uuid, 'Alice', '@alice_ig') ->> 'revealed')::boolean, true);
select t.eq('A sees partner name', public.get_reveal_status(current_setting('t.p_ab')::uuid) ->> 'partner_first_name', 'Bob');
select t.eq('A sees partner contact', public.get_reveal_status(current_setting('t.p_ab')::uuid) ->> 'partner_contact', 'bob@x.com');
select t.as_user(2);
select t.eq('B sees partner name', public.get_reveal_status(current_setting('t.p_ab')::uuid) ->> 'partner_first_name', 'Alice');
select t.eq('B sees partner contact', public.get_reveal_status(current_setting('t.p_ab')::uuid) ->> 'partner_contact', '@alice_ig');
select t.throws('withdraw after mutual reveal rejected', format($f$select public.withdraw_reveal(%L)$f$, current_setting('t.p_ab')), '%already final%');
select t.throws('re-request after mutual reveal rejected', format($f$select public.request_reveal(%L, 'Bobby', null)$f$, current_setting('t.p_ab')), '%already final%');
select t.eq('confirm sets confirmed', (public.confirm_reveal(current_setting('t.p_ab')::uuid) ->> 'confirmed')::boolean, true);
select t.as_user(1);
select t.eq('A not confirmed until A confirms', (public.get_reveal_status(current_setting('t.p_ab')::uuid) ->> 'confirmed')::boolean, false);

-- Reveal on an ended conversation
select t.as_super();
select set_config('t.p_ef', t.pair(5, 6, 2025)::text, false);
update public.pairs set active = false where id = current_setting('t.p_ef')::uuid;
select t.as_user(5);
select t.throws('request_reveal on inactive pair rejected', format($f$select public.request_reveal(%L, 'Eve', null)$f$, current_setting('t.p_ef')), '%ended%');
select t.as_super();

-- Partner deleting account after reveal: leftover data not exposed
select t.as_user(1);
select t.lives('A deletes account after reveal', $$select public.delete_my_account_full()$$);
select t.as_super();
select t.eq('A reveal row removed with account', (select count(*)::int from public.pair_reveals where user_id = t.uid(1)), 0);
select t.reset();
