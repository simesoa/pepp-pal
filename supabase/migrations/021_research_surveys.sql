-- ──────────────────────────────────────────────────────────────
-- 021: consented, privacy-preserving research & check-ins
--   1. Consent layer      research_consents (+ append-only research_consent_log),
--                         separate revocable, versioned opt-ins:
--                           analytics (default ON, opt-out; see research_settings)
--                           research  (default OFF, opt-in)
--                         log_event() now respects the analytics consent.
--   2. Surveys/check-ins  surveys (admin-defined, versioned), survey_responses
--                         (user_id for the user's own access, respondent_id =
--                         random pseudonym for analysis), survey_dismissals.
--   3. Admin research     k-anonymous aggregates (k = 10), de-identified dataset
--                         export (consented respondents only, respondent_id only).
--   4. Retention          purge_old_survey_responses().
-- Idempotent; safe to re-run. Requires 002 (assert_admin), 003 (log_event),
-- 008 (pair_reveals), 009 (identity_filter_blocked), 010 (log_admin_action).
-- NEVER put message text, emails or user ids in anything an admin can export.
-- ──────────────────────────────────────────────────────────────

-- ── 0. Constants ──────────────────────────────────────────────
-- Minimum cell size for anything shown/exported to admins. A function (not a
-- setting) so nobody can lower it from the UI. Keep in sync with lib/surveys.ts.
create or replace function public.research_min_cell() returns int
language sql immutable as $$ select 10 $$;

-- Consent text versions. Bump when the wording in lib/policyContent.ts
-- (RESEARCH_DISCLOSURE) changes: the server only accepts a consent that names
-- the CURRENT version, so a stale client can't opt in to old text.
-- Keep in sync with lib/surveys.ts (tests/lib/surveys.test.ts checks this).
create or replace function public.research_current_versions() returns jsonb
language sql immutable as $$ select '{"analytics":"analytics-v1","research":"research-v1"}'::jsonb $$;

-- ── 1. Settings (admin/service only) ──────────────────────────
create table if not exists public.research_settings (
  id                   boolean primary key default true check (id),
  -- true: analytics events are logged until the user opts out (anonymous,
  -- no PII). Set false for opt-in analytics (e.g. if counsel requires it).
  analytics_default_on boolean not null default true,
  responses_days       int not null default 730 check (responses_days >= 30),
  last_purge_at        timestamptz
);
insert into public.research_settings (id) values (true) on conflict do nothing;
alter table public.research_settings enable row level security;
revoke all on public.research_settings from public, anon, authenticated;

-- ── 2. Consent ────────────────────────────────────────────────
create table if not exists public.research_consents (
  user_id           uuid primary key references public.users(id) on delete cascade,
  analytics_consent boolean,                       -- null = never chosen (default applies)
  analytics_version text,
  analytics_at      timestamptz,
  research_consent  boolean not null default false,
  research_version  text,
  research_at       timestamptz,
  updated_at        timestamptz not null default now()
);
alter table public.research_consents enable row level security;
revoke all on public.research_consents from public, anon, authenticated;

create table if not exists public.research_consent_log (
  id         bigserial primary key,
  user_id    uuid not null references public.users(id) on delete cascade,
  kind       text not null check (kind in ('analytics', 'research')),
  granted    boolean not null,
  version    text not null,
  created_at timestamptz not null default now()
);
create index if not exists research_consent_log_user_idx on public.research_consent_log(user_id, created_at desc);
alter table public.research_consent_log enable row level security;
revoke all on public.research_consent_log from public, anon, authenticated;

-- Pseudonym used for analysis. Exists only while research consent is ON; it is
-- deleted on revoke, so re-consenting yields a NEW respondent_id (no re-linking).
create table if not exists public.research_respondents (
  user_id       uuid primary key references public.users(id) on delete cascade,
  respondent_id uuid not null unique default gen_random_uuid(),
  created_at    timestamptz not null default now()
);
alter table public.research_respondents enable row level security;
revoke all on public.research_respondents from public, anon, authenticated;

create or replace function public.analytics_allowed(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select c.analytics_consent from public.research_consents c where c.user_id = p_user),
    (select s.analytics_default_on from public.research_settings s where s.id),
    true)
$$;
revoke all on function public.analytics_allowed(uuid) from public, anon, authenticated;

-- log_event: same signature/behaviour as 003, but a no-op once the user has
-- turned product analytics off.
create or replace function public.log_event(
  p_event      text,
  p_properties jsonb default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.analytics_allowed(auth.uid()) then
    return;
  end if;
  insert into public.analytics_events (user_id, event, properties)
  values (auth.uid(), p_event, p_properties);
exception when others then
  null;
end;
$$;
revoke all on function public.log_event(text, jsonb) from public, anon;
grant execute on function public.log_event(text, jsonb) to authenticated;

create or replace function public.get_my_research_consent()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare c public.research_consents; v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  select * into c from public.research_consents where user_id = v_uid;
  return jsonb_build_object(
    'analytics', public.analytics_allowed(v_uid),
    'analytics_chosen', c.analytics_consent is not null,
    'analytics_version', c.analytics_version,
    'analytics_at', c.analytics_at,
    'research', coalesce(c.research_consent, false),
    'research_version', c.research_version,
    'research_at', c.research_at,
    'current_versions', public.research_current_versions(),
    'survey_responses', (select count(*) from public.survey_responses r where r.user_id = v_uid));
end;
$$;

-- p_delete_data: on REVOKE, also delete what that consent covered
--   analytics -> this user's analytics_events
--   research  -> this user's survey responses
-- Revoking research ALWAYS unlinks existing responses from the research
-- dataset (respondent_id removed) even when they are kept for the user.
create or replace function public.set_my_consent(
  p_kind        text,
  p_granted     boolean,
  p_version     text,
  p_delete_data boolean default false
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if p_kind not in ('analytics', 'research') then raise exception 'invalid consent kind'; end if;
  if p_granted is null then raise exception 'granted required'; end if;
  if p_granted and p_version is distinct from (public.research_current_versions() ->> p_kind) then
    raise exception 'consent version is out of date' using errcode = 'PP409';
  end if;

  insert into public.research_consents (user_id) values (v_uid) on conflict do nothing;

  if p_kind = 'analytics' then
    update public.research_consents
       set analytics_consent = p_granted,
           analytics_version = coalesce(p_version, analytics_version),
           analytics_at = now(), updated_at = now()
     where user_id = v_uid;
    if not p_granted and p_delete_data then
      delete from public.analytics_events where user_id = v_uid;
    end if;
  else
    update public.research_consents
       set research_consent = p_granted,
           research_version = coalesce(p_version, research_version),
           research_at = now(), updated_at = now()
     where user_id = v_uid;
    if p_granted then
      insert into public.research_respondents (user_id) values (v_uid) on conflict do nothing;
    else
      -- unlink first, then drop the pseudonym (re-consent gets a fresh one)
      update public.survey_responses set respondent_id = null where user_id = v_uid;
      delete from public.research_respondents where user_id = v_uid;
      if p_delete_data then
        delete from public.survey_responses where user_id = v_uid;
      end if;
    end if;
  end if;

  insert into public.research_consent_log (user_id, kind, granted, version)
  values (v_uid, p_kind, p_granted, coalesce(p_version, public.research_current_versions() ->> p_kind));
  return public.get_my_research_consent();
end;
$$;

-- ── 3. Surveys ────────────────────────────────────────────────
-- questions: jsonb array of
--   {id, type: 'scale'|'choice'|'text', prompt, required?,
--    scale:  min, max, min_label?, max_label?
--    choice: options: [{value, label}], safety_option?: <value that triggers resources>
--    text:   max_length? (<= 500)}
create table if not exists public.surveys (
  id          uuid primary key default gen_random_uuid(),
  key         text not null check (key ~ '^[a-z0-9_]{3,40}$'),
  version     int  not null check (version >= 1),
  title       text not null check (char_length(title) between 1 and 120),
  kind        text not null default 'checkin' check (kind in ('checkin', 'survey')),
  anchor      text not null default 'match' check (anchor in ('match', 'reveal', 'signup', 'fixed_date')),
  offset_days int  not null default 0 check (offset_days between 0 and 1500),
  due_on      date,                                  -- for anchor = 'fixed_date' (e.g. end of semester)
  window_days int  not null default 21 check (window_days between 1 and 365),
  questions   jsonb not null check (jsonb_typeof(questions) = 'array'),
  active      boolean not null default false,
  created_at  timestamptz not null default now(),
  unique (key, version)
);
alter table public.surveys enable row level security;
revoke all on public.surveys from public, anon, authenticated;

create table if not exists public.survey_responses (
  id            uuid primary key default gen_random_uuid(),
  survey_id     uuid not null references public.surveys(id) on delete cascade,
  user_id       uuid not null references public.users(id) on delete cascade,  -- own access / deletion ONLY
  respondent_id uuid,                               -- pseudonym; null once research consent is revoked
  anchor_ref    text not null,
  answers       jsonb not null default '{}'::jsonb,  -- scale + choice answers
  free_text     jsonb not null default '{}'::jsonb,  -- text answers, kept apart (excluded from exports by default)
  submitted_at  timestamptz not null default now()
);
create unique index if not exists survey_responses_once_idx on public.survey_responses(user_id, survey_id, anchor_ref);
create index if not exists survey_responses_survey_idx on public.survey_responses(survey_id);
alter table public.survey_responses enable row level security;
revoke all on public.survey_responses from public, anon, authenticated;

create table if not exists public.survey_dismissals (
  user_id      uuid not null references public.users(id) on delete cascade,
  survey_key   text not null,
  anchor_ref   text not null,
  dismissed_at timestamptz not null default now(),
  primary key (user_id, survey_key, anchor_ref)
);
alter table public.survey_dismissals enable row level security;
revoke all on public.survey_dismissals from public, anon, authenticated;

-- Question validation shared by admin_save_survey.
create or replace function public.research_validate_questions(p_q jsonb) returns void
language plpgsql immutable as $$
declare q jsonb; ids text[] := '{}'; v_type text;
begin
  if jsonb_typeof(p_q) <> 'array' or jsonb_array_length(p_q) not between 1 and 20 then
    raise exception 'questions must be an array of 1-20 items';
  end if;
  for q in select * from jsonb_array_elements(p_q) loop
    if (q->>'id') is null or (q->>'id') !~ '^[a-z0-9_]{1,40}$' then raise exception 'invalid question id'; end if;
    if (q->>'id') = any (ids) then raise exception 'duplicate question id %', q->>'id'; end if;
    ids := ids || (q->>'id');
    if coalesce(q->>'prompt', '') = '' or char_length(q->>'prompt') > 300 then raise exception 'invalid prompt for %', q->>'id'; end if;
    v_type := q->>'type';
    if v_type = 'scale' then
      if jsonb_typeof(q->'min') <> 'number' or jsonb_typeof(q->'max') <> 'number'
         or (q->>'min')::int >= (q->>'max')::int or (q->>'max')::int - (q->>'min')::int > 10 then
        raise exception 'invalid scale bounds for %', q->>'id';
      end if;
    elsif v_type = 'choice' then
      if jsonb_typeof(q->'options') <> 'array' or jsonb_array_length(q->'options') not between 2 and 12 then
        raise exception 'choice % needs 2-12 options', q->>'id';
      end if;
    elsif v_type = 'text' then
      null;
    else
      raise exception 'invalid question type for %', q->>'id';
    end if;
  end loop;
end;
$$;

-- Due check-in for the caller (at most one). Requires research consent: surveys
-- are research participation. Returns NULL when nothing is due.
create or replace function public.get_my_due_checkin()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare v_uid uuid := auth.uid(); v_row record;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if not coalesce((select research_consent from public.research_consents where user_id = v_uid), false) then
    return null;
  end if;
  select s.id, s.key, s.version, s.title, s.kind, s.questions, a.ref into v_row
    from public.surveys s
    join public.users u on u.id = v_uid
    left join public.pairs p on p.id = u.pair_id
    left join public.pair_reveals r on r.pair_id = u.pair_id and r.user_id = u.id and r.confirmed_at is not null
    cross join lateral (select
        case s.anchor
          when 'match'      then p.created_at
          when 'reveal'     then r.confirmed_at
          when 'signup'     then u.created_at
          when 'fixed_date' then case when s.due_on is not null and u.created_at < s.due_on::timestamptz
                                      then s.due_on::timestamptz end
        end as at,
        case s.anchor
          when 'match' then u.pair_id::text when 'reveal' then u.pair_id::text
          when 'signup' then 'user' when 'fixed_date' then s.due_on::text
        end as ref) a
   where s.active and a.at is not null and a.ref is not null
     and now() >= a.at + make_interval(days => s.offset_days)
     and now() <  a.at + make_interval(days => s.offset_days + s.window_days)
     and not exists (select 1 from public.survey_responses x join public.surveys s2 on s2.id = x.survey_id
                      where x.user_id = v_uid and s2.key = s.key and x.anchor_ref = a.ref)
     and not exists (select 1 from public.survey_dismissals d
                      where d.user_id = v_uid and d.survey_key = s.key and d.anchor_ref = a.ref)
   order by a.at + make_interval(days => s.offset_days)
   limit 1;
  if not found then return null; end if;
  return jsonb_build_object('survey_id', v_row.id, 'key', v_row.key, 'version', v_row.version,
                            'title', v_row.title, 'kind', v_row.kind, 'questions', v_row.questions);
end;
$$;

-- Resolve the anchor_ref the caller is currently due for on a survey (null = not due).
create or replace function public.research_anchor_ref(p_user uuid, p_survey public.surveys)
returns text
language sql stable security definer set search_path = public
as $$
  select case p_survey.anchor
           when 'match' then u.pair_id::text
           when 'reveal' then (select u.pair_id::text from public.pair_reveals r
                                where r.pair_id = u.pair_id and r.user_id = u.id and r.confirmed_at is not null)
           when 'signup' then 'user'
           when 'fixed_date' then p_survey.due_on::text
         end
    from public.users u where u.id = p_user
$$;
revoke all on function public.research_anchor_ref(uuid, public.surveys) from public, anon, authenticated;

create or replace function public.submit_checkin(p_survey_id uuid, p_answers jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  s public.surveys;
  v_ref text; v_resp uuid;
  q jsonb; v jsonb; k text;
  v_ans jsonb := '{}'::jsonb; v_txt jsonb := '{}'::jsonb;
  v_ids text[] := '{}';
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  select * into s from public.surveys where id = p_survey_id and active;
  if not found then raise exception 'survey not available'; end if;
  select respondent_id into v_resp from public.research_respondents where user_id = v_uid;
  if v_resp is null or not coalesce((select research_consent from public.research_consents where user_id = v_uid), false) then
    raise exception 'research consent required' using errcode = 'PP403';
  end if;
  v_ref := public.research_anchor_ref(v_uid, s);
  if v_ref is null then raise exception 'survey not due'; end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then raise exception 'answers must be an object'; end if;

  for q in select * from jsonb_array_elements(s.questions) loop
    v_ids := v_ids || (q->>'id');
    v := p_answers -> (q->>'id');
    if v is null or v = 'null'::jsonb or (jsonb_typeof(v) = 'string' and btrim(v #>> '{}') = '') then
      if coalesce((q->>'required')::boolean, false) then raise exception 'missing answer for %', q->>'id'; end if;
      continue;
    end if;
    case q->>'type'
      when 'scale' then
        if jsonb_typeof(v) <> 'number' or (v #>> '{}') !~ '^-?[0-9]+$'
           or (v #>> '{}')::int < (q->>'min')::int or (v #>> '{}')::int > (q->>'max')::int then
          raise exception 'invalid answer for %', q->>'id';
        end if;
        v_ans := v_ans || jsonb_build_object(q->>'id', v);
      when 'choice' then
        if jsonb_typeof(v) <> 'string' or not exists (
             select 1 from jsonb_array_elements(q->'options') o where o->>'value' = v #>> '{}') then
          raise exception 'invalid answer for %', q->>'id';
        end if;
        v_ans := v_ans || jsonb_build_object(q->>'id', v);
      else  -- text
        if jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') > least(coalesce((q->>'max_length')::int, 500), 500) then
          raise exception 'invalid answer for %', q->>'id';
        end if;
        -- Free text must not carry personal info (emails/phones/handles): reject, don't store.
        if public.identity_filter_blocked(v #>> '{}')
           or (v #>> '{}') ~* '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}' then
          raise exception 'free text must not include personal information' using errcode = 'PP422';
        end if;
        v_txt := v_txt || jsonb_build_object(q->>'id', v);
    end case;
  end loop;
  for k in select jsonb_object_keys(p_answers) loop
    if not (k = any (v_ids)) then raise exception 'unknown question %', k; end if;
  end loop;

  begin
    insert into public.survey_responses (survey_id, user_id, respondent_id, anchor_ref, answers, free_text)
    values (s.id, v_uid, v_resp, v_ref, v_ans, v_txt);
  exception when unique_violation then
    raise exception 'already submitted' using errcode = 'PP409';
  end;
end;
$$;

create or replace function public.dismiss_checkin(p_survey_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_uid uuid := auth.uid(); s public.surveys; v_ref text;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  select * into s from public.surveys where id = p_survey_id;
  if not found then return; end if;
  v_ref := public.research_anchor_ref(v_uid, s);
  if v_ref is null then return; end if;
  insert into public.survey_dismissals (user_id, survey_key, anchor_ref)
  values (v_uid, s.key, v_ref) on conflict do nothing;
end;
$$;

-- The caller's own responses (own access; no pseudonym, no other users).
create or replace function public.get_my_survey_responses()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('survey', s.title, 'submitted_at', r.submitted_at,
                                        'answers', r.answers, 'free_text', r.free_text)
                     order by r.submitted_at desc)
      from public.survey_responses r join public.surveys s on s.id = r.survey_id
     where r.user_id = v_uid), '[]'::jsonb);
end;
$$;

create or replace function public.delete_my_survey_responses()
returns int
language plpgsql security definer set search_path = public
as $$
declare v_n int;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  delete from public.survey_responses where user_id = auth.uid();
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- ── 4. k-anonymity helpers ────────────────────────────────────
-- {label: count} -> {label: count|null}. Cells < k are suppressed; if exactly
-- one cell is suppressed the smallest remaining cell is suppressed too, so the
-- hidden value can't be recovered as (total - sum of shown).
create or replace function public.research_suppress_counts(p_counts jsonb, p_k int)
returns jsonb
language plpgsql immutable as $$
declare r record; v_out jsonb := '{}'::jsonb; v_supp int := 0; v_min_key text; v_min int;
begin
  for r in select key, value::int as c from jsonb_each_text(p_counts) loop
    if r.c < p_k then
      v_out := v_out || jsonb_build_object(r.key, null); v_supp := v_supp + 1;
    else
      v_out := v_out || jsonb_build_object(r.key, r.c);
      if v_min is null or r.c < v_min then v_min := r.c; v_min_key := r.key; end if;
    end if;
  end loop;
  if v_supp = 1 and v_min_key is not null then
    v_out := v_out || jsonb_build_object(v_min_key, null);
  end if;
  return v_out;
end;
$$;

-- Aggregate rows (one per survey version x group x question x option).
-- p_group_by: 'none' | 'grad_year' | 'school'. Groups below k are dropped (and,
-- if exactly one is dropped, the smallest kept group too). Only respondents with
-- ACTIVE research consent are included (respondent_id is null otherwise).
-- Text questions are never aggregated.
create or replace function public.admin_research_aggregate(p_survey_key text, p_group_by text default 'none')
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_k int := public.research_min_cell();
  v_out jsonb := '[]'::jsonb;
  sv record; g record; q jsonb; o jsonb;
  v_grp_expr text; v_groups jsonb; v_dropped int; v_min_n int; v_min_g text;
  v_counts jsonb; v_supp jsonb; v_n_ans int; v_mean numeric; i int; lbl text;
begin
  perform public.assert_admin();
  if p_group_by not in ('none', 'grad_year', 'school') then raise exception 'invalid group_by'; end if;

  for sv in select * from public.surveys where key = p_survey_key order by version loop
    -- eligible groups for this version
    v_groups := '{}'::jsonb; v_dropped := 0; v_min_n := null; v_min_g := null;
    for g in
      select case p_group_by when 'grad_year' then u.grad_year::text
                             when 'school' then coalesce(u.school_domain, 'unknown')
                             else 'all' end as grp,
             count(distinct r.respondent_id)::int as n
        from public.survey_responses r join public.users u on u.id = r.user_id
       where r.survey_id = sv.id and r.respondent_id is not null
       group by 1
    loop
      if g.n < v_k then v_dropped := v_dropped + 1;
      else
        v_groups := v_groups || jsonb_build_object(g.grp, g.n);
        if v_min_n is null or g.n < v_min_n then v_min_n := g.n; v_min_g := g.grp; end if;
      end if;
    end loop;
    if v_dropped = 1 and p_group_by <> 'none' and v_min_g is not null then
      v_groups := v_groups - v_min_g;           -- complementary suppression
    end if;

    for g in select key as grp, value::int as n from jsonb_each_text(v_groups) loop
      for q in select * from jsonb_array_elements(sv.questions) loop
        continue when q->>'type' = 'text';
        v_counts := '{}'::jsonb;
        if q->>'type' = 'scale' then
          for i in (q->>'min')::int .. (q->>'max')::int loop v_counts := v_counts || jsonb_build_object(i::text, 0); end loop;
        else
          for o in select * from jsonb_array_elements(q->'options') loop
            v_counts := v_counts || jsonb_build_object(o->>'value', 0);
          end loop;
        end if;
        select coalesce(jsonb_object_agg(a.ans, a.c), '{}'::jsonb) into v_counts from (
          select k.key as ans, coalesce(x.c, 0) as c
            from jsonb_each(v_counts) k
            left join (
              select r.answers ->> (q->>'id') as ans, count(*)::int as c
                from public.survey_responses r join public.users u on u.id = r.user_id
               where r.survey_id = sv.id and r.respondent_id is not null
                 and (case p_group_by when 'grad_year' then u.grad_year::text
                                      when 'school' then coalesce(u.school_domain, 'unknown')
                                      else 'all' end) = g.grp
                 and r.answers ? (q->>'id')
               group by 1) x on x.ans = k.key) a;
        select coalesce(sum(value::int), 0) into v_n_ans from jsonb_each_text(v_counts);
        v_mean := null;
        if q->>'type' = 'scale' and v_n_ans >= v_k then
          select sum(key::numeric * value::int) / nullif(sum(value::int), 0) into v_mean from jsonb_each_text(v_counts);
        end if;
        v_supp := public.research_suppress_counts(v_counts, v_k);
        for lbl in select key from jsonb_each(v_supp) order by key loop
          v_out := v_out || jsonb_build_array(jsonb_build_object(
            'survey_key', sv.key, 'survey_version', sv.version,
            'group_by', p_group_by, 'group', g.grp, 'n_respondents', g.n,
            'question_id', q->>'id', 'question_type', q->>'type',
            'option', lbl, 'count', v_supp -> lbl,
            'n_answered', case when v_n_ans >= v_k then v_n_ans end,
            'mean', case when v_mean is not null then round(v_mean, 2) end));
        end loop;
      end loop;
    end loop;
  end loop;
  perform public.log_admin_action('research_aggregate', null, null, null,
    jsonb_build_object('survey_key', p_survey_key, 'group_by', p_group_by));
  return v_out;
end;
$$;

-- De-identified response dataset (long format: one row per answer).
--   * consented respondents only (respondent_id not null), pseudonym only:
--     no user id, email, pair id; submitted date only (no time);
--   * free text excluded unless p_include_free_text (admin accepts the
--     residual re-identification risk; logged);
--   * a survey with fewer than k respondents is omitted entirely;
--   * grad_year / school_domain are generalised away to NULL unless their
--     cell has >= k respondents (school first, then year within school).
create or replace function public.admin_research_export_dataset(
  p_survey_key        text default null,
  p_include_free_text boolean default false
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_k int := public.research_min_cell(); v_out jsonb;
begin
  perform public.assert_admin();
  with base as (
    select r.respondent_id, r.survey_id, s.key, s.version, s.questions, r.answers, r.free_text,
           r.submitted_at::date as submitted_date, u.grad_year, u.school_domain
      from public.survey_responses r
      join public.surveys s on s.id = r.survey_id
      join public.users u on u.id = r.user_id
     where r.respondent_id is not null and (p_survey_key is null or s.key = p_survey_key)
  ), ok_surveys as (
    select survey_id from base group by survey_id having count(distinct respondent_id) >= v_k
  ), b1 as (
    select b.*, (count(*) over (partition by b.school_domain)) >= v_k as school_ok
      from base b where b.survey_id in (select survey_id from ok_surveys)
  ), b2 as (
    select b1.*, case when school_ok then school_domain end as school_g
      from b1
  ), b3 as (
    select b2.*, (count(*) over (partition by b2.school_g, b2.grad_year)) >= v_k as year_ok from b2
  ), rows_ as (
    select b3.respondent_id, b3.key, b3.version, b3.submitted_date,
           case when year_ok then grad_year end as grad_year,
           school_g as school_domain,
           a.key as question_id, a.value as value
      from b3, lateral jsonb_each_text(b3.answers) a
    union all
    select b3.respondent_id, b3.key, b3.version, b3.submitted_date,
           case when year_ok then grad_year end, school_g, f.key, f.value
      from b3, lateral jsonb_each_text(b3.free_text) f
     where p_include_free_text
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'respondent_id', respondent_id, 'survey_key', key, 'survey_version', version,
           'submitted_date', submitted_date, 'grad_year', grad_year, 'school_domain', school_domain,
           'question_id', question_id, 'value', value)
         order by respondent_id, key, version, question_id), '[]'::jsonb)
    into v_out from rows_;
  perform public.log_admin_action('research_export_dataset', null, null, null,
    jsonb_build_object('survey_key', p_survey_key, 'free_text', p_include_free_text, 'rows', jsonb_array_length(v_out)));
  return v_out;
end;
$$;

-- Overview for the dashboard. Counts below k are returned as null.
create or replace function public.admin_research_overview()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare v_k int := public.research_min_cell(); v_n int;
begin
  perform public.assert_admin();
  select count(*) into v_n from public.research_respondents;
  return jsonb_build_object(
    'k', v_k,
    'consented_respondents', case when v_n >= v_k then v_n end,
    'surveys', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', s.id, 'key', s.key, 'version', s.version, 'title', s.title, 'kind', s.kind,
               'anchor', s.anchor, 'offset_days', s.offset_days, 'due_on', s.due_on, 'active', s.active,
               'questions', jsonb_array_length(s.questions),
               'responses', (select case when c >= v_k then c end from
                               (select count(*)::int as c from public.survey_responses r
                                 where r.survey_id = s.id and r.respondent_id is not null) x))
             order by s.key, s.version) from public.surveys s), '[]'::jsonb));
end;
$$;

-- Creates a NEW version of a survey key (the previous versions are deactivated
-- but keep their responses). Responses always reference the exact version answered.
create or replace function public.admin_save_survey(
  p_key text, p_title text, p_questions jsonb,
  p_kind text default 'checkin', p_anchor text default 'match',
  p_offset_days int default 0, p_due_on date default null,
  p_window_days int default 21, p_active boolean default false
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_ver int; v_id uuid;
begin
  perform public.assert_admin();
  perform public.research_validate_questions(p_questions);
  if p_anchor = 'fixed_date' and p_due_on is null then raise exception 'fixed_date needs due_on'; end if;
  select coalesce(max(version), 0) + 1 into v_ver from public.surveys where key = p_key;
  if p_active then update public.surveys set active = false where key = p_key; end if;
  insert into public.surveys (key, version, title, kind, anchor, offset_days, due_on, window_days, questions, active)
  values (p_key, v_ver, p_title, p_kind, p_anchor, p_offset_days, p_due_on, p_window_days, p_questions, p_active)
  returning id into v_id;
  perform public.log_admin_action('survey_saved', null, null, null,
    jsonb_build_object('key', p_key, 'version', v_ver, 'active', p_active));
  return v_id;
end;
$$;

create or replace function public.admin_set_survey_active(p_survey_id uuid, p_active boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare s public.surveys;
begin
  perform public.assert_admin();
  select * into s from public.surveys where id = p_survey_id;
  if not found then raise exception 'survey not found'; end if;
  if p_active then update public.surveys set active = false where key = s.key and id <> s.id; end if;
  update public.surveys set active = coalesce(p_active, false) where id = s.id;
  perform public.log_admin_action('survey_active_set', null, null, null,
    jsonb_build_object('key', s.key, 'version', s.version, 'active', p_active));
end;
$$;

-- ── 5. Retention ──────────────────────────────────────────────
-- Not folded into 015's run_retention_purge() so parallel migrations can't clash.
-- Schedule with pg_cron next to it:
--   select cron.schedule('penn-pal-survey-purge', '41 3 * * *', $$select public.purge_old_survey_responses()$$);
create or replace function public.purge_old_survey_responses()
returns int
language plpgsql security definer set search_path = public
as $$
declare v_days int; v_n int;
begin
  select responses_days into v_days from public.research_settings where id;
  if v_days is null or v_days < 30 then raise exception 'refusing to purge with a window under 30 days'; end if;
  delete from public.survey_responses where submitted_at < now() - make_interval(days => v_days);
  get diagnostics v_n = row_count;
  update public.research_settings set last_purge_at = now() where id;
  return v_n;
end;
$$;

create or replace function public.admin_run_survey_purge()
returns int
language plpgsql security definer set search_path = public
as $$
declare v_n int;
begin
  perform public.assert_admin();
  v_n := public.purge_old_survey_responses();
  perform public.log_admin_action('survey_purge', null, null, null, jsonb_build_object('deleted', v_n));
  return v_n;
end;
$$;

-- ── 6. Seed check-ins (inactive until an admin turns them on) ─
-- Wording is custom (NOT a licensed scale); see docs/research-data.md.
insert into public.surveys (key, version, title, kind, anchor, offset_days, window_days, questions, active) values
 ('checkin_2w', 1, 'Two-week check-in', 'checkin', 'match', 14, 21, $q$[
   {"id":"lonely","type":"scale","prompt":"In the past week, how often did you feel lonely?","min":1,"max":5,"min_label":"Never","max_label":"Very often","required":true},
   {"id":"connected","type":"scale","prompt":"I felt connected to other people at my school.","min":1,"max":5,"min_label":"Not at all","max_label":"Very much","required":true},
   {"id":"someone_to_talk","type":"scale","prompt":"I had someone to talk to when I needed to.","min":1,"max":5,"min_label":"Not at all","max_label":"Very much","required":true},
   {"id":"pal_helped","type":"choice","prompt":"Has your Pal helped you feel less alone?","options":[{"value":"a_lot","label":"Yes, a lot"},{"value":"a_little","label":"A little"},{"value":"not_really","label":"Not really"},{"value":"unsure","label":"Not sure yet"}],"required":true},
   {"id":"talk_to_someone","type":"choice","prompt":"Would you like to talk to someone?","safety_option":"yes","options":[{"value":"yes","label":"Yes, show me resources"},{"value":"no","label":"No, I'm okay"},{"value":"skip","label":"Prefer not to say"}]}
 ]$q$::jsonb, false),
 ('checkin_8w', 1, 'Eight-week check-in', 'checkin', 'match', 56, 21, $q$[
   {"id":"lonely","type":"scale","prompt":"In the past week, how often did you feel lonely?","min":1,"max":5,"min_label":"Never","max_label":"Very often","required":true},
   {"id":"connected","type":"scale","prompt":"I felt connected to other people at my school.","min":1,"max":5,"min_label":"Not at all","max_label":"Very much","required":true},
   {"id":"someone_to_talk","type":"scale","prompt":"I had someone to talk to when I needed to.","min":1,"max":5,"min_label":"Not at all","max_label":"Very much","required":true},
   {"id":"nps","type":"scale","prompt":"How likely are you to recommend Penn Pal to a friend?","min":0,"max":10,"min_label":"Not likely","max_label":"Very likely","required":true},
   {"id":"talk_to_someone","type":"choice","prompt":"Would you like to talk to someone?","safety_option":"yes","options":[{"value":"yes","label":"Yes, show me resources"},{"value":"no","label":"No, I'm okay"},{"value":"skip","label":"Prefer not to say"}]},
   {"id":"comment","type":"text","prompt":"Anything else you'd like to tell us? (Please don't include personal information such as names, emails or phone numbers.)","max_length":500}
 ]$q$::jsonb, false),
 ('checkin_post_reveal', 1, 'After the reveal', 'checkin', 'reveal', 3, 30, $q$[
   {"id":"pal_helped","type":"choice","prompt":"Did your Pal help you feel less alone?","options":[{"value":"a_lot","label":"Yes, a lot"},{"value":"a_little","label":"A little"},{"value":"not_really","label":"Not really"},{"value":"unsure","label":"Not sure"}],"required":true},
   {"id":"nps","type":"scale","prompt":"How likely are you to recommend Penn Pal to a friend?","min":0,"max":10,"min_label":"Not likely","max_label":"Very likely","required":true},
   {"id":"talk_to_someone","type":"choice","prompt":"Would you like to talk to someone?","safety_option":"yes","options":[{"value":"yes","label":"Yes, show me resources"},{"value":"no","label":"No, I'm okay"},{"value":"skip","label":"Prefer not to say"}]}
 ]$q$::jsonb, false)
on conflict (key, version) do nothing;
-- End-of-semester check-in: create with admin_save_survey(..., p_anchor => 'fixed_date', p_due_on => <date>).

-- ── 7. Grants ─────────────────────────────────────────────────
-- 014's sweep ran before this file and default privileges deny EXECUTE, so grant
-- explicitly: client RPCs and admin RPCs -> authenticated; internals get nothing.
do $$
declare f text;
begin
  foreach f in array array[
    'get_my_research_consent()', 'set_my_consent(text, boolean, text, boolean)',
    'get_my_due_checkin()', 'submit_checkin(uuid, jsonb)', 'dismiss_checkin(uuid)',
    'get_my_survey_responses()', 'delete_my_survey_responses()',
    'admin_research_aggregate(text, text)', 'admin_research_export_dataset(text, boolean)',
    'admin_research_overview()', 'admin_save_survey(text, text, jsonb, text, text, int, date, int, boolean)',
    'admin_set_survey_active(uuid, boolean)', 'admin_run_survey_purge()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array[
    'research_min_cell()', 'research_current_versions()', 'research_validate_questions(jsonb)',
    'research_suppress_counts(jsonb, int)', 'purge_old_survey_responses()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;
