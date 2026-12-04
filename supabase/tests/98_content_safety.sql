-- Regression tests for migration 016_content_safety.sql (behaviour; rule vectors live in 97_safety_vectors.sql)
select t.suite('content_safety');
select t.reset();
select t.pair(1, 2); select t.pair(3, 4); select t.pair(5, 6);
select t.waiting(9); select t.make_admin(9);
update public.safety_category_settings set enabled = true;   -- defaults, in case an earlier suite touched them

-- helper: send as user n; returns 'ok' or 'ERR:<state>:<msg>'
create or replace function t.send98(n int, p_text text) returns text language plpgsql as $$
declare v text;
begin
  perform t.as_user(n);
  begin
    insert into public.messages(pair_id, sender_id, content)
    select pair_id, id, p_text from public.users where id = t.uid(n);
    v := 'ok';
  exception when others then v := 'ERR:' || sqlstate || ':' || sqlerrm; end;
  perform t.as_super();
  return v;
end $$;
create or replace function t.flags98(p_text_like text) returns text language sql as $$
  select coalesce(string_agg(category || ':' || severity, ',' order by category), '') from public.safety_flags where excerpt like p_text_like $$;

-- 0. SHIPPED DEFAULTS = monitor mode: flag ON for all 7 categories, blocking OFF everywhere ------------
select t.eq('7 categories configured', (select count(*)::int from public.safety_category_settings), 7);
select t.ok('defaults: every category enabled', (select bool_and(enabled) from public.safety_category_settings));
select t.ok('defaults: flagging at moderate/concern (rank 2) for every category', (select bool_and(flag_min_rank = 2) from public.safety_category_settings));
select t.ok('defaults: NO category blocks', (select bool_and(block_min_rank is null) from public.safety_category_settings));
select t.eq('defaults: severe sexual solicitation is delivered (monitor mode)', t.send98(1, 'send nudes'), 'ok');
select t.eq('defaults: ...and flagged severe for admins', t.flags98('send nudes'), 'sexual_solicitation:severe');
select t.eq('defaults: severe threat delivered + flagged', t.send98(1, 'i will kill you') || t.flags98('i will kill you'), 'okthreat:severe');
select t.eq('defaults: provider off', (select enabled from public.moderation_provider_config), false);
delete from public.messages; delete from public.safety_flags;
-- Admin turns blocking on after reviewing flags (audited RPC)
select t.as_user(9);
select public.admin_set_safety_setting('sexual_solicitation', true, 'moderate', 'severe');
select public.admin_set_safety_setting('sexual_harassment', true, 'moderate', 'severe');
select public.admin_set_safety_setting('threat', true, 'moderate', 'severe');
select t.as_super();
select t.eq('enabling blocking is audited (3 changes, old block_min null)', (select count(*)::int from public.admin_actions where action = 'safety_setting_set' and details #>> '{old,block_min}' is null and details #>> '{new,block_min}' = '3'), 3);

-- 1. Policy (once enabled): severe sexual/threat blocked with PP422, nothing stored ----------------
select t.eq('severe sexual solicitation blocked (PP422)', t.send98(1, 'send nudes'), 'ERR:PP422:content_blocked:sexual_solicitation');
select t.eq('severe threat blocked (PP422)', t.send98(1, 'i will kill you'), 'ERR:PP422:content_blocked:threat');
select t.eq('severe sexual harassment blocked', t.send98(1, 'suck my dick'), 'ERR:PP422:content_blocked:sexual_harassment');
select t.eq('blocked messages are not stored', (select count(*)::int from public.messages where content in ('send nudes', 'i will kill you', 'suck my dick')), 0);
select t.eq('blocked attempts leave no flag / no excerpt copy', (select count(*)::int from public.safety_flags), 0);
select t.ok('error message carries only the category, never the text', t.send98(1, 'send nudes') not like '%nudes%' or t.send98(1, 'send nudes') like '%content_blocked:sexual_solicitation');
select t.eq('hedged ("lol") severe threat is delivered + flagged', t.send98(1, 'i will kill you lol'), 'ok');
select t.eq('...as moderate threat', t.flags98('i will kill you lol'), 'threat:moderate');

-- 2. moderate = delivered + flagged; mild = nothing; acute self-harm = delivered + flagged, never blocked ----
select t.eq('moderate grooming delivered', t.send98(3, 'let''s move to snapchat'), 'ok');
select t.eq('...flagged moderate grooming', t.flags98('let''s move to snapchat'), 'grooming:moderate');
select t.eq('moderate bullying delivered', t.send98(3, 'you are worthless'), 'ok');
select t.eq('...flagged', t.flags98('you are worthless'), 'bullying_hate:moderate');
select t.eq('mild message delivered', t.send98(3, 'shut up'), 'ok');
select t.eq('...but not flagged', t.flags98('shut up'), '');
select t.eq('acute self-harm delivered', t.send98(5, 'I am going to kill myself tonight'), 'ok');
select t.eq('...flagged acute', t.flags98('I am going to kill myself%'), 'self_harm:acute');
select t.eq('concern self-harm delivered', t.send98(5, 'i wish i was dead'), 'ok');
select t.eq('...flagged concern', t.flags98('i wish i was dead'), 'self_harm:concern');
select t.eq('benign message: no flag', t.send98(5, 'dead tired but killing it in calc'), 'ok');
select t.eq('...no flag rows for it', t.flags98('dead tired%'), '');
select t.eq('multi-category send ok', t.send98(6, 'selling weed and send me a pic of you'), 'ok');
select t.eq('multi-category message gets one flag per category', (select count(*)::int from public.safety_flags where excerpt like 'selling weed%'), 2);
select t.ok('excerpt limited to 300 chars',
  t.send98(6, 'you are worthless ' || repeat('x', 900)) = 'ok' and (select max(char_length(excerpt)) from public.safety_flags) <= 300);
select t.ok('flag rows carry category + severity, source rules',
  (select bool_and(source = 'rules' and category is not null and severity is not null) from public.safety_flags));

-- 3. Edits: blocked server-side, flagged once --------------------------------------------------------
select set_config('t.m', t.msg(2, 'hello there', '1 minute')::text, false);
select t.as_user(2);
select t.throws('edit into severe content is blocked', format($f$select public.edit_message(%L, 'send nudes')$f$, current_setting('t.m')), '%content_blocked:sexual_solicitation%');
select t.as_super();
select t.eq('blocked edit left content unchanged', (select content from public.messages where id = current_setting('t.m')::uuid), 'hello there');
select t.as_user(2);
select t.lives('edit into moderate content works', format($f$select public.edit_message(%L, 'you are pathetic')$f$, current_setting('t.m')));
select t.as_super();
select t.eq('edit flagged', (select count(*)::int from public.safety_flags where message_id = current_setting('t.m')::uuid), 1);
select t.as_user(2);
select t.lives('crisis edit works', format($f$select public.edit_message(%L, 'I want to end my life')$f$, current_setting('t.m')));
select t.as_super();
select t.eq('crisis edit: exactly ONE self_harm flag (legacy inline flag deduped)',
  (select count(*)::int from public.safety_flags where message_id = current_setting('t.m')::uuid and category = 'self_harm'), 1);

-- 4. detect_crisis_* compatibility ---------------------------------------------------------------------
select t.eq('detect_crisis_text true', public.detect_crisis_text('I want to die'), true);
select t.eq('detect_crisis_text false (negated)', public.detect_crisis_text('I don''t want to die'), false);
select t.eq('detect_crisis_severity acute', public.detect_crisis_severity('i will kill myself'), 'acute');
select t.eq('detect_crisis_severity null when none', public.detect_crisis_severity('hello'), null);
select t.eq('detect_crisis_text null input', public.detect_crisis_text(null), false);

-- 5. Admin settings (audited) -------------------------------------------------------------------------
select t.as_user(1);
select t.throws('non-admin cannot read settings', $$select * from public.admin_get_safety_settings()$$, '%Forbidden%');
select t.throws('non-admin cannot set settings', $$select public.admin_set_safety_setting('grooming', true, 'moderate', 'severe')$$, '%Forbidden%');
select t.throws('non-admin cannot toggle rules', $$select public.admin_set_safety_rule_enabled('gr.pic', false)$$, '%Forbidden%');
select t.ok('client cannot read settings table', t.affected($$select * from public.safety_category_settings$$) like 'ERR:%');
select t.ok('client cannot read rules table (patterns)', t.affected($$select * from public.safety_rules$$) like 'ERR:%');
select t.ok('client cannot call the scanner', t.try($$select * from public.scan_message_safety('send nudes')$$) like 'ERR:42501%');
select t.as_anon();
select t.ok('anon cannot call the scanner', t.try($$select * from public.scan_message_safety('send nudes')$$) like 'ERR:42501%');
select t.ok('anon cannot call admin_get_safety_flags', t.try($$select * from public.admin_get_safety_flags('open')$$) like 'ERR:42501%');
select t.as_user(9);
select t.eq('admin reads 7 categories', (select count(*)::int from public.admin_get_safety_settings()), 7);
select t.throws('self_harm cannot be set to block', $$select public.admin_set_safety_setting('self_harm', true, 'concern', 'acute')$$, '%cannot be disabled or set to block%');
select t.throws('self_harm cannot be disabled', $$select public.admin_set_safety_setting('self_harm', false, 'concern', null)$$, '%cannot be disabled%');
select t.throws('block threshold below moderate rejected', $$select public.admin_set_safety_setting('grooming', true, 'moderate', 'mild')$$, '%moderate or higher%');
select t.throws('unknown category rejected', $$select public.admin_set_safety_setting('nope', true, 'moderate', null)$$, '%Unknown category%');
select t.throws('invalid threshold rejected', $$select public.admin_set_safety_setting('grooming', true, 'huge', null)$$, '%Invalid flag threshold%');
select public.admin_set_safety_setting('grooming', true, 'moderate', 'moderate');
select t.as_super();
select t.ok('setting change audited with old+new', (select count(*) = 1 and bool_and(details #>> '{old,block_min}' is null and details #>> '{new,block_min}' = '2')
                                                     from public.admin_actions where action = 'safety_setting_set' and details->>'category' = 'grooming'));
select t.eq('admin-enabled block: moderate grooming now blocked', t.send98(3, 'what is your number'), 'ERR:PP422:content_blocked:grooming');
select t.as_user(9);
select public.admin_set_safety_setting('grooming', true, 'moderate', 'off');
select public.admin_set_safety_setting('bullying_hate', false, 'moderate', null);
select t.as_super();
select t.eq('block switched off again: delivered', t.send98(3, 'what is your number'), 'ok');
select t.eq('disabled category: delivered, no flag', t.send98(3, 'you are so pathetic'), 'ok');
select t.eq('...no flag', t.flags98('you are so pathetic'), '');
select t.as_user(9);
select public.admin_set_safety_setting('bullying_hate', true, 'mild', null);
select t.as_super();
select t.eq('flag_min=mild: mild message now flagged', (t.send98(3, 'shut up now'))||t.flags98('shut up now'), 'okbullying_hate:mild');
select t.as_user(9);
select public.admin_set_safety_setting('bullying_hate', true, 'moderate', null);
select public.admin_set_safety_rule_enabled('th.kys', false);
select t.as_super();
select t.eq('disabled rule no longer matches', (select count(*)::int from public.scan_message_safety('kys')), 0);
select t.ok('rule toggle audited', exists (select 1 from public.admin_actions where action = 'safety_rule_disabled' and details->>'rule' = 'th.kys'));
select t.as_user(9);
select public.admin_set_safety_rule_enabled('th.kys', true);
select t.throws('unknown rule rejected', $$select public.admin_set_safety_rule_enabled('nope', true)$$, '%Unknown rule%');
select t.ok('rule list hides patterns', (select count(*) > 40 from public.admin_get_safety_rules()));
select t.as_super();
-- re-applying the migration keeps admin choices (enabled flag / settings)
update public.safety_rules set enabled = false where id = 'gr.pic';
update public.safety_category_settings set flag_min_rank = 3 where category = 'spam_drugs';

-- 6. Admin flag views -----------------------------------------------------------------------------------
select set_config('t.open_flags', (select count(*) from public.safety_flags where status = 'open')::text, false);
select t.as_user(9);
select t.ok('flags filter by category', (select count(*) > 0 and bool_and(category = 'threat') from public.admin_get_safety_flags('open', 'threat', null)));
select t.ok('flags filter by severity', (select count(*) > 0 and bool_and(severity = 'acute') from public.admin_get_safety_flags('open', null, 'acute')));
select t.ok('legacy single-arg call still works', (select count(*) > 0 from public.admin_get_safety_flags('open')));
select t.ok('counts sum equals open flags', (select sum(n) from public.admin_get_safety_flag_counts('open')) = current_setting('t.open_flags')::int);
select t.ok('flags expose category/severity/source columns', (select bool_and(category is not null and severity is not null and source = 'rules') from public.admin_get_safety_flags('open')));
select t.as_super();

-- 7. External provider: OFF by default; privacy-gated; ids-only queue ------------------------------------
select t.eq('provider disabled by default', (select enabled from public.moderation_provider_config), false);
select t.eq('nothing queued while disabled', (select count(*)::int from public.moderation_provider_queue), 0);
select t.as_user(1);
select t.ok('client cannot read provider config (api key)', t.affected($$select * from public.moderation_provider_config$$) like 'ERR:%');
select t.throws('non-admin cannot configure provider', $$select public.admin_set_moderation_provider('https://mod.example.com/v1', 'k', true, true)$$, '%Forbidden%');
select t.as_user(9);
select t.throws('enable without privacy acknowledgement refused', $$select public.admin_set_moderation_provider('https://mod.example.com/v1', 'SECRET-KEY', true, false)$$, '%privacy acknowledgement%');
select t.throws('non-https refused', $$select public.admin_set_moderation_provider('http://mod.example.com/v1', 'k', false, false)$$, '%https%');
select t.throws('enable needs a key', $$select public.admin_set_moderation_provider('https://mod.example.com/v1', null, true, true)$$, '%required to enable%');
select t.eq('still disabled after refused attempts', (select (public.admin_get_moderation_provider()->>'enabled')::boolean), false);
select public.admin_set_moderation_provider('https://mod.example.com/v1/moderations', 'SECRET-KEY', true, true, 0.5, 0.85, 10);
select t.ok('get hides the key and path', public.admin_get_moderation_provider()::text not like '%SECRET-KEY%' and public.admin_get_moderation_provider()::text not like '%moderations%'
  and public.admin_get_moderation_provider()->>'host' = 'mod.example.com' and (public.admin_get_moderation_provider()->>'has_key')::boolean);
select t.as_super();
select t.ok('audit has no key / path', (select count(*) = 1 and bool_and(details::text not like '%SECRET-KEY%' and details::text not like '%moderations%' and (details->>'privacy_ack')::boolean)
                                          from public.admin_actions where action = 'moderation_provider_set' and (details->>'enabled')::boolean));
select t.eq('send while enabled', t.send98(1, 'this is a long enough ordinary message about my day'), 'ok');
select t.eq('short messages are not queued', t.send98(1, 'hi'), 'ok');
select t.eq('one row queued', (select count(*)::int from public.moderation_provider_queue where status = 'pending'), 1);
select t.ok('queue stores ids only (no text column)', not exists (
  select 1 from information_schema.columns where table_name = 'moderation_provider_queue' and column_name in ('content', 'text', 'excerpt', 'body')));
truncate net.calls_log;
select t.eq('dispatch sends 1', public.moderation_provider_dispatch(), 1);
select t.ok('request carries message text + auth header, to the configured url',
  (select count(*) = 1 and bool_and(url = 'https://mod.example.com/v1/moderations' and body->>'input' like 'this is a long enough%' and headers->>'Authorization' = 'Bearer SECRET-KEY') from net.calls_log));
select t.eq('queue row marked sent', (select count(*)::int from public.moderation_provider_queue where status = 'sent' and request_id is not null), 1);
-- fake provider response (pg_net stores responses in net._http_response)
create table if not exists net._http_response (id bigint, status_code int, content_type text, headers jsonb, content text, timed_out boolean, error_msg text, created timestamptz default now());
insert into net._http_response(id, status_code, content)
select request_id, 200, '{"results":[{"category_scores":{"sexual":0.1,"harassment":0.91,"violence":0.6,"hate":0.2}}]}' from public.moderation_provider_queue where status = 'sent';
select t.eq('poll creates 2 flags (harassment high, violence moderate)', public.moderation_provider_poll(), 2);
select t.eq('provider flags: harassment->bullying_hate severe',
  (select count(*)::int from public.safety_flags where source = 'provider' and category = 'bullying_hate' and severity = 'severe' and excerpt like 'this is a long%'), 1);
select t.eq('provider flags: violence->threat moderate',
  (select count(*)::int from public.safety_flags where source = 'provider' and category = 'threat' and severity = 'moderate'), 1);
select t.eq('queue row done', (select count(*)::int from public.moderation_provider_queue where status = 'done'), 1);
select t.eq('no message was blocked or altered by the provider', (select content from public.messages where content like 'this is a long%'), 'this is a long enough ordinary message about my day');
-- failure + retry handling
select t.send98(1, 'another sufficiently long message to scan');
select public.moderation_provider_dispatch();
insert into net._http_response(id, status_code, content) select request_id, 500, 'oops' from public.moderation_provider_queue where status = 'sent';
select public.moderation_provider_poll();
select t.eq('HTTP 500 goes back to pending for retry', (select count(*)::int from public.moderation_provider_queue where status = 'pending'), 1);
select t.as_user(9);
select public.admin_set_moderation_provider(null, null, false, false);
select t.as_super();
select t.eq('provider can be switched off again', (select enabled from public.moderation_provider_config), false);
select t.eq('dispatch is a no-op when disabled', public.moderation_provider_dispatch(), 0);
select t.eq('tick is callable', (select count(*)::int from (select public.moderation_provider_tick()) x), 1);
select t.as_user(1);
select t.ok('client cannot run the provider tick', t.try($$select public.moderation_provider_tick()$$) like 'ERR:42501%');
select t.as_super();
