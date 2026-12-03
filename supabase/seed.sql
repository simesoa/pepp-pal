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
