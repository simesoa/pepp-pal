-- ============================================================
-- Penn Pal – Migration 023: campus resources + "I'm worried about my Pal"
-- Run AFTER 001–015. Idempotent.
--
--  A. school_resources   per-school support contacts (admin-managed) plus a
--                        global default set (school_domain IS NULL) of real,
--                        public national resources. get_my_resources() resolves
--                        the CALLER's school from their own users.school_domain
--                        server-side; the school is never sent to a partner.
--                        Admin RPCs (audit-logged) + CSV import.
--  B. care_alerts        a user privately tells Penn Pal their partner seems to
--                        be struggling. Rate limited. Admins see pair id only
--                        (never reporter/partner identity). Partner is never
--                        told. Status workflow open -> in_progress -> resolved
--                        / dismissed.
--
-- School rows are intentionally NOT seeded: admins add real campus contacts
-- (admin screen, or CSV: see admin_import_resources_csv below).
-- ============================================================

-- ── A. school_resources ───────────────────────────────────────
create table if not exists public.school_resources (
  id            uuid primary key default gen_random_uuid(),
  school_domain text,                      -- null = global default
  kind          text not null check (kind in
                  ('counseling','crisis_line','campus_police','health_services','title_ix','ombuds','other')),
  name          text not null check (char_length(btrim(name)) between 1 and 120),
  phone         text check (phone is null or phone ~ '^[0-9+()\-\. ]{3,24}$'),
  text_number   text check (text_number is null or text_number ~ '^[0-9]{3,12}$'),
  text_keyword  text check (text_keyword is null or char_length(text_keyword) between 1 and 40),
  url           text check (url is null or (url ~* '^https://[^\s/]+' and char_length(url) <= 500)),
  hours         text check (hours is null or char_length(hours) <= 200),
  notes         text check (notes is null or char_length(notes) <= 500),
  sort_order    int  not null default 100,
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (school_domain is null or school_domain = lower(btrim(school_domain))),
  check (phone is not null or text_number is not null or url is not null)
);
create unique index if not exists school_resources_unique_idx
  on public.school_resources (coalesce(school_domain, ''), kind, lower(name));
create index if not exists school_resources_school_idx on public.school_resources (school_domain);
alter table public.school_resources enable row level security;        -- no policies: RPC only
revoke all on public.school_resources from public, anon, authenticated;

-- Global defaults: real, public national resources only.
insert into public.school_resources (school_domain, kind, name, phone, text_number, text_keyword, url, hours, notes, sort_order) values
  (null, 'crisis_line', '988 Suicide & Crisis Lifeline',      '988',            '988',    null,    'https://988lifeline.org',            '24/7', 'Call or text 988 (US). Free and confidential.', 10),
  (null, 'crisis_line', 'Crisis Text Line',                   null,             '741741', 'HOME',  'https://www.crisistextline.org',     '24/7', 'Text HOME to 741741 (US).', 20),
  (null, 'crisis_line', 'The Trevor Project',                 '866-488-7386',   '678678', 'START', 'https://www.thetrevorproject.org',   '24/7', 'Support for LGBTQ+ young people.', 30),
  (null, 'crisis_line', 'SAMHSA National Helpline',           '800-662-4357',   null,     null,    'https://www.samhsa.gov/find-help/national-helpline', '24/7', 'Free treatment referral and information.', 40),
  (null, 'other',       'RAINN National Sexual Assault Hotline', '800-656-4673', null,    null,    'https://www.rainn.org',              '24/7', 'Free and confidential support.', 50),
  (null, 'other',       'Emergency services',                 '911',            null,     null,    null,                                 '24/7', 'If someone is in immediate danger, call 911 (US).', 5)
on conflict do nothing;

-- Caller's resources: their school's rows first, then the global defaults.
-- Returns NO school identifier to the client beyond what the admin typed in the
-- row itself (which is the caller's own school).
create or replace function public.get_my_resources()
returns json
language plpgsql stable security definer set search_path = public
as $$
declare v_school text;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  select school_domain into v_school from public.users where id = auth.uid();
  return coalesce((
    select json_agg(json_build_object(
             'id', r.id, 'scope', case when r.school_domain is null then 'global' else 'school' end,
             'kind', r.kind, 'name', r.name, 'phone', r.phone, 'text_number', r.text_number,
             'text_keyword', r.text_keyword, 'url', r.url, 'hours', r.hours, 'notes', r.notes)
           order by (r.school_domain is null),
                    case r.kind when 'counseling' then 1 when 'crisis_line' then 2 when 'health_services' then 3
                                when 'campus_police' then 4 when 'title_ix' then 5 when 'ombuds' then 6 else 7 end,
                    r.sort_order, r.name)
      from public.school_resources r
     where r.active and (r.school_domain is null or (v_school is not null and r.school_domain = v_school))
  ), '[]'::json);
end;
$$;

create or replace function public.admin_list_resources()
returns json
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  return coalesce((select json_agg(to_json(r) order by (r.school_domain is null), r.school_domain, r.sort_order, r.name)
                     from public.school_resources r), '[]'::json);
end;
$$;

-- p_id null = create, else update. Returns the row id.
create or replace function public.admin_upsert_resource(
  p_id uuid, p_school_domain text, p_kind text, p_name text,
  p_phone text default null, p_text_number text default null, p_text_keyword text default null,
  p_url text default null, p_hours text default null, p_notes text default null,
  p_sort_order int default 100, p_active boolean default true
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_domain text := nullif(lower(btrim(coalesce(p_school_domain, ''))), '');
  v_id uuid := p_id;
begin
  perform public.assert_admin();
  if p_id is null then
    insert into public.school_resources(school_domain, kind, name, phone, text_number, text_keyword, url, hours, notes, sort_order, active)
    values (v_domain, p_kind, btrim(p_name), nullif(btrim(p_phone),''), nullif(btrim(p_text_number),''), nullif(btrim(p_text_keyword),''),
            nullif(btrim(p_url),''), nullif(btrim(p_hours),''), nullif(btrim(p_notes),''), coalesce(p_sort_order, 100), coalesce(p_active, true))
    returning id into v_id;
  else
    update public.school_resources set
      school_domain = v_domain, kind = p_kind, name = btrim(p_name),
      phone = nullif(btrim(p_phone),''), text_number = nullif(btrim(p_text_number),''),
      text_keyword = nullif(btrim(p_text_keyword),''), url = nullif(btrim(p_url),''),
      hours = nullif(btrim(p_hours),''), notes = nullif(btrim(p_notes),''),
      sort_order = coalesce(p_sort_order, 100), active = coalesce(p_active, true), updated_at = now()
     where id = p_id;
    if not found then raise exception 'resource not found' using errcode = 'P0002'; end if;
  end if;
  perform public.log_admin_action(case when p_id is null then 'resource_create' else 'resource_update' end,
    null, null, null, jsonb_build_object('resource_id', v_id, 'school_domain', v_domain, 'kind', p_kind, 'name', btrim(p_name)));
  return v_id;
end;
$$;

create or replace function public.admin_delete_resource(p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare v public.school_resources;
begin
  perform public.assert_admin();
  delete from public.school_resources where id = p_id returning * into v;
  if not found then raise exception 'resource not found' using errcode = 'P0002'; end if;
  perform public.log_admin_action('resource_delete', null, null, null,
    jsonb_build_object('resource_id', p_id, 'school_domain', v.school_domain, 'kind', v.kind, 'name', v.name));
end;
$$;

-- CSV import. Header row required, columns (any order, extras ignored):
--   school_domain,kind,name,phone,text_number,text_keyword,url,hours,notes
-- Fields containing commas/quotes use "double quotes" ("" for a literal quote);
-- fields cannot span lines. Max 500 data rows. Existing (school_domain, kind,
-- name) rows are updated; others inserted. All-or-nothing: the first bad row
-- aborts the whole import with 'row N: <reason>'.
create or replace function public.admin_import_resources_csv(p_csv text)
returns int
language plpgsql security definer set search_path = public
as $$
declare
  v_lines text[];
  v_hdr text[];
  v_row text[];
  v_n int := 0;
  v_i int;
  v_line text;
  v_domain text; v_kind text; v_name text;
  idx_domain int; idx_kind int; idx_name int; idx_phone int; idx_tnum int; idx_tkey int; idx_url int; idx_hours int; idx_notes int;

begin
  perform public.assert_admin();
  if p_csv is null or char_length(p_csv) > 200000 then raise exception 'csv missing or too large'; end if;
  v_lines := array(select l from regexp_split_to_table(p_csv, E'\r?\n') as l where btrim(l) <> '');
  if coalesce(array_length(v_lines, 1), 0) < 2 then raise exception 'csv needs a header and at least one row'; end if;
  if array_length(v_lines, 1) > 501 then raise exception 'too many rows (max 500)'; end if;

  v_hdr := public._csv_split_line(v_lines[1]);
  idx_domain := array_position(v_hdr, 'school_domain'); idx_kind := array_position(v_hdr, 'kind');
  idx_name := array_position(v_hdr, 'name'); idx_phone := array_position(v_hdr, 'phone');
  idx_tnum := array_position(v_hdr, 'text_number'); idx_tkey := array_position(v_hdr, 'text_keyword');
  idx_url := array_position(v_hdr, 'url'); idx_hours := array_position(v_hdr, 'hours'); idx_notes := array_position(v_hdr, 'notes');
  if idx_kind is null or idx_name is null then raise exception 'header must include kind and name'; end if;

  for v_i in 2 .. array_length(v_lines, 1) loop
    v_line := v_lines[v_i];
    v_row := public._csv_split_line(v_line);
    v_domain := case when idx_domain is null then null else nullif(lower(btrim(v_row[idx_domain])), '') end;
    v_kind := lower(btrim(v_row[idx_kind])); v_name := btrim(v_row[idx_name]);
    begin
      update public.school_resources set
        phone = nullif(btrim(v_row[idx_phone]), ''), text_number = nullif(btrim(v_row[idx_tnum]), ''),
        text_keyword = nullif(btrim(v_row[idx_tkey]), ''), url = nullif(btrim(v_row[idx_url]), ''),
        hours = nullif(btrim(v_row[idx_hours]), ''), notes = nullif(btrim(v_row[idx_notes]), ''), updated_at = now()
       where coalesce(school_domain, '') = coalesce(v_domain, '') and kind = v_kind and lower(name) = lower(v_name);
      if not found then
        insert into public.school_resources(school_domain, kind, name, phone, text_number, text_keyword, url, hours, notes)
        values (v_domain, v_kind, v_name, nullif(btrim(v_row[idx_phone]), ''), nullif(btrim(v_row[idx_tnum]), ''),
                nullif(btrim(v_row[idx_tkey]), ''), nullif(btrim(v_row[idx_url]), ''),
                nullif(btrim(v_row[idx_hours]), ''), nullif(btrim(v_row[idx_notes]), ''));
      end if;
    exception when others then
      raise exception 'row %: %', v_i - 1, sqlerrm using errcode = 'P0001';
    end;
    v_n := v_n + 1;
  end loop;
  perform public.log_admin_action('resource_import', null, null, null, jsonb_build_object('rows', v_n));
  return v_n;
end;
$$;

-- Internal: split one CSV line into fields (quotes supported, no multi-line).
create or replace function public._csv_split_line(p_line text)
returns text[]
language plpgsql immutable set search_path = public
as $$
declare
  v_out text[] := '{}'; v_f text := ''; v_q boolean := false; v_c text; v_i int := 1; v_len int := char_length(p_line);
begin
  while v_i <= v_len loop
    v_c := substr(p_line, v_i, 1);
    if v_q then
      if v_c = '"' then
        if substr(p_line, v_i + 1, 1) = '"' then v_f := v_f || '"'; v_i := v_i + 1;
        else v_q := false; end if;
      else v_f := v_f || v_c; end if;
    elsif v_c = '"' then v_q := true;
    elsif v_c = ',' then v_out := v_out || v_f; v_f := '';
    else v_f := v_f || v_c; end if;
    v_i := v_i + 1;
  end loop;
  return v_out || v_f;
end;
$$;
revoke all on function public._csv_split_line(text) from public, anon, authenticated;

-- ── B. care_alerts ────────────────────────────────────────────
create table if not exists public.care_alerts (
  id          uuid primary key default gen_random_uuid(),
  pair_id     uuid not null references public.pairs(id) on delete cascade,
  reporter_id uuid references public.users(id) on delete set null,   -- internal; never returned by admin RPCs
  concern     text not null check (concern in ('low_mood','distress','withdrawn','mentioned_harm','other')),
  status      text not null default 'open' check (status in ('open','in_progress','resolved','dismissed')),
  admin_note  text check (admin_note is null or char_length(admin_note) <= 1000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists care_alerts_status_idx on public.care_alerts (status, created_at desc);
alter table public.care_alerts enable row level security;             -- no policies: RPC only
revoke all on public.care_alerts from public, anon, authenticated;

-- Caller must be a member of the pair. Never notifies the partner. Rate limited
-- (PP429): 3/hour, 6/day. Free text is deliberately not collected, so a care
-- alert cannot carry identifying details.
create or replace function public.submit_care_alert(p_pair_id uuid, p_concern text default 'other')
returns void
language plpgsql security definer set search_path = public
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if p_concern is null or p_concern not in ('low_mood','distress','withdrawn','mentioned_harm','other') then
    raise exception 'invalid concern';
  end if;
  if not exists (select 1 from public.pairs where id = p_pair_id and (user1_id = v_uid or user2_id = v_uid)) then
    raise exception 'Not a member of this pair';
  end if;
  perform public.enforce_rate_limit(v_uid, 'care_alert', 3, interval '1 hour', 6, interval '1 day');
  insert into public.care_alerts(pair_id, reporter_id, concern) values (p_pair_id, v_uid, p_concern);
end;
$$;

-- Admin view: pair id + concern + status only. No user ids, emails or schools.
create or replace function public.admin_list_care_alerts(p_status text default null)
returns json
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  return coalesce((
    select json_agg(json_build_object('id', a.id, 'pair_id', a.pair_id, 'concern', a.concern, 'status', a.status,
             'admin_note', a.admin_note, 'created_at', a.created_at, 'resolved_at', a.resolved_at)
           order by (a.status in ('open','in_progress')) desc, a.created_at desc)
      from public.care_alerts a where p_status is null or a.status = p_status), '[]'::json);
end;
$$;

create or replace function public.admin_set_care_alert_status(p_id uuid, p_status text, p_note text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_pair uuid;
begin
  perform public.assert_admin();
  if p_status not in ('open','in_progress','resolved','dismissed') then raise exception 'invalid status'; end if;
  update public.care_alerts set status = p_status, admin_note = coalesce(nullif(btrim(p_note), ''), admin_note),
         updated_at = now(), resolved_at = case when p_status in ('resolved','dismissed') then now() else null end
   where id = p_id returning pair_id into v_pair;
  if not found then raise exception 'care alert not found' using errcode = 'P0002'; end if;
  perform public.log_admin_action('care_alert_' || p_status, null, v_pair, null, jsonb_build_object('care_alert_id', p_id));
end;
$$;

-- ── Grants (014 conventions) ──────────────────────────────────
do $$
declare f text;
begin
  foreach f in array array[
    'get_my_resources()', 'submit_care_alert(uuid, text)',
    'admin_list_resources()', 'admin_upsert_resource(uuid, text, text, text, text, text, text, text, text, text, int, boolean)',
    'admin_delete_resource(uuid)', 'admin_import_resources_csv(text)',
    'admin_list_care_alerts(text)', 'admin_set_care_alert_status(uuid, text, text)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
