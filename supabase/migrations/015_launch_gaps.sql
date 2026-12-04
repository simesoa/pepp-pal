-- ──────────────────────────────────────────────────────────────
-- 015: launch gaps
--   1. Age confirmation   users.age_confirmed_at/min + record_age_confirmation()
--   2. Moderator alerting alert_config (admin-only) + triggers on reports /
--                         safety_flags -> rate-limited, digested webhook via pg_net
--                         + admin_get_unreviewed_summary() for a dashboard badge
--   3. Data retention     retention_settings + purge functions + admin RPCs
-- Idempotent; safe to re-run. Requires 010 (moderation) and 007 (pg_net).
-- NEVER put message text or user identity into an alert payload.
-- ──────────────────────────────────────────────────────────────

-- ── 1. Age confirmation ───────────────────────────────────────
-- Recorded by a narrow RPC (the client has no UPDATE on users, see 014) so
-- register_and_match keeps its signature and old clients keep working.
alter table public.users add column if not exists age_confirmed_at  timestamptz;
alter table public.users add column if not exists age_confirmed_min int;

create or replace function public.record_age_confirmation(p_min_age int default 18)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_min_age is null or p_min_age < 13 or p_min_age > 99 then
    raise exception 'invalid min age';
  end if;
  -- First confirmation wins for the timestamp; the strictest threshold is kept.
  update public.users
     set age_confirmed_at  = coalesce(age_confirmed_at, now()),
         age_confirmed_min = greatest(coalesce(age_confirmed_min, 0), p_min_age)
   where id = auth.uid();
end;
$$;
revoke all on function public.record_age_confirmation(int) from public, anon;
grant execute on function public.record_age_confirmation(int) to authenticated;

-- ── 2. Moderator alerting ─────────────────────────────────────
-- Singleton config row. RLS on with NO policies and no table grants:
-- reachable only through the SECURITY DEFINER admin RPCs below.
create table if not exists public.alert_config (
  id                    boolean primary key default true check (id),
  webhook_url           text,
  enabled               boolean not null default false,
  min_interval_minutes  int not null default 15 check (min_interval_minutes between 1 and 1440),
  last_sent_at          timestamptz,
  pending_reports       int not null default 0,
  pending_flags         int not null default 0,
  updated_at            timestamptz not null default now()
);
insert into public.alert_config (id) values (true) on conflict do nothing;
alter table public.alert_config enable row level security;
revoke all on public.alert_config from public, anon, authenticated;

-- Send the digest now if anything is pending. Internal; no identity or
-- message text is ever read here – only counts.
create or replace function public.alert_flush_pending(p_force boolean default false)
returns boolean
language plpgsql security definer set search_path = public, extensions
as $$
declare
  c        public.alert_config;
  v_text   text;
  v_open_r int;
  v_open_f int;
begin
  select * into c from public.alert_config where id for update;
  if not found or not c.enabled or c.webhook_url is null then return false; end if;
  if c.pending_reports + c.pending_flags = 0 then return false; end if;
  if not p_force and c.last_sent_at is not null
     and now() < c.last_sent_at + make_interval(mins => c.min_interval_minutes) then
    return false;                                  -- still inside the digest window
  end if;

  select count(*) into v_open_r from public.reports where status = 'open';
  select count(*) into v_open_f from public.safety_flags where status = 'open';
  v_text := format('Penn Pal moderation: %s new report(s), %s new safety flag(s). Open: %s reports, %s flags. Please check the admin dashboard.',
                   c.pending_reports, c.pending_flags, v_open_r, v_open_f);

  -- "text" = Slack, "content" = Discord; the rest is for generic receivers.
  perform net.http_post(
    url     := c.webhook_url,
    body    := jsonb_build_object(
                 'text', v_text, 'content', v_text,
                 'source', 'penn-pal',
                 'new_reports', c.pending_reports, 'new_safety_flags', c.pending_flags,
                 'open_reports', v_open_r, 'open_safety_flags', v_open_f),
    headers := jsonb_build_object('Content-Type', 'application/json'));

  update public.alert_config
     set last_sent_at = now(), pending_reports = 0, pending_flags = 0
   where id;
  return true;
exception when others then
  raise warning 'alert_flush_pending failed: %', sqlerrm;
  return false;
end;
$$;
revoke all on function public.alert_flush_pending(boolean) from public, anon, authenticated;

create or replace function public.trg_alert_moderation()
returns trigger
language plpgsql security definer set search_path = public, extensions
as $$
begin
  update public.alert_config
     set pending_reports = pending_reports + (case when tg_table_name = 'reports' then 1 else 0 end),
         pending_flags   = pending_flags   + (case when tg_table_name = 'safety_flags' then 1 else 0 end)
   where id and enabled and webhook_url is not null;
  perform public.alert_flush_pending(false);
  return null;
exception when others then
  raise warning 'moderation alert failed: %', sqlerrm;   -- never block a report/flag
  return null;
end;
$$;
revoke all on function public.trg_alert_moderation() from public, anon, authenticated;

drop trigger if exists trg_alert_new_report on public.reports;
create trigger trg_alert_new_report after insert on public.reports
  for each row execute function public.trg_alert_moderation();
drop trigger if exists trg_alert_new_flag on public.safety_flags;
create trigger trg_alert_new_flag after insert on public.safety_flags
  for each row execute function public.trg_alert_moderation();

-- Never reveals the full URL (it is a secret): host only.
create or replace function public.admin_get_alert_config()
returns json
language plpgsql stable security definer set search_path = public
as $$
declare c public.alert_config;
begin
  perform public.assert_admin();
  select * into c from public.alert_config where id;
  return json_build_object(
    'enabled', c.enabled,
    'url_set', c.webhook_url is not null,
    'url_host', substring(c.webhook_url from '^https://([^/:?#]+)'),
    'min_interval_minutes', c.min_interval_minutes,
    'last_sent_at', c.last_sent_at,
    'pending_reports', c.pending_reports,
    'pending_flags', c.pending_flags);
end;
$$;

-- p_webhook_url: null = unchanged. p_clear_url = true removes it. https only.
create or replace function public.admin_set_alert_config(
  p_webhook_url text default null,
  p_enabled boolean default null,
  p_min_interval_minutes int default null,
  p_clear_url boolean default false
) returns void
language plpgsql security definer set search_path = public
as $$
declare v_url text := nullif(btrim(p_webhook_url), '');
begin
  perform public.assert_admin();
  if v_url is not null and (v_url !~* '^https://[^\s/]+' or length(v_url) > 2000) then
    raise exception 'webhook url must be https';
  end if;
  if p_min_interval_minutes is not null and p_min_interval_minutes not between 1 and 1440 then
    raise exception 'interval must be 1..1440 minutes';
  end if;
  update public.alert_config set
    webhook_url          = case when p_clear_url then null else coalesce(v_url, webhook_url) end,
    enabled              = coalesce(p_enabled, enabled),
    min_interval_minutes = coalesce(p_min_interval_minutes, min_interval_minutes),
    updated_at           = now()
  where id;
  -- Audit WITHOUT the URL (it is a secret).
  perform public.log_admin_action('alert_config_set', null, null, null,
    jsonb_build_object('url_changed', v_url is not null or p_clear_url, 'url_cleared', p_clear_url,
                       'enabled', p_enabled, 'min_interval_minutes', p_min_interval_minutes));
end;
$$;

-- Send any pending digest now (also what a pg_cron job should call).
create or replace function public.admin_flush_alerts()
returns boolean
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  perform public.log_admin_action('alert_flush');
  return public.alert_flush_pending(true);
end;
$$;

-- Dashboard badge: open items older than N hours (default 24 = the in-app promise).
create or replace function public.admin_get_unreviewed_summary(p_hours int default 24)
returns json
language plpgsql stable security definer set search_path = public
as $$
declare v_h int := greatest(coalesce(p_hours, 24), 1);
begin
  perform public.assert_admin();
  return json_build_object(
    'hours', v_h,
    'reports_overdue', (select count(*) from public.reports
                         where status = 'open' and created_at < now() - make_interval(hours => v_h)),
    'flags_overdue', (select count(*) from public.safety_flags
                       where status = 'open' and created_at < now() - make_interval(hours => v_h)),
    'oldest_open_report_at', (select min(created_at) from public.reports where status = 'open'),
    'oldest_open_flag_at', (select min(created_at) from public.safety_flags where status = 'open'));
end;
$$;

-- ── 3. Data retention ─────────────────────────────────────────
-- Windows are settings, not constants. Conservative defaults:
--   analytics events        400 days
--   resolved/dismissed reports + their evidence snapshot   365 days after closing
--   handled/dismissed safety flags                         365 days after handling
-- OPEN and 'reviewed' reports and OPEN flags are never purged (keep one open
-- to hold it for a legal request).
create table if not exists public.retention_settings (
  id              boolean primary key default true check (id),
  analytics_days  int not null default 400 check (analytics_days >= 30),
  evidence_days   int not null default 365 check (evidence_days >= 30),
  flags_days      int not null default 365 check (flags_days >= 30),
  last_run_at     timestamptz,
  last_run_result jsonb
);
insert into public.retention_settings (id) values (true) on conflict do nothing;
alter table public.retention_settings enable row level security;
revoke all on public.retention_settings from public, anon, authenticated;

-- When a report was closed (the retention clock starts here, not at creation).
alter table public.reports add column if not exists resolved_at timestamptz;
update public.reports set resolved_at = created_at
 where status in ('resolved', 'dismissed') and resolved_at is null;

create or replace function public.reports_set_resolved_at()
returns trigger language plpgsql as $$
begin
  if new.status in ('resolved', 'dismissed') then
    if tg_op = 'INSERT' or old.status is distinct from new.status then new.resolved_at := now(); end if;
  else
    new.resolved_at := null;
  end if;
  return new;
end;
$$;
revoke all on function public.reports_set_resolved_at() from public, anon, authenticated;
drop trigger if exists trg_reports_resolved_at on public.reports;
create trigger trg_reports_resolved_at before insert or update of status on public.reports
  for each row execute function public.reports_set_resolved_at();

create or replace function public.purge_old_analytics_events(p_days int default null)
returns int
language plpgsql security definer set search_path = public
as $$
declare v_days int; v_n int;
begin
  select coalesce(p_days, analytics_days) into v_days from public.retention_settings where id;
  if v_days is null or v_days < 30 then raise exception 'refusing to purge with a window under 30 days'; end if;
  delete from public.analytics_events where created_at < now() - make_interval(days => v_days);
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.purge_old_analytics_events(int) from public, anon, authenticated;

-- Deleting a report cascades to its report_evidence row.
create or replace function public.purge_resolved_moderation_data()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare s public.retention_settings; v_r int; v_f int;
begin
  select * into s from public.retention_settings where id;
  delete from public.reports
   where status in ('resolved', 'dismissed')
     and coalesce(resolved_at, created_at) < now() - make_interval(days => s.evidence_days);
  get diagnostics v_r = row_count;
  -- evidence whose report row is already gone is impossible (FK cascade), but
  -- stale evidence of closed reports is covered by the delete above.
  delete from public.safety_flags
   where status in ('handled', 'dismissed')
     and coalesce(handled_at, created_at) < now() - make_interval(days => s.flags_days);
  get diagnostics v_f = row_count;
  return jsonb_build_object('reports_deleted', v_r, 'safety_flags_deleted', v_f);
end;
$$;
revoke all on function public.purge_resolved_moderation_data() from public, anon, authenticated;

-- Everything, from the settings. Callable by pg_cron (superuser) or the admin RPC.
create or replace function public.run_retention_purge()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_res jsonb;
begin
  v_res := public.purge_resolved_moderation_data()
        || jsonb_build_object('analytics_events_deleted', public.purge_old_analytics_events(null));
  update public.retention_settings set last_run_at = now(), last_run_result = v_res where id;
  return v_res;
end;
$$;
revoke all on function public.run_retention_purge() from public, anon, authenticated;

create or replace function public.admin_run_retention_purge()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_res jsonb;
begin
  perform public.assert_admin();
  v_res := public.run_retention_purge();
  perform public.log_admin_action('retention_purge', null, null, null, v_res);
  return v_res;
end;
$$;

create or replace function public.admin_get_retention_settings()
returns json
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  return (select row_to_json(r) from public.retention_settings r where id);
end;
$$;

create or replace function public.admin_set_retention_settings(
  p_analytics_days int default null,
  p_evidence_days  int default null,
  p_flags_days     int default null
) returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  update public.retention_settings set
    analytics_days = coalesce(p_analytics_days, analytics_days),
    evidence_days  = coalesce(p_evidence_days, evidence_days),
    flags_days     = coalesce(p_flags_days, flags_days)
  where id;                                      -- CHECKs enforce the 30-day floor
  perform public.log_admin_action('retention_settings_set', null, null, null,
    jsonb_build_object('analytics_days', p_analytics_days, 'evidence_days', p_evidence_days, 'flags_days', p_flags_days));
end;
$$;

-- Admin RPC grants (014's sweep ran before this file; grant explicitly).
do $$
declare f text;
begin
  foreach f in array array[
    'admin_get_alert_config()', 'admin_set_alert_config(text, boolean, int, boolean)',
    'admin_flush_alerts()', 'admin_get_unreviewed_summary(int)',
    'admin_run_retention_purge()', 'admin_get_retention_settings()',
    'admin_set_retention_settings(int, int, int)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ── Optional scheduling (pg_cron; enable the extension first) ──
--   select cron.schedule('penn-pal-retention', '23 3 * * *', $$select public.run_retention_purge()$$);
--   select cron.schedule('penn-pal-alert-flush', '*/5 * * * *', $$select public.alert_flush_pending(false)$$);
-- Set the webhook (as an admin, in the SQL editor impersonating nobody, use the admin RPC from the app,
-- or as the postgres role directly):
--   update public.alert_config set webhook_url = 'https://hooks.slack.com/services/…', enabled = true where id;
