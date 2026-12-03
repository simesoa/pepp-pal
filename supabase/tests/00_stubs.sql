-- Minimal Supabase stubs so schema.sql + migrations can run on vanilla Postgres.
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema if not exists auth;
create schema if not exists extensions;
create extension if not exists "uuid-ossp" with schema extensions;
create extension if not exists pgcrypto with schema extensions;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique, encrypted_password text, email_confirmed_at timestamptz,
  created_at timestamptz default now(), updated_at timestamptz default now(),
  raw_app_meta_data jsonb default '{}', raw_user_meta_data jsonb default '{}',
  aud text, role text);
create or replace function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create or replace function auth.role() returns text language sql stable as
  $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon') $$;
-- pg_net stub: records calls
create schema if not exists net;
create table if not exists net.calls_log (id bigserial primary key, url text, body jsonb, headers jsonb, at timestamptz default now());
create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
  headers jsonb default '{"Content-Type":"application/json"}', timeout_milliseconds int default 5000)
returns bigint language plpgsql security definer as $$
declare i bigint; begin
  insert into net.calls_log(url, body, headers) values (url, body, headers) returning id into i; return i; end $$;
grant usage on schema auth, extensions, net to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
-- realtime publication
do $$ begin
  if not exists (select 1 from pg_publication where pubname='supabase_realtime') then
    create publication supabase_realtime; end if; end $$;
-- Supabase default privileges for public (tables/functions/sequences granted to API roles)
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
-- Supabase puts extensions on the search_path
do $$ begin execute format('alter database %I set search_path = "$user", public, extensions', current_database()); end $$;
