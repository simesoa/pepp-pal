-- Test helpers (schema "t"). Results accumulate in t.results; 99_report.sql prints them.
drop schema if exists t cascade;
create schema t;
create table t.results(id serial primary key, suite text, name text, ok boolean, detail text);
grant usage on schema t to public;

create function t.suite(s text) returns void language sql as $$ select set_config('t.suite', s, false) $$;

create function t.record(p_name text, p_ok boolean, p_detail text default null) returns void
language plpgsql security definer as $$
begin insert into t.results(suite,name,ok,detail) values (current_setting('t.suite', true), p_name, coalesce(p_ok,false), p_detail); end $$;

create function t.ok(p_name text, p_cond boolean, p_detail text default null) returns void
language sql as $$ select t.record(p_name, p_cond, p_detail) $$;

create function t.eq(p_name text, p_actual anyelement, p_expected anyelement) returns void
language sql as $$ select t.record(p_name, p_actual is not distinct from p_expected,
  'got=' || coalesce(p_actual::text,'NULL') || ' expected=' || coalesce(p_expected::text,'NULL')) $$;

-- Run p_sql under the CURRENT role; pass iff it raises and message or SQLSTATE matches p_pattern (ILIKE).
create function t.throws(p_name text, p_sql text, p_pattern text default '%') returns void
language plpgsql as $$
begin
  execute p_sql;
  perform t.record(p_name, false, 'expected error ' || p_pattern || ' but statement succeeded');
exception when others then
  perform t.record(p_name, sqlerrm ilike p_pattern or sqlstate ilike p_pattern,
                   'error=' || sqlstate || ' ' || sqlerrm || ' (wanted ' || p_pattern || ')');
end $$;

-- Pass iff p_sql runs without error.
create function t.lives(p_name text, p_sql text) returns void
language plpgsql as $$
begin execute p_sql; perform t.record(p_name, true);
exception when others then perform t.record(p_name, false, 'error=' || sqlstate || ' ' || sqlerrm);
end $$;

-- Scalar helper: run query under the current role, return first column as text.
create function t.val(p_sql text) returns text language plpgsql as $$
declare v text; begin execute p_sql into v; return v; end $$;

-- Like t.val but returns 'ERR:<sqlstate>:<msg>' instead of raising.
create function t.try(p_sql text) returns text language plpgsql as $$
declare v text; begin execute p_sql into v; return v;
exception when others then return 'ERR:' || sqlstate || ':' || sqlerrm; end $$;

create function t.uid(n int) returns uuid language sql immutable as
$$ select ('aaaaaaaa-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;

create function t.as_uuid(u uuid) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', u::text, false);
  perform set_config('request.jwt.claim.role', 'authenticated', false);
  execute 'set role authenticated';
end $$;
create function t.as_user(n int) returns void language sql as $$ select t.as_uuid(t.uid(n)) $$;
create function t.as_anon() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', '', false);
  perform set_config('request.jwt.claim.role', 'anon', false);
  execute 'set role anon';
end $$;
create function t.as_super() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', '', false);
  perform set_config('request.jwt.claim.role', '', false);
end $$;

-- Wipe all user data (keeps domain lists / settings rows).
create function t.reset() returns void language plpgsql as $$
begin
  perform t.as_super();
  truncate auth.users, public.users, public.pairs, public.messages, public.reports, public.blocks,
           public.analytics_events, public.push_tokens, public.push_prefs, public.pair_reveals,
           public.pair_reads, public.rate_limit_events, public.report_evidence, public.safety_flags,
           public.user_warnings, public.admin_actions cascade;
  truncate net.calls_log;
  delete from public.push_config;
  update public.matching_settings set strict_domain_mode = false, auto_rematch_enabled = false, stale_days = 30;
  delete from public.email_domain_blocklist where domain like 'zz-%';
  delete from public.email_domain_allowlist where domain like 'zz-%';
end $$;

-- Create a user the normal way (auth.users row + register_and_match as that user).
create function t.mkuser(n int, grad int default 2027, p_email text default null, p_age interval default null)
returns uuid language plpgsql as $$
declare v_id uuid := t.uid(n);
begin
  perform t.as_super();
  insert into auth.users(id, email, aud, role) values (v_id, coalesce(p_email, 'u' || n || '@test.edu'), 'authenticated', 'authenticated');
  perform t.as_uuid(v_id);
  perform public.register_and_match(grad, null);
  perform t.as_super();
  if p_age is not null then update public.users set created_at = now() - p_age where id = v_id; end if;
  return v_id;
end $$;

-- Create a WAITING user directly (no matching attempted), with explicit age and prefs.
create function t.waiting(n int, grad int default 2027, p_email text default null, p_age interval default '1 day', p_prefs jsonb default '{}')
returns uuid language plpgsql as $$
declare v_id uuid := t.uid(n);
begin
  perform t.as_super();
  insert into auth.users(id, email, aud, role) values (v_id, coalesce(p_email, 'u' || n || '@test.edu'), 'authenticated', 'authenticated');
  insert into public.users(id, email, grad_year, status, match_prefs, created_at)
  values (v_id, coalesce(p_email, 'u' || n || '@test.edu'), grad, 'waiting', p_prefs, now() - p_age);
  return v_id;
end $$;

-- Create an already-matched pair directly. Returns pair id.
create function t.pair(n1 int, n2 int, grad int default 2027) returns uuid language plpgsql as $$
declare v_p uuid;
begin
  perform t.waiting(n1, grad); perform t.waiting(n2, grad);
  insert into public.pairs(user1_id, user2_id) values (t.uid(n1), t.uid(n2)) returning id into v_p;
  update public.users set status = 'matched', pair_id = v_p where id in (t.uid(n1), t.uid(n2));
  return v_p;
end $$;

-- Insert a message as superuser with explicit age. Returns message id.
create function t.msg(n int, content text, p_ago interval default '0') returns uuid language plpgsql as $$
declare v_id uuid;
begin
  perform t.as_super();
  insert into public.messages(pair_id, sender_id, content, created_at)
  select pair_id, id, content, now() - p_ago from public.users where id = t.uid(n) returning id into v_id;
  return v_id;
end $$;

create function t.make_admin(n int) returns void language plpgsql as $$
begin perform t.as_super(); update public.users set is_admin = true where id = t.uid(n); end $$;

-- Rows affected by a DML statement under the current role; 'ERR:...' text on error.
create function t.affected(p_sql text) returns text language plpgsql as $$
declare n bigint; begin execute p_sql; get diagnostics n = row_count; return n::text;
exception when others then return 'ERR:' || sqlstate || ':' || sqlerrm; end $$;

-- Informational line (always recorded as a pass; shown in the log only).
create function t.info(p_msg text) returns void language plpgsql as $$ begin perform t.record('INFO: ' || p_msg, true); end $$;
