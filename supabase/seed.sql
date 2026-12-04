-- ============================================================
-- Penn Pal – Development / QA Seed Data
--
-- Run AFTER schema.sql + all migrations.
-- Creates test users directly in auth.users (requires service-role
-- access or running inside the Supabase dashboard SQL editor).
--
-- WARNING: Do NOT run this in production.
-- ============================================================

-- ──────────────────────────────────────────────────────────────
-- Dev schema for seed helpers (must exist before the helper function)
-- ──────────────────────────────────────────────────────────────
create schema if not exists dev;

-- ──────────────────────────────────────────────────────────────
-- Helper: create_test_auth_user(email, password)
-- Inserts a confirmed auth.users row for local testing.
-- ──────────────────────────────────────────────────────────────
create or replace function dev.create_test_user(
  p_email    text,
  p_password text,
  p_grad     int default 2026
)
returns uuid
language plpgsql
as $$
declare
  v_id uuid := gen_random_uuid();
begin
  -- Insert into auth.users (minimal fields needed for local dev)
  insert into auth.users (
    id, email, encrypted_password, email_confirmed_at,
    created_at, updated_at, raw_app_meta_data, raw_user_meta_data, aud, role
  )
  values (
    v_id,
    p_email,
    crypt(p_password, gen_salt('bf')),
    now(),
    now(),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{}'::jsonb,
    'authenticated',
    'authenticated'
  )
  on conflict (email) do nothing;

  -- Insert public profile
  insert into public.users (id, email, grad_year, status)
  values (v_id, p_email, p_grad, 'waiting')
  on conflict (id) do nothing;

  return v_id;
end;
$$;

-- ──────────────────────────────────────────────────────────────
-- Scenario 1: Two waiting users – same grad year → should match
-- ──────────────────────────────────────────────────────────────
do $$
declare
  v_alice uuid;
  v_bob   uuid;
begin
  -- alice@test.edu  (waiting, 2026)
  insert into auth.users (id, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data, aud, role)
  values (
    '00000000-0000-0000-0000-000000000001',
    'alice@test.edu',
    crypt('password123', gen_salt('bf')),
    now(), now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb,
    'authenticated', 'authenticated'
  ) on conflict do nothing;

  insert into public.users (id, email, grad_year, status)
  values ('00000000-0000-0000-0000-000000000001', 'alice@test.edu', 2026, 'waiting')
  on conflict do nothing;

  -- bob@test.edu  (waiting, 2026)
  insert into auth.users (id, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data, aud, role)
  values (
    '00000000-0000-0000-0000-000000000002',
    'bob@test.edu',
    crypt('password123', gen_salt('bf')),
    now(), now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb,
    'authenticated', 'authenticated'
  ) on conflict do nothing;

  insert into public.users (id, email, grad_year, status)
  values ('00000000-0000-0000-0000-000000000002', 'bob@test.edu', 2026, 'waiting')
  on conflict do nothing;
end $$;

-- ──────────────────────────────────────────────────────────────
-- Scenario 2: Already-matched pair with messages
-- ──────────────────────────────────────────────────────────────
do $$
declare
  v_pair_id uuid := '10000000-0000-0000-0000-000000000001';
begin
  -- carol + dave already matched
  insert into auth.users (id, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data, aud, role)
  values
    ('00000000-0000-0000-0000-000000000003', 'carol@test.edu', crypt('password123', gen_salt('bf')), now(), now(), now(), '{"provider":"email"}'::jsonb, '{}'::jsonb, 'authenticated', 'authenticated'),
    ('00000000-0000-0000-0000-000000000004', 'dave@test.edu',  crypt('password123', gen_salt('bf')), now(), now(), now(), '{"provider":"email"}'::jsonb, '{}'::jsonb, 'authenticated', 'authenticated')
  on conflict do nothing;

  insert into public.users (id, email, grad_year, status)
  values
    ('00000000-0000-0000-0000-000000000003', 'carol@test.edu', 2026, 'waiting'),
    ('00000000-0000-0000-0000-000000000004', 'dave@test.edu',  2026, 'waiting')
  on conflict (id) do nothing;

  insert into public.pairs (id, user1_id, user2_id, active)
  values (v_pair_id, '00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000004', true)
  on conflict do nothing;

  update public.users set status = 'matched', pair_id = v_pair_id
   where id in ('00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000004');

  -- Seed a few messages
  insert into public.messages (pair_id, sender_id, content, created_at)
  values
    (v_pair_id, '00000000-0000-0000-0000-000000000003', 'Hey, how are you doing?',        now() - interval '2 hours'),
    (v_pair_id, '00000000-0000-0000-0000-000000000004', 'Honestly, struggling a bit.',    now() - interval '1 hour 50 min'),
    (v_pair_id, '00000000-0000-0000-0000-000000000003', 'Me too. Finals are a lot.',      now() - interval '1 hour 40 min'),
    (v_pair_id, '00000000-0000-0000-0000-000000000004', 'Yeah. Thanks for being here.',   now() - interval '1 hour 30 min')
  on conflict do nothing;

  -- Update last_message_at
  update public.pairs set last_message_at = now() - interval '1 hour 30 min'
  where id = v_pair_id;
end $$;

-- ──────────────────────────────────────────────────────────────
-- Scenario 3: Inactive pair (last message > 14 days ago)
-- ──────────────────────────────────────────────────────────────
do $$
declare
  v_pair_id uuid := '10000000-0000-0000-0000-000000000002';
begin
  insert into auth.users (id, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data, aud, role)
  values
    ('00000000-0000-0000-0000-000000000005', 'erin@test.edu',  crypt('password123', gen_salt('bf')), now(), now() - interval '20 days', now(), '{"provider":"email"}'::jsonb, '{}'::jsonb, 'authenticated', 'authenticated'),
    ('00000000-0000-0000-0000-000000000006', 'frank@test.edu', crypt('password123', gen_salt('bf')), now(), now() - interval '20 days', now(), '{"provider":"email"}'::jsonb, '{}'::jsonb, 'authenticated', 'authenticated')
  on conflict do nothing;

  insert into public.users (id, email, grad_year, status)
  values
    ('00000000-0000-0000-0000-000000000005', 'erin@test.edu',  2025, 'waiting'),
    ('00000000-0000-0000-0000-000000000006', 'frank@test.edu', 2025, 'waiting')
  on conflict (id) do nothing;

  insert into public.pairs (id, user1_id, user2_id, active, last_message_at)
  values (v_pair_id, '00000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000006', true, now() - interval '20 days')
  on conflict do nothing;

  update public.users set status = 'matched', pair_id = v_pair_id
   where id in ('00000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000006');
end $$;

-- ──────────────────────────────────────────────────────────────
-- Scenario 4: Banned user
-- ──────────────────────────────────────────────────────────────
do $$
begin
  insert into auth.users (id, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data, aud, role)
  values ('00000000-0000-0000-0000-000000000007', 'banned@test.edu', crypt('password123', gen_salt('bf')), now(), now(), now(), '{"provider":"email"}'::jsonb, '{}'::jsonb, 'authenticated', 'authenticated')
  on conflict do nothing;

  insert into public.users (id, email, grad_year, status, is_banned)
  values ('00000000-0000-0000-0000-000000000007', 'banned@test.edu', 2026, 'waiting', true)
  on conflict (id) do update set is_banned = true;
end $$;

-- ──────────────────────────────────────────────────────────────
-- Scenario 5: Admin user
-- ──────────────────────────────────────────────────────────────
do $$
begin
  insert into auth.users (id, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data, aud, role)
  values ('00000000-0000-0000-0000-000000000008', 'admin@test.edu', crypt('adminpass123', gen_salt('bf')), now(), now(), now(), '{"provider":"email"}'::jsonb, '{}'::jsonb, 'authenticated', 'authenticated')
  on conflict do nothing;

  insert into public.users (id, email, grad_year, status, is_admin)
  values ('00000000-0000-0000-0000-000000000008', 'admin@test.edu', 2026, 'waiting', true)
  on conflict (id) do update set is_admin = true;
end $$;

-- ──────────────────────────────────────────────────────────────
-- Scenario 6: Open report against carol/dave pair
-- ──────────────────────────────────────────────────────────────
insert into public.reports (reporter_id, pair_id, reason, status)
values (
  '00000000-0000-0000-0000-000000000003',
  '10000000-0000-0000-0000-000000000001',
  'Harassment and inappropriate language',
  'open'
) on conflict do nothing;

-- ──────────────────────────────────────────────────────────────
-- Scenario 7: Reveal-eligible pair (grad_year 2025 → reveal opened May 1 2025)
-- Password: password123. Grace has already opted in; Heidi has not, so
-- Heidi opting in completes the reveal. Also a not-yet-available pair
-- (Ivan/Judy, class of 2040) to test the "opens on May 1, 2040" state.
-- Requires migration 008.
-- ──────────────────────────────────────────────────────────────
do $$
declare
  v_pair  uuid := '10000000-0000-0000-0000-000000000007';
  v_pair2 uuid := '10000000-0000-0000-0000-000000000008';
begin
  insert into auth.users (id, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data, aud, role)
  values
    ('00000000-0000-0000-0000-000000000009', 'grace@test.edu', crypt('password123', gen_salt('bf')), now(), now(), now(), '{"provider":"email"}'::jsonb, '{}'::jsonb, 'authenticated', 'authenticated'),
    ('00000000-0000-0000-0000-000000000010', 'heidi@test.edu', crypt('password123', gen_salt('bf')), now(), now(), now(), '{"provider":"email"}'::jsonb, '{}'::jsonb, 'authenticated', 'authenticated'),
    ('00000000-0000-0000-0000-000000000011', 'ivan@test.edu',  crypt('password123', gen_salt('bf')), now(), now(), now(), '{"provider":"email"}'::jsonb, '{}'::jsonb, 'authenticated', 'authenticated'),
    ('00000000-0000-0000-0000-000000000012', 'judy@test.edu',  crypt('password123', gen_salt('bf')), now(), now(), now(), '{"provider":"email"}'::jsonb, '{}'::jsonb, 'authenticated', 'authenticated')
  on conflict do nothing;

  insert into public.users (id, email, grad_year, status)
  values
    ('00000000-0000-0000-0000-000000000009', 'grace@test.edu', 2025, 'waiting'),
    ('00000000-0000-0000-0000-000000000010', 'heidi@test.edu', 2025, 'waiting'),
    ('00000000-0000-0000-0000-000000000011', 'ivan@test.edu',  2040, 'waiting'),
    ('00000000-0000-0000-0000-000000000012', 'judy@test.edu',  2040, 'waiting')
  on conflict (id) do nothing;

  insert into public.pairs (id, user1_id, user2_id, active, last_message_at)
  values
    (v_pair,  '00000000-0000-0000-0000-000000000009', '00000000-0000-0000-0000-000000000010', true, now()),
    (v_pair2, '00000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000012', true, now())
  on conflict do nothing;

  update public.users set status = 'matched', pair_id = v_pair
   where id in ('00000000-0000-0000-0000-000000000009', '00000000-0000-0000-0000-000000000010');
  update public.users set status = 'matched', pair_id = v_pair2
   where id in ('00000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000012');

  -- Grace has opted in (only if migration 008 has been applied).
  if to_regclass('public.pair_reveals') is not null then
    insert into public.pair_reveals (pair_id, user_id, share_name, share_contact)
    values (v_pair, '00000000-0000-0000-0000-000000000009', 'Grace', '@grace_test')
    on conflict do nothing;
  end if;
end $$;

-- ──────────────────────────────────────────────────────────────
-- Scenario 9 (migration 011): Stale pair – silent for 45 days (> 30-day default)
-- Log in as stale1@test.edu; status screen should offer "Find a new Penn Pal".
-- Also test: select public.auto_rematch_inactive(null, true);  (as postgres)
-- ──────────────────────────────────────────────────────────────
do $$
declare
  v_pair_id uuid := '10000000-0000-0000-0000-000000000009';
begin
  insert into auth.users (id, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data, aud, role)
  values
    ('00000000-0000-0000-0000-000000000013', 'stale1@test.edu', crypt('password123', gen_salt('bf')), now(), now() - interval '50 days', now(), '{"provider":"email"}'::jsonb, '{}'::jsonb, 'authenticated', 'authenticated'),
    ('00000000-0000-0000-0000-000000000014', 'stale2@test.edu', crypt('password123', gen_salt('bf')), now(), now() - interval '50 days', now(), '{"provider":"email"}'::jsonb, '{}'::jsonb, 'authenticated', 'authenticated')
  on conflict do nothing;

  insert into public.users (id, email, grad_year, status)
  values
    ('00000000-0000-0000-0000-000000000013', 'stale1@test.edu', 2027, 'waiting'),
    ('00000000-0000-0000-0000-000000000014', 'stale2@test.edu', 2027, 'waiting')
  on conflict (id) do nothing;

  insert into public.pairs (id, user1_id, user2_id, active, created_at, last_message_at)
  values (v_pair_id, '00000000-0000-0000-0000-000000000013', '00000000-0000-0000-0000-000000000014', true,
          now() - interval '50 days', now() - interval '45 days')
  on conflict (id) do update set active = true, last_message_at = now() - interval '45 days';

  update public.users set status = 'matched', pair_id = v_pair_id
  where id in ('00000000-0000-0000-0000-000000000013', '00000000-0000-0000-0000-000000000014');
end $$;

-- ──────────────────────────────────────────────────────────────
-- Scenario 10 (migration 011): Blocked / disallowed domains
-- Manual checks (no seed rows – the trigger rejects them by design):
--   select public.check_email_domain('x@fake.edu');      -- {"ok":false,"reason":"blocked"}
--   select public.check_email_domain('x@gmail.com');     -- {"ok":false,"reason":"not_edu"}
--   select public.check_email_domain('x@cs.upenn.edu');  -- {"ok":true,...}
--   -- strict mode (as admin or postgres):
--   update public.matching_settings set strict_domain_mode = true;
--   select public.check_email_domain('x@somewhere.edu'); -- not_allowlisted
--   update public.matching_settings set strict_domain_mode = false;
--   insert into public.users (id, email, grad_year) values (gen_random_uuid(), 'a@blocked.edu', 2027);
--     -- ERROR: email_domain_not_allowed:blocked
-- Same-school scenario: two 2028 users at different schools, one with
--   select ... update public.users set match_prefs = '{"same_school_only": true}' where email = 'x@test.edu';
-- ──────────────────────────────────────────────────────────────

-- ──────────────────────────────────────────────────────────────
-- Scenario 11 (migration 018): Graduation experience, one pair per state
-- Password: password123. All accounts @test.edu. Requires migrations 008 + 018.
--   grad-a1/a2  class of 2025, reveal open, ~90 days of history incl. an 18-day
--               silence: the journey summary + "reveal day" auto-open (nobody opted in)
--   grad-b1/b2  class of 2025, ONLY b1 opted in (one-sided "maybe next time" state)
--   grad-c1/c2  class of 2025, both opted in => revealed / alumni mode
--   grad-d1/d2  class of the NEXT May 1 (this year if still ahead): countdown banner
--               appears when that day is <= 42 days away (shift the device date to test)
--   grad-e1/e2  class of 2025, e1 was rematched: an earlier ended pair with e3 (counts only)
--   grad-f1/f2  mixed grad years 2025 / 2040: reveal gated until the LATER year
--   grad-g1     waiting, no pair (partner deleted their account): "no journey" close-out
-- ──────────────────────────────────────────────────────────────
do $$
declare
  v_next int := case when current_date <= make_date(extract(year from current_date)::int, 5, 1)
                     then extract(year from current_date)::int else extract(year from current_date)::int + 1 end;
  r record;
  i int;
  v_a uuid; v_b uuid; v_p uuid;
  -- (suffix, email, grad_year)
  v_users text[][] := array[
    ['01','grad-a1@test.edu','2025'],['02','grad-a2@test.edu','2025'],
    ['03','grad-b1@test.edu','2025'],['04','grad-b2@test.edu','2025'],
    ['05','grad-c1@test.edu','2025'],['06','grad-c2@test.edu','2025'],
    ['07','grad-d1@test.edu',v_next::text],['08','grad-d2@test.edu',v_next::text],
    ['09','grad-e1@test.edu','2025'],['0a','grad-e2@test.edu','2025'],['0b','grad-e3@test.edu','2025'],
    ['0c','grad-f1@test.edu','2025'],['0d','grad-f2@test.edu','2040'],
    ['0e','grad-g1@test.edu','2025']];
begin
  -- bulk history would trip the per-minute message rate limit trigger; skip triggers for this block only
  perform set_config('session_replication_role', 'replica', true);
  for i in 1 .. array_length(v_users, 1) loop
    insert into auth.users (id, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data, aud, role)
    values (('00000000-0000-0000-0000-0000000018' || v_users[i][1])::uuid, v_users[i][2], crypt('password123', gen_salt('bf')), now(), now(), now(), '{"provider":"email"}'::jsonb, '{}'::jsonb, 'authenticated', 'authenticated')
    on conflict do nothing;
    insert into public.users (id, email, grad_year, status)
    values (('00000000-0000-0000-0000-0000000018' || v_users[i][1])::uuid, v_users[i][2], v_users[i][3]::int, 'waiting')
    on conflict (id) do nothing;
  end loop;

  -- pairs: (pair suffix, user1 suffix, user2 suffix, active)
  for r in select * from (values
      ('01','01','02',true),('02','03','04',true),('03','05','06',true),('04','07','08',true),
      ('05','09','0a',true),('06','0c','0d',true),('07','09','0b',false)) as x(p, u1, u2, act) loop
    v_p := ('10000000-0000-0000-0000-0000000018' || r.p)::uuid;
    insert into public.pairs (id, user1_id, user2_id, active, created_at, last_message_at)
    values (v_p, ('00000000-0000-0000-0000-0000000018' || r.u1)::uuid, ('00000000-0000-0000-0000-0000000018' || r.u2)::uuid,
            r.act, now() - interval '120 days', now() - case when r.act then interval '1 day' else interval '100 days' end)
    on conflict (id) do nothing;
    if r.act then
      update public.users set status = 'matched', pair_id = v_p
       where id in (('00000000-0000-0000-0000-0000000018' || r.u1)::uuid, ('00000000-0000-0000-0000-0000000018' || r.u2)::uuid);
    end if;
    -- history: alternating messages across ~90 days, with an 18-day silence in the middle
    if not exists (select 1 from public.messages where pair_id = v_p) then
      v_a := ('00000000-0000-0000-0000-0000000018' || r.u1)::uuid;
      v_b := ('00000000-0000-0000-0000-0000000018' || r.u2)::uuid;
      for i in 1 .. (case when r.act then 120 else 6 end) loop
        insert into public.messages (pair_id, sender_id, content, created_at)
        values (v_p, case when i % 3 = 0 then v_a else case when i % 2 = 0 then v_b else v_a end end,
                'Seed message ' || i,
                now() - interval '110 days' + (i * interval '17 hours')
                      + case when i > 60 then interval '18 days' else interval '0' end);
      end loop;
    end if;
  end loop;

  -- rematched user e1: current pair is 05 (with e2); pair 07 (with e3) is the earlier, ended one
  update public.users set status = 'matched', pair_id = '10000000-0000-0000-0000-000000001805'
   where id = '00000000-0000-0000-0000-000000001809';

  -- opt-ins: b1 only (one-sided); c1 + c2 (revealed)
  if to_regclass('public.pair_reveals') is not null then
    insert into public.pair_reveals (pair_id, user_id, share_name, share_contact) values
      ('10000000-0000-0000-0000-000000001802', '00000000-0000-0000-0000-000000001803', 'Bea', '@bea_test'),
      ('10000000-0000-0000-0000-000000001803', '00000000-0000-0000-0000-000000001805', 'Cal', null),
      ('10000000-0000-0000-0000-000000001803', '00000000-0000-0000-0000-000000001806', 'Cleo', '@cleo_test')
    on conflict do nothing;
  end if;
  perform set_config('session_replication_role', 'origin', true);
end $$;
