-- Regression tests for migration 021_research_surveys.sql
select t.suite('research');
select t.reset();
-- 11 pairs (users 1-22): 2027 x10, 2028 x10, 2029 x2; users 23/24 never consent.
do $$
declare i int;
begin
  for i in 1..11 loop
    perform t.pair(2*i-1, 2*i, case when i <= 5 then 2027 when i <= 10 then 2028 else 2029 end);
  end loop;
  perform t.pair(23, 24, 2027);
end $$;
select t.as_super();
update public.pairs set created_at = now() - interval '20 days';
update public.users set school_domain = 'test.edu';
select t.waiting(30); select t.make_admin(30);

-- 1. Defaults / privileges --------------------------------------------------------------------------
select t.as_user(1);
select t.ok('research consent defaults OFF', (public.get_my_research_consent()->>'research')::boolean = false);
select t.ok('analytics defaults ON (opt-out), unchosen', (public.get_my_research_consent()->>'analytics')::boolean and not (public.get_my_research_consent()->>'analytics_chosen')::boolean);
select t.ok('no check-in without research consent', public.get_my_due_checkin() is null);
select t.ok('clients cannot read research tables directly',
  t.affected($$select * from public.survey_responses$$) like 'ERR:42501%'
  and t.affected($$select * from public.research_respondents$$) like 'ERR:42501%'
  and t.affected($$select * from public.research_consents$$) like 'ERR:42501%'
  and t.affected($$select * from public.surveys$$) like 'ERR:42501%'
  and t.affected($$insert into public.survey_responses(survey_id,user_id,anchor_ref) select id, auth.uid(), 'x' from public.surveys limit 1$$) like 'ERR:42501%');
select t.throws('non-admin cannot read aggregates', $$select public.admin_research_aggregate('checkin_2w')$$, '%Forbidden%');
select t.throws('non-admin cannot export', $$select public.admin_research_export_dataset()$$, '%admin%');
select t.throws('non-admin cannot save surveys', $$select public.admin_save_survey('abc', 't', '[]'::jsonb)$$, '%admin%');
select t.throws('internal k function not callable', $$select public.research_min_cell()$$, '%permission denied%');
select t.as_anon();
select t.throws('anon cannot set consent', $$select public.set_my_consent('research', true, 'research-v1')$$, '%permission denied%');
select t.throws('anon cannot get check-in', $$select public.get_my_due_checkin()$$, '%permission denied%');

-- 2. Analytics consent ------------------------------------------------------------------------------
select t.as_user(1);
select public.log_event('before_optout', '{}');
select t.as_super();
select t.eq('default-on analytics logs', (select count(*)::int from public.analytics_events where user_id = t.uid(1)), 1);
select t.as_user(1);
select t.throws('stale consent version rejected', $$select public.set_my_consent('analytics', true, 'analytics-v0')$$, '%out of date%');
select t.throws('bad kind rejected', $$select public.set_my_consent('ads', true, 'x')$$, '%invalid consent kind%');
select public.set_my_consent('analytics', false, 'analytics-v1', false);
select public.log_event('after_optout', '{}');
select t.as_super();
select t.eq('opt-out stops logging (old kept when not deleting)', (select count(*)::int from public.analytics_events where user_id = t.uid(1)), 1);
select t.as_user(1);
select public.set_my_consent('analytics', false, 'analytics-v1', true);
select t.as_super();
select t.eq('opt-out + delete removes events', (select count(*)::int from public.analytics_events where user_id = t.uid(1)), 0);
update public.research_settings set analytics_default_on = false;
select t.as_user(2);
select public.log_event('opt_in_default_off', '{}');
select t.as_super();
select t.eq('analytics_default_on=false => no log without opt-in', (select count(*)::int from public.analytics_events where user_id = t.uid(2)), 0);
update public.research_settings set analytics_default_on = true;
select t.as_user(1);
select public.set_my_consent('analytics', true, 'analytics-v1');
select public.log_event('re_optin', '{}');
select t.as_super();
select t.eq('re-opt-in logs again', (select count(*)::int from public.analytics_events where user_id = t.uid(1)), 1);
select t.eq('consent log has history', (select count(*)::int from public.research_consent_log where user_id = t.uid(1) and kind = 'analytics'), 3);

-- 3. Survey activation / validation -----------------------------------------------------------------
select set_config('t.s2w', (select id::text from public.surveys where key='checkin_2w'), false);
select t.as_user(30);
select public.admin_set_survey_active(current_setting('t.s2w')::uuid, true);
-- signup-anchored survey with free text for the leakage tests
select public.admin_save_survey('ft_test', 'Free text test',
  '[{"id":"mood","type":"scale","prompt":"Mood","min":1,"max":5,"required":true},{"id":"note","type":"text","prompt":"Note (no personal info)"}]'::jsonb,
  'survey', 'signup', 0, null, 30, true);
select t.throws('invalid question set rejected', $$select public.admin_save_survey('badq', 't', '[{"id":"a","type":"scale","prompt":"x","min":5,"max":1}]'::jsonb)$$, '%scale bounds%');
select t.as_super();
select set_config('t.sft', (select id::text from public.surveys where key='ft_test'), false);
select t.as_user(1);
select t.ok('inactive/unconsented: still nothing due', public.get_my_due_checkin() is null);
select t.throws('cannot submit without consent', format($$select public.submit_checkin(%L, '{}')$$, current_setting('t.s2w')), '%consent required%');
select t.throws('research version must be current', $$select public.set_my_consent('research', true, 'research-v0')$$, '%out of date%');
select public.set_my_consent('research', true, 'research-v1');
select t.ok('check-in due after consent (2 weeks after match)', public.get_my_due_checkin()->>'key' in ('checkin_2w', 'ft_test'));
select t.ok('due payload has no ids besides survey id', (public.get_my_due_checkin() - 'survey_id' - 'questions')::text not like '%aaaaaaaa%');
select t.as_super();
select t.eq('respondent pseudonym created', (select count(*)::int from public.research_respondents where user_id = t.uid(1)), 1);
select t.ok('pseudonym is not the user id', (select respondent_id <> user_id from public.research_respondents where user_id = t.uid(1)));
select t.as_user(1);
select t.throws('scale out of range', format($$select public.submit_checkin(%L, '{"lonely":9,"connected":3,"someone_to_talk":3,"pal_helped":"a_lot"}')$$, current_setting('t.s2w')), '%invalid answer%');
select t.throws('unknown choice', format($$select public.submit_checkin(%L, '{"lonely":3,"connected":3,"someone_to_talk":3,"pal_helped":"zzz"}')$$, current_setting('t.s2w')), '%invalid answer%');
select t.throws('missing required', format($$select public.submit_checkin(%L, '{"lonely":3}')$$, current_setting('t.s2w')), '%missing answer%');
select t.throws('unknown question key', format($$select public.submit_checkin(%L, '{"lonely":3,"connected":3,"someone_to_talk":3,"pal_helped":"a_lot","user_id":"x"}')$$, current_setting('t.s2w')), '%unknown question%');
select t.throws('email in free text rejected', format($$select public.submit_checkin(%L, '{"mood":3,"note":"reach me at jo.smith@gmail.com"}')$$, current_setting('t.sft')), '%personal information%');
select t.throws('phone in free text rejected', format($$select public.submit_checkin(%L, '{"mood":3,"note":"call 215-555-0187"}')$$, current_setting('t.sft')), '%personal information%');
select t.lives('valid check-in accepted', format($$select public.submit_checkin(%L, '{"lonely":3,"connected":3,"someone_to_talk":4,"pal_helped":"a_lot","talk_to_someone":"no"}')$$, current_setting('t.s2w')));
select t.throws('double submit rejected', format($$select public.submit_checkin(%L, '{"lonely":3,"connected":3,"someone_to_talk":4,"pal_helped":"a_lot"}')$$, current_setting('t.s2w')), '%already submitted%');
select t.ok('own responses readable', jsonb_array_length(public.get_my_survey_responses()) = 1);
select t.as_user(2);
select t.ok('other user sees none of them', jsonb_array_length(public.get_my_survey_responses()) = 0);

-- 4. Everyone (1-22) answers; user 22 is the outlier; 23/24 never consent -------------------------------
do $$
declare i int; v_2w uuid := current_setting('t.s2w')::uuid; v_ft uuid := current_setting('t.sft')::uuid;
begin
  for i in 1..22 loop
    perform t.as_user(i);
    if i <> 1 then perform public.set_my_consent('research', true, 'research-v1'); end if;
    if i <> 1 then
      perform public.submit_checkin(v_2w, jsonb_build_object('lonely', case when i = 22 then 4 else 3 end,
        'connected', 3, 'someone_to_talk', 3, 'pal_helped', 'a_little'));
    end if;
    perform public.submit_checkin(v_ft, jsonb_build_object('mood', 4, 'note', 'secret-note-' || i));
  end loop;
  perform t.as_user(23);
  begin perform public.submit_checkin(v_ft, '{"mood":1}'); exception when others then null; end;
end $$;
select t.as_super();
select t.eq('22 consenting respondents', (select count(*)::int from public.research_respondents), 22);
select t.eq('non-consenting users have no responses', (select count(*)::int from public.survey_responses where user_id in (t.uid(23), t.uid(24))), 0);

-- 5. k-suppression ----------------------------------------------------------------------------------
select t.eq('suppress: cells < k hidden', public.research_suppress_counts('{"a":50,"b":3,"c":2}', 10), '{"a":50,"b":null,"c":null}'::jsonb);
select t.eq('suppress: single hidden cell also hides smallest shown (no differencing)',
  public.research_suppress_counts('{"a":50,"b":12,"c":3}', 10), '{"a":50,"b":null,"c":null}'::jsonb);
select t.eq('suppress: all >= k untouched', public.research_suppress_counts('{"a":50,"b":12}', 10), '{"a":50,"b":12}'::jsonb);
select t.as_user(30);
select set_config('t.agg', public.admin_research_aggregate('checkin_2w', 'none')::text, false);
select t.ok('aggregate has rows', jsonb_array_length(current_setting('t.agg')::jsonb) > 0);
select t.ok('no cell with 0 < count < 10 is ever shown',
  not exists (select 1 from jsonb_array_elements(current_setting('t.agg')::jsonb) r where (r->>'count') is not null and (r->>'count')::int < 10));
select t.ok('outlier answer (n=1) is suppressed',
  (select (r->'count') = 'null'::jsonb from jsonb_array_elements(current_setting('t.agg')::jsonb) r where r->>'question_id' = 'lonely' and r->>'option' = '4'));
select t.ok('majority cell shown', (select (r->>'count')::int = 21 from jsonb_array_elements(current_setting('t.agg')::jsonb) r where r->>'question_id' = 'lonely' and r->>'option' = '3'));
select t.ok('agg never includes a user id / email', current_setting('t.agg') !~ 'aaaaaaaa' and current_setting('t.agg') !~ '@');
select t.ok('text questions are not aggregated', not exists (select 1 from jsonb_array_elements(public.admin_research_aggregate('ft_test','none')) r where r->>'question_id' = 'note'));
select set_config('t.aggy', public.admin_research_aggregate('ft_test', 'grad_year')::text, false);
select t.ok('groups < k dropped (2029 n=2)', not exists (select 1 from jsonb_array_elements(current_setting('t.aggy')::jsonb) r where r->>'group' = '2029'));
select t.eq('complementary group suppression: only one of two kept groups remains',
  (select count(distinct r->>'group')::int from jsonb_array_elements(current_setting('t.aggy')::jsonb) r), 1);
select t.ok('every shown group has n >= 10', not exists (select 1 from jsonb_array_elements(current_setting('t.aggy')::jsonb) r where (r->>'n_respondents')::int < 10));
select t.ok('school grouping hides small schools (single school of 22 shown)',
  (select count(distinct r->>'group')::int from jsonb_array_elements(public.admin_research_aggregate('ft_test','school')) r) = 1);
select t.throws('bad group_by', $$select public.admin_research_aggregate('ft_test','email')$$, '%invalid group_by%');
select t.ok('overview hides small counts', (select public.admin_research_overview()->>'consented_respondents') = '22'
  and (select bool_and((s->'responses') = 'null'::jsonb or (s->>'responses')::int >= 10) from jsonb_array_elements(public.admin_research_overview()->'surveys') s));
select t.as_super();
select t.ok('aggregate reads are audited', exists (select 1 from public.admin_actions where action = 'research_aggregate'));

-- 6. Leakage: de-identified dataset -----------------------------------------------------------------
select t.as_user(30);
select set_config('t.ds', public.admin_research_export_dataset('ft_test', false)::text, false);
select t.as_super();
select t.ok('dataset has rows', jsonb_array_length(current_setting('t.ds')::jsonb) = 22);
select t.ok('dataset keys are exactly the whitelist',
  (select bool_and((select array_agg(k order by k) from jsonb_object_keys(r) k) =
     array['grad_year','question_id','respondent_id','school_domain','submitted_date','survey_key','survey_version','value'])
     from jsonb_array_elements(current_setting('t.ds')::jsonb) r));
select t.ok('no user id leaks', not exists (select 1 from public.users u where current_setting('t.ds') like '%' || u.id::text || '%'));
select t.ok('no email leaks', not exists (select 1 from public.users u where current_setting('t.ds') like '%' || u.email || '%'));
select t.ok('no pair id leaks', not exists (select 1 from public.pairs p where current_setting('t.ds') like '%' || p.id::text || '%'));
select t.ok('free text excluded by default', current_setting('t.ds') not like '%secret-note%');
select t.ok('every respondent_id is a pseudonym, not a user id',
  not exists (select 1 from jsonb_array_elements(current_setting('t.ds')::jsonb) r join public.users u on u.id::text = r->>'respondent_id'));
select t.ok('non-consenting users absent', (select count(distinct r->>'respondent_id')::int from jsonb_array_elements(current_setting('t.ds')::jsonb) r) = 22);
select t.ok('small grad-year cell generalised to null (2029 n=2)',
  not exists (select 1 from jsonb_array_elements(current_setting('t.ds')::jsonb) r
               join public.research_respondents rr on rr.respondent_id::text = r->>'respondent_id'
              where rr.user_id in (t.uid(21), t.uid(22)) and (r->>'grad_year') is not null));
select t.ok('large grad-year cell kept', exists (select 1 from jsonb_array_elements(current_setting('t.ds')::jsonb) r where r->>'grad_year' = '2027'));
select t.as_user(30);
select set_config('t.ds2', public.admin_research_export_dataset('ft_test', true)::text, false);
select t.as_super();
select t.ok('free text only when explicitly requested (and audited)', current_setting('t.ds2') like '%secret-note%'
  and exists (select 1 from public.admin_actions where action = 'research_export_dataset' and (details->>'free_text')::boolean));
select t.as_user(30);
select t.eq('survey with < k respondents is not exported at all', jsonb_array_length(public.admin_research_export_dataset('checkin_8w', false)), 0);
select t.as_super();

-- 7. Revocation -------------------------------------------------------------------------------------
select set_config('t.rid5', (select respondent_id::text from public.research_respondents where user_id = t.uid(5)), false);
select t.as_user(5);
select public.set_my_consent('research', false, 'research-v1', false);
select t.ok('revoke w/o delete keeps own responses', jsonb_array_length(public.get_my_survey_responses()) = 2);
select t.as_super();
select t.eq('revoke removes pseudonym', (select count(*)::int from public.research_respondents where user_id = t.uid(5)), 0);
select t.ok('revoke unlinks existing responses from research use',
  (select bool_and(respondent_id is null) from public.survey_responses where user_id = t.uid(5)));
select t.ok('revoke is logged', exists (select 1 from public.research_consent_log where user_id = t.uid(5) and kind = 'research' and not granted));
select t.as_user(5);
select t.ok('no check-ins after revoke', public.get_my_due_checkin() is null);
select t.throws('cannot submit after revoke', format($$select public.submit_checkin(%L, '{"mood":2}')$$, current_setting('t.sft')), '%consent required%');
select public.set_my_consent('research', false, 'research-v1', true);
select t.ok('revoke+delete removes responses', jsonb_array_length(public.get_my_survey_responses()) = 0);
select t.as_user(30);
select t.ok('revoked user is gone from export', not exists (
  select 1 from jsonb_array_elements(public.admin_research_export_dataset('ft_test', true)) r where r->>'respondent_id' = current_setting('t.rid5')));
select t.as_user(5);
select public.set_my_consent('research', true, 'research-v1');
select t.as_super();
select t.ok('re-consent gets a fresh pseudonym', (select respondent_id::text <> current_setting('t.rid5') from public.research_respondents where user_id = t.uid(5)));
select t.as_user(6);
select t.eq('standalone delete returns count', public.delete_my_survey_responses(), 2);

-- 8. Dismissal --------------------------------------------------------------------------------------
select t.as_user(23);
select public.set_my_consent('research', true, 'research-v1');
select set_config('t.due23', coalesce(public.get_my_due_checkin()->>'key', ''), false);
select t.ok('user 23 has a check-in due', current_setting('t.due23') <> '');
select t.as_super();
select set_config('t.id23', (select id::text from public.surveys where key = current_setting('t.due23') and active), false);
select t.as_user(23);
select public.dismiss_checkin(current_setting('t.id23')::uuid);
select public.dismiss_checkin(current_setting('t.sft')::uuid);
select t.ok('dismissed check-ins do not return', public.get_my_due_checkin() is null);

-- 9. Account deletion + retention -------------------------------------------------------------------
select t.as_super();
select t.ok('responses exist for user 7', exists (select 1 from public.survey_responses where user_id = t.uid(7)));
delete from public.users where id = t.uid(7);
select t.ok('account deletion cascades to responses, pseudonym, consent',
  not exists (select 1 from public.survey_responses where user_id = t.uid(7))
  and not exists (select 1 from public.research_respondents where user_id = t.uid(7))
  and not exists (select 1 from public.research_consents where user_id = t.uid(7)));
update public.survey_responses set submitted_at = now() - interval '800 days' where user_id = t.uid(8);
select t.eq('retention purge removes old responses only', public.purge_old_survey_responses(), 2);
select t.ok('recent responses kept', exists (select 1 from public.survey_responses where user_id = t.uid(9)));
select t.as_user(30);
select t.throws('purge refuses for non-superuser internal call', $$select public.purge_old_survey_responses()$$, '%permission denied%');
select t.as_super();
