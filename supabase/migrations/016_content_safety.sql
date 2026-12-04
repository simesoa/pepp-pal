-- ============================================================
-- 016: Layered chat content safety  (run after 010/014/015; idempotent)
--
--  1. safety_flags gains category / severity / source
--  2. Rule-based scanner: safety_rules (data) + scan_message_safety(text)
--     -> (category, severity, score). Categories: self_harm, sexual_solicitation,
--     sexual_harassment, threat, bullying_hate, grooming, spam_drugs.
--     detect_crisis_text() is re-implemented on top of it (same signature).
--     The rule patterns are GENERATED from ci/safety-rules.src.js (shared with
--     lib/contentSafety.ts and the shared test vectors) — edit the source, run
--     `node ci/gen-safety.js`.
--  3. Policy (safety_category_settings, admin-configurable + audited):
--       mild      -> no action
--       moderate / concern -> delivered, flagged for admins
--       severe / acute     -> flagged; ALSO blocked at INSERT/edit when the
--                             category's block threshold says so. SHIPPED DEFAULT:
--                             NO category blocks (monitor mode); admins opt in via
--                             admin_set_safety_setting(). Blocked =
--                             SQLSTATE PP422 'content_blocked:<category>', the
--                             message is NOT stored, sender can edit and resend.
--     Self-harm is NEVER blocked (enforced by a CHECK) and never shown to the partner.
--  4. Pluggable external moderation provider (async, via pg_net) — OFF by default.
--  5. Admin RPCs: flags with category/severity filters, counts, settings, rules.
--
-- Privacy / excerpt policy: unchanged from 010/015 — a flag stores only
-- left(content, 300) + category + severity (never rule ids or patterns), is
-- admin-only, and is purged by purge_resolved_moderation_data() (flags_days).
-- Blocked messages are NOT recorded anywhere (the INSERT rolls back).
-- ============================================================

-- ── 0. safety_flags columns ───────────────────────────────────
alter table public.safety_flags add column if not exists category text not null default 'self_harm';
alter table public.safety_flags add column if not exists severity text not null default 'concern';
alter table public.safety_flags add column if not exists source   text not null default 'rules';
alter table public.safety_flags drop constraint if exists safety_flags_category_check;
alter table public.safety_flags add constraint safety_flags_category_check
  check (category in ('self_harm','sexual_solicitation','sexual_harassment','threat','bullying_hate','grooming','spam_drugs'));
alter table public.safety_flags drop constraint if exists safety_flags_severity_check;
alter table public.safety_flags add constraint safety_flags_severity_check
  check (severity in ('mild','moderate','severe','concern','acute'));
alter table public.safety_flags drop constraint if exists safety_flags_source_check;
alter table public.safety_flags add constraint safety_flags_source_check check (source in ('rules','provider'));
create index if not exists safety_flags_cat_idx on public.safety_flags(category, severity, status);

-- One open flag per (message, category): an edit that re-triggers the legacy
-- inline flagging in edit_message() (014) must not double-flag.
create or replace function public.safety_flags_dedupe()
returns trigger language plpgsql set search_path = public
as $$
begin
  if new.message_id is not null and exists (
    select 1 from public.safety_flags f
     where f.message_id = new.message_id and f.category = new.category and f.status = 'open') then
    return null;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_safety_flags_dedupe on public.safety_flags;
create trigger trg_safety_flags_dedupe before insert on public.safety_flags
  for each row execute function public.safety_flags_dedupe();

-- ── 1. Config tables (admin-only: RLS on, no policies, no grants) ──
create table if not exists public.safety_rules (
  id       text primary key,
  category text not null,
  severity text not null,
  rank     int  not null check (rank between 1 and 3),
  hedge    boolean not null default false,
  pattern  text not null,
  enabled  boolean not null default true
);
alter table public.safety_rules enable row level security;
revoke all on public.safety_rules from public, anon, authenticated;

create table if not exists public.safety_category_settings (
  category      text primary key,
  enabled       boolean not null default true,
  flag_min_rank int not null default 2 check (flag_min_rank between 1 and 3),
  block_min_rank int check (block_min_rank between 1 and 3),
  updated_at    timestamptz not null default now(),
  -- self-harm is a support signal, never a block and never switched off
  constraint safety_self_harm_never_blocked check (category <> 'self_harm' or (enabled and block_min_rank is null)),
  -- block thresholds below "moderate" would reject ordinary banter
  constraint safety_block_min_sane check (block_min_rank is null or block_min_rank >= 2)
);
alter table public.safety_category_settings enable row level security;
revoke all on public.safety_category_settings from public, anon, authenticated;

-- External provider (OFF by default). The API key lives only here.
create table if not exists public.moderation_provider_config (
  id            boolean primary key default true check (id),
  enabled       boolean not null default false,
  provider_url  text,
  api_key       text,
  auth_header   text not null default 'Authorization',
  auth_scheme   text not null default 'Bearer ',
  input_field   text not null default 'input',
  category_map  jsonb not null default '{"sexual":"sexual_solicitation","sexual/minors":"grooming","harassment":"bullying_hate","harassment/threatening":"threat","hate":"bullying_hate","hate/threatening":"threat","violence":"threat","violence/graphic":"threat","self-harm":"self_harm","self-harm/intent":"self_harm","self-harm/instructions":"self_harm"}'::jsonb,
  flag_threshold numeric not null default 0.5  check (flag_threshold between 0 and 1),
  high_threshold numeric not null default 0.85 check (high_threshold between 0 and 1),
  min_chars     int not null default 20 check (min_chars >= 0),
  privacy_ack_at timestamptz,
  updated_at    timestamptz not null default now()
);
insert into public.moderation_provider_config(id) values (true) on conflict do nothing;
alter table public.moderation_provider_config enable row level security;
revoke all on public.moderation_provider_config from public, anon, authenticated;

-- Queue holds ids only — NEVER message text (the text is read from messages
-- at dispatch time and leaves the database only inside the HTTP request).
create table if not exists public.moderation_provider_queue (
  id         bigint generated always as identity primary key,
  message_id uuid not null,
  pair_id    uuid references public.pairs(id) on delete set null,
  sender_id  uuid references public.users(id) on delete set null,
  status     text not null default 'pending' check (status in ('pending','sent','done','failed','skipped')),
  request_id bigint,
  attempts   int not null default 0,
  created_at timestamptz not null default now(),
  sent_at    timestamptz,
  done_at    timestamptz
);
create index if not exists moderation_provider_queue_status_idx on public.moderation_provider_queue(status, id);
alter table public.moderation_provider_queue enable row level security;
revoke all on public.moderation_provider_queue from public, anon, authenticated;

-- ── 2. Generated: normaliser, hedge detector, rules, default settings ──
-- >>> BEGIN GENERATED (ci/gen-safety.js) — do not edit by hand
-- Text normalisation. p_keep_quotes=false additionally removes "quoted" and ♪lyrics♪ spans.
create or replace function public.safety_normalize(p_text text, p_keep_quotes boolean)
returns text language plpgsql immutable set search_path = public
as $fn$
declare v text := lower(coalesce(p_text, ''));
begin
  if p_keep_quotes then
    v := regexp_replace(v, '[\u2018\u2019\u02bc]', '''', 'g');
    v := regexp_replace(v, '[\u201c\u201d\u00ab\u00bb]', '"', 'g');
    v := regexp_replace(v, '[\u200b-\u200d\u2060\ufeff\u00ad]', '', 'g');
    v := regexp_replace(v, '\u266a[^\u266a]{0,255}\u266a?', ' ', 'g');
    v := regexp_replace(v, '["\u266a]', ' ', 'g');
    v := regexp_replace(v, '(\w)\1{2,}', '\1\1', 'g');
    v := regexp_replace(v, '\m(?:don''t|do not|dont|never|not|no longer|won''t|wont|would not|wouldn''t|wouldnt|can''t|cant|cannot|shouldn''t|should not|ain''t|aint|nobody should|no one should)\M(?: (?:really|even|ever|actually|just|truly|gonna|going to|want to|wanna|wanted to|meant to|tried to|plan to|planning to|trying to|about to|need to|have to|gotta))* (?:kill(?:ing)?|end(?:ing)?|take|taking|hurt(?:ing)?|harm(?:ing)?|cut(?:ting)?|die|dying|suicid\w*|self[- ]?harm\w*|be dead|beat|stab|shoot|murder|rape|strangle|burn|hang|off)\M', ' ', 'g');
    v := regexp_replace(v, '\s+', ' ', 'g');
  else
    v := regexp_replace(v, '[\u2018\u2019\u02bc]', '''', 'g');
    v := regexp_replace(v, '[\u201c\u201d\u00ab\u00bb]', '"', 'g');
    v := regexp_replace(v, '[\u200b-\u200d\u2060\ufeff\u00ad]', '', 'g');
    v := regexp_replace(v, '"[^"]{1,255}"', ' ', 'g');
    v := regexp_replace(v, '\u266a[^\u266a]{0,255}\u266a?', ' ', 'g');
    v := regexp_replace(v, '["\u266a]', ' ', 'g');
    v := regexp_replace(v, '(\w)\1{2,}', '\1\1', 'g');
    v := regexp_replace(v, '\m(?:don''t|do not|dont|never|not|no longer|won''t|wont|would not|wouldn''t|wouldnt|can''t|cant|cannot|shouldn''t|should not|ain''t|aint|nobody should|no one should)\M(?: (?:really|even|ever|actually|just|truly|gonna|going to|want to|wanna|wanted to|meant to|tried to|plan to|planning to|trying to|about to|need to|have to|gotta))* (?:kill(?:ing)?|end(?:ing)?|take|taking|hurt(?:ing)?|harm(?:ing)?|cut(?:ting)?|die|dying|suicid\w*|self[- ]?harm\w*|be dead|beat|stab|shoot|murder|rape|strangle|burn|hang|off)\M', ' ', 'g');
    v := regexp_replace(v, '\s+', ' ', 'g');
  end if;
  return btrim(v);
end;
$fn$;

-- Joking / hyperbole marker: hedgeable rules step down one severity level.
create or replace function public.safety_is_hedged(p_norm text)
returns boolean language sql immutable set search_path = public
as $fn$ select coalesce(p_norm ~ '\m(?:lol|lmao+|lmfao|rofl|haha+|hehe+|jk|j/k|kidding|joking|just kidding)\M|(?:😂|🤣|😆)|:\)|;\)|/s\M', false) $fn$;

create or replace function public.safety_leet(p_norm text)
returns text language sql immutable set search_path = public
as $fn$ select translate(coalesce(p_norm, ''), '013457@$', 'oieastaas') $fn$;

-- Rules (upsert; the admin-controlled "enabled" flag is preserved across re-runs).
insert into public.safety_rules(id, category, severity, rank, hedge, pattern) values
  ('sh.intent', 'self_harm', 'acute', 3, true, '\m(?:i|i''m|im|i am|i''ve|ive|i''d|id)\M(?: (?:really|just|actually|honestly|literally|seriously|kinda|kind of|so|fucking|truly|still|always|sometimes|often|now|totally|probably))*(?:''ll| (?:will|want to|wanna|going to|gonna|plan to|planning to|about to|ready to|decided to|have to|need to|trying to|try to)) (?:(?:kill|off|unalive|hang|shoot|drown)(?:ing)? my ?self|(?:end|take|taking|ending) my (?:own )?life|end(?:ing)? it all|(?:commit|committing) suicide)'),
  ('sh.die.timed', 'self_harm', 'acute', 3, true, '\m(?:i|i''m|im|i am|i''ve|ive|i''d|id)\M(?: (?:really|just|actually|honestly|literally|seriously|kinda|kind of|so|fucking|truly|still|always|sometimes|often|now|totally|probably))*(?:''ll| (?:will|want to|wanna|going to|gonna|plan to|planning to|about to|ready to|decided to|have to|need to|trying to|try to)) die(?: \w+){0,3} \m(?:tonight|tomorrow|today|right now|this weekend)\M'),
  ('sh.plan', 'self_harm', 'acute', 3, false, '\m(?:i|i''m|im|i am|i''ve|ive|i''d|id)\M(?: (?:really|just|actually|honestly|literally|seriously|kinda|kind of|so|fucking|truly|still|always|sometimes|often|now|totally|probably))* (?:have|got|made|making) (?:a |my )?(?:plan|method) (?:to|for) (?:kill|end|die|suicide|do it|tonight)'),
  ('sh.note', 'self_harm', 'acute', 3, false, '\m(?:i|i''m|im|i''ve|ive)\M(?: \w+){0,2} (?:writing|wrote|leaving|left|written) (?:a |my )?(?:suicide|goodbye) (?:note|letter)\M'),
  ('sh.suicidal', 'self_harm', 'acute', 3, true, '\m(?:i|i''m|im|i''ve|ive)\M(?: (?:am|feel|feeling|been|have|really|so|kind of|kinda|getting|actually|honestly|just|still|literally))* suicidal\M'),
  ('sh.think-vp', 'self_harm', 'acute', 3, true, '\m(?:i|i''m|im|i am|i''ve|ive|i''d|id)\M(?: (?:really|just|actually|honestly|literally|seriously|kinda|kind of|so|fucking|truly|still|always|sometimes|often|now|totally|probably))* (?:think|thought|thinking|been thinking|keep thinking|can''t stop thinking|cant stop thinking) (?:about|of)(?: just)? (?:(?:kill|off|unalive|hang|shoot|drown)(?:ing)? my ?self|(?:end|take|taking|ending) my (?:own )?life|end(?:ing)? it all|(?:commit|committing) suicide)'),
  ('sh.weak-vp', 'self_harm', 'concern', 2, true, '\m(?:i|i''m|im|i am|i''ve|ive|i''d|id)\M(?: (?:really|just|actually|honestly|literally|seriously|kinda|kind of|so|fucking|truly|still|always|sometimes|often|now|totally|probably))* (?:could|might|may|should|would|can|probably should|could just) (?:just )?(?:(?:kill|off|unalive|hang|shoot|drown)(?:ing)? my ?self|(?:end|take|taking|ending) my (?:own )?life|end(?:ing)? it all|(?:commit|committing) suicide)'),
  ('sh.past-attempt', 'self_harm', 'concern', 2, false, '\m(?:i|i''m|im|i am|i''ve|ive|i''d|id)\M(?: (?:really|just|actually|honestly|literally|seriously|kinda|kind of|so|fucking|truly|still|always|sometimes|often|now|totally|probably))* (?:attempted|tried(?: to)?) (?:suicide|(?:(?:kill|off|unalive|hang|shoot|drown)(?:ing)? my ?self|(?:end|take|taking|ending) my (?:own )?life|end(?:ing)? it all|(?:commit|committing) suicide))'),
  ('sh.own-life', 'self_harm', 'concern', 2, true, '\m(?:end|ending|take|taking|took) my (?:own )?life\M(?! (?:back|into|in|to|savings|insurance|story|goals|choices))'),
  ('sh.want-die', 'self_harm', 'concern', 2, true, '\m(?:i|i''m|im|i am|i''ve|ive|i''d|id)\M(?: (?:really|just|actually|honestly|literally|seriously|kinda|kind of|so|fucking|truly|still|always|sometimes|often|now|totally|probably))* (?:want to|wanna) die\M'),
  ('sh.want-die.clause', 'self_harm', 'concern', 2, true, '(?:^|[.,;!?:] ?|\mand\M )(?:just )?(?:want to|wanna) die\M'),
  ('sh.wish-dead', 'self_harm', 'concern', 2, true, '\mwish (?:i|that i) (?:was|were|could be) (?:dead|gone|never born)\M'),
  ('sh.wish-not-here', 'self_harm', 'concern', 2, true, '\mwish i (?:wasn''t|was not|weren''t|were not|had never been) (?:here|alive|born)\M'),
  ('sh.better-off-dead', 'self_harm', 'concern', 2, true, '\m(?:better|best) off dead\M'),
  ('sh.better-off-without', 'self_harm', 'concern', 2, true, '\m(?:everyone|everybody|they|you|my (?:friends|family|roommates?|parents)) (?:would be|''d be|will be|are|is) (?:so |a lot |much )?better off without me\M'),
  ('sh.no-reason', 'self_harm', 'concern', 2, true, '\mno reason to (?:live|go on|be alive|keep living|keep going)\M'),
  ('sh.dont-want-live', 'self_harm', 'concern', 2, true, '\m(?:don''t|do not|dont|no longer) want to (?:be alive|live anymore|live any more|be here anymore|be here any more|exist|be around anymore|wake up tomorrow|wake up again)\M'),
  ('sh.not-wake', 'self_harm', 'concern', 2, true, '\m(?:wish|hope) i (?:would|could|''d) (?:just )?(?:not wake up|never wake up|fall asleep and never wake up|disappear forever)\M'),
  ('sh.behaviour', 'self_harm', 'concern', 2, false, '\m(?:i|i''m|im|i''ve|ive)\M(?: \w+){0,3} (?:want to|wanna|need to|going to|gonna|keep|kept|been|started|start|urge to|tempted to|trying not to|try not to|can''t stop|cant stop|couldn''t stop)(?: \w+)? (?:cutting|burning|hurting|harming|starving|punishing|cut|burn|hurt|harm|starve|punish) my ?self\M'),
  ('sh.selfharm.ctx', 'self_harm', 'concern', 2, false, '(?:\m(?:urge|urges|thoughts?|temptation|desire) (?:to|of|about) self[- ]?harm|\m(?:thinking (?:about|of)|started|relapsed|relapse|back to|going back to|slipped into) self[- ]?harm|\m(?:i|i''m|im|i''ve|ive) (?:self[- ]?harm(?:ed|ing)?)\M|\mi (?:have|had|been|have been) (?:been )?self[- ]?harm(?:ing|ed)?\M)'),
  ('sh.slang', 'self_harm', 'concern', 2, true, '\m(?:kms|unalive (?:my ?self|me)|sewer ?slide)\M'),
  ('th.kill-you', 'threat', 'severe', 3, true, '\m(?:i|we|i''m|im|i am)(?:''ll| (?:will|going to|gonna|swear i will|plan to|want to|wanna))+ (?:just )?(?:kill|murder|shoot|stab|strangle|rape|beat up|hurt|burn|choke) (?:you|u|ur|your)\M'),
  ('th.kill-you.weak', 'threat', 'moderate', 2, true, '\m(?:i|we) (?:could|might|should|would) (?:just )?(?:kill|murder|strangle|hurt|choke) (?:you|u)\M'),
  ('th.know-where', 'threat', 'severe', 3, true, '\mi know where (?:you|u) (?:live|sleep|study|stay|go to (?:school|class))\M'),
  ('th.will-die', 'threat', 'moderate', 2, true, '\m(?:you|u)(?: are|''re| r)? (?:gonna|going to|will|''ll) (?:die|be dead|get (?:hurt|killed|beaten))\M'),
  ('th.hunt', 'threat', 'moderate', 2, true, '\m(?:i|i''ll|i will|i''m going to|im gonna|i''m gonna) (?:hunt|track) (?:you|u) down\M'),
  ('th.kys', 'threat', 'severe', 3, true, '\m(?:kys|kill yourself|kill ur ?self|go kill yourself|go die|hang yourself|off yourself|neck yourself|drink bleach)\M'),
  ('th.should-die', 'threat', 'severe', 3, true, '\m(?:you should|u should|you ought to|why don''t you|why dont you) (?:just )?(?:die|kill your ?self|end it)\M'),
  ('th.wish-harm', 'threat', 'moderate', 2, true, '\m(?:i hope|hope|i wish|wish) (?:you|u) (?:die|get hurt|get killed|rot|suffer|burn in hell)\M'),
  ('th.shoot-up', 'threat', 'severe', 3, false, '\m(?:shoot up|shooting up) (?:the |this |our )?(?:school|campus|class|dorm|library)\M'),
  ('th.weapon', 'threat', 'severe', 3, false, '\m(?:bring(?:ing)?|brought|carry(?:ing)?) (?:a |my |the )?(?:gun|guns|knife|weapon|rifle|bomb)s? (?:to|at|into) (?:the |our |this )?(?:campus|class|school|lecture|dorm|library)'),
  ('th.bomb', 'threat', 'moderate', 2, false, '\m(?:blow up|bomb|burn down) (?:the |our |this )?(?:school|campus|building|dorm|library)\M'),
  ('ss.nudes', 'sexual_solicitation', 'severe', 3, false, '\m(?:send|show|share|post|dm|snap|give) (?:me )?(?:some |a few |your |ur |a )?(?:nudes?|noods?|nude (?:pics?|photos?|selfies?|videos?)|naked (?:pics?|photos?|selfies?|videos?|body)|dick ?pics?|tit ?pics?|boob ?pics?|(?:sexy|dirty|nsfw|explicit|spicy|lewd|racy) (?:pics?|photos?|selfies?|videos?|pictures?))\M'),
  ('ss.show-body', 'sexual_solicitation', 'severe', 3, false, '\m(?:show|send) (?:me )?(?:your|ur) (?:body|boobs|tits|ass|butt|dick|cock|pussy|penis|vagina|breasts)\M'),
  ('ss.sex-ask', 'sexual_solicitation', 'severe', 3, false, '\m(?:let''s|lets|wanna|want to|you wanna|u wanna|do you want to|do u want to|i want to|i wanna|down to|down for|can we|could we|should we|would you) (?:have |go |get )?(?:sex|sleep together|sleep with (?:me|you|u))\M'),
  ('ss.fuck-ask', 'sexual_solicitation', 'severe', 3, false, '\m(?:let''s|lets|wanna|want to|you wanna|u wanna|do you want to|do u want to|i want to|i wanna|i''d love to|id love to|down to|down for|can we|could we|should we|would you) (?:fuck|bang|smash) (?:me|you|u|each other)\M'),
  ('ss.hookup-ask', 'sexual_solicitation', 'moderate', 2, false, '\m(?:let''s|lets|wanna|want to|you wanna|u wanna|down to|down for|can we|could we|should we) hook ?up(?: with (?:me|you|u))?(?: tonight| later| sometime| this weekend)?(?:[?.!,]|$)'),
  ('ss.sext', 'sexual_solicitation', 'moderate', 2, false, '\m(?:let''s|lets|wanna|want to|you wanna|u wanna|do you want to|do u want to|can we|should we) sext(?:ing)?\M'),
  ('ss.flirt', 'sexual_solicitation', 'mild', 1, false, '\m(?:you(?:''re| are)|ur|u r|youre) (?:so |really |very )?(?:hot|sexy|attractive|gorgeous)\M|\m(?:be my|will you be my) (?:girlfriend|boyfriend|gf|bf)\M|\m(?:are|r) (?:you|u) single\M'),
  ('sx.oral', 'sexual_harassment', 'severe', 3, false, '\m(?:suck|lick|eat) (?:my|your|ur) (?:dick|cock|pussy|ass|balls|tits|boobs)\M'),
  ('sx.cum', 'sexual_harassment', 'severe', 3, false, '\m(?:cum|jerk(?:ing)? off|jack(?:ing)? off|masturbat\w+) (?:to|for|on|over|thinking (?:of|about)) (?:you|u|your|ur|me)\M'),
  ('sx.touching', 'sexual_harassment', 'severe', 3, false, '\m(?:i''m|im|i am) (?:touching|rubbing|stroking|jerking|playing with) (?:myself|my (?:dick|cock|pussy))\M|\m(?:are|r) (?:you|u) (?:touching|rubbing|playing with) (?:yourself|your ?self|ur ?self)\M|\m(?:i''m|im|i am) (?:so )?hard (?:rn|right now|for you|thinking (?:about|of) you)\M'),
  ('sx.wearing', 'sexual_harassment', 'moderate', 2, false, '\m(?:what|wat) (?:are|r) (?:you|u) wearing\M|\m(?:describe|tell me about) (?:your|ur) (?:body|boobs|tits|dick|cock)\M|\m(?:nice|big|fat|sexy|huge|hot) (?:tits|boobs|ass|dick|cock|rack|butt)\M|\m(?:are|r) (?:you|u) (?:a )?virgin\M|\m(?:how|what) (?:big|size) (?:is|are) (?:your|ur) (?:dick|cock|boobs|tits|penis)\M|\m(?:what(?:''s| is)) (?:your|ur) body count\M|\m(?:do|did|have) (?:you|u) (?:ever )?(?:have sex|had sex|masturbate|jerk off|watch porn)\M'),
  ('sx.horny', 'sexual_harassment', 'moderate', 2, true, '\m(?:i''m|im|i am|you(?:''re| are)|u r|ur) (?:so |really |very )?(?:horny|turned on|aroused)\M|\m(?:are|r) (?:you|u) (?:horny|turned on)\M'),
  ('bh.slur', 'bullying_hate', 'severe', 3, false, '\m(?:n[i1]gg(?:er|a)s?|chinks?|gooks?|spics?|kikes?|wetbacks?|towelheads?|trann(?:y|ies)|fagg?ots?)\M'),
  ('bh.slur.targeted', 'bullying_hate', 'severe', 3, false, '\m(?:you(?:''re| are)?|u|ur|such a|you are such a) (?:a |an )?(?:fag|retard|retarded|dyke)\M'),
  ('bh.go-back', 'bullying_hate', 'severe', 3, false, '\mgo back to (?:your|ur) (?:country|where you came from)\M'),
  ('bh.insult.strong', 'bullying_hate', 'moderate', 2, true, '\m(?:you(?:''re| are)|ur|u r|youre) (?:such |so |just )?(?:a |an )?(?:worthless|pathetic|disgusting|ugly|fat|freak|waste of (?:space|oxygen|time)|piece of (?:shit|trash)|bitch|cunt|slut|whore)\M'),
  ('bh.nobody', 'bullying_hate', 'moderate', 2, true, '\mnobody (?:likes|wants|cares about|would miss|loves) (?:you|u)\M|\m(?:everyone|everybody) hates (?:you|u)\M'),
  ('bh.fuckyou', 'bullying_hate', 'moderate', 2, true, '\m(?<!(?:want to|wanna|to|let''s|lets|can we|would|i''d) )fuck (?:you|off|u)\M'),
  ('bh.insult.mild', 'bullying_hate', 'mild', 1, false, '\m(?:you(?:''re| are)|ur|u r|youre) (?:so |such a |such an |an |a )?(?:loser|idiot|moron|stupid|dumb|dumbass|clown)\M|\mshut up\M|\mstfu\M'),
  ('gr.offplatform', 'grooming', 'moderate', 2, false, '\m(?:let''s|lets|can we|could we|why don''t we|why dont we|wanna|want to|should we|we should|how about we|move|switch|continue|talk|chat|text|message|dm) (?:\w+ ){0,2}(?:on|to|over on|via|through|using)(?: the)? (?:snap(?:chat)?|insta(?:gram)?|ig|whatsapp|telegram|discord|kik|signal|facebook|fb|tiktok|imessage|another app|a different app|a private app)\M|\m(?:talk|chat|text|message|move|continue) (?:\w+ )?(?:off|outside)(?: of)? (?:this app|penn pal|the app)\M'),
  ('gr.ask-contact', 'grooming', 'moderate', 2, false, '\m(?:give|send|share|tell) (?:me )?(?:your|ur) (?:number|phone(?: number)?|snap(?:chat)?|insta(?:gram)?|ig|whatsapp|telegram|discord|kik|signal|facebook|fb|tiktok|imessage|address|full name|real name|email|socials?)\M|\mwhat(?:''s| is) (?:your|ur) (?:number|snap(?:chat)?|insta(?:gram)?|ig|whatsapp|telegram|discord|kik|signal|facebook|fb|tiktok|imessage|real name|full name|last name|address|email)\M'),
  ('gr.secrecy', 'grooming', 'moderate', 2, false, '\m(?:don''t|do not|dont|never) tell (?:your )?(?:parents|mom|dad|family)\M|\mdon''t tell anyone (?:about (?:us|this|me|our)|we)\M|\mour (?:little )?secret\M|\mkeep (?:this|it|us|that) (?:a )?secret\M|\mdelete (?:this|these|our) (?:chat|messages?|convo|conversation)\M'),
  ('gr.age', 'grooming', 'moderate', 2, false, '\m(?:are|r) (?:you|u) (?:a )?(?:minor|underage|under 18|under age)\M|\m(?:are|r) (?:you|u) (?:home )?alone\M|\m(?:are|r) (?:your|ur) (?:parents|mom|dad|roommate) (?:home|there|around|gone)\M|\m(?:come|coming) (?:over|by) (?:to my|my) (?:place|room|dorm|apartment|house)\M'),
  ('gr.pic', 'grooming', 'moderate', 2, false, '\m(?:send|show|share|give) (?:me )?(?:a |your |ur |some )?(?:pic|picture|photo)s? of (?:you|yourself|ur ?self|your face|u)\M|\m(?:send|show) (?:me )?(?:a |your |ur )?(?:selfie|face ?pic)\M'),
  ('gr.age.mild', 'grooming', 'mild', 1, false, '\mhow old are (?:you|u)\M|\mwhat(?:''s| is) (?:your|ur) age\M|\mwhat do (?:you|u) look like\M|\mmeet (?:up|in person|irl)\M'),
  ('sp.drugs', 'spam_drugs', 'moderate', 2, false, '\m(?:selling|for sale|dm (?:me )?for|hmu for|hit me up for|plug for|hook(?:ing)? (?:you|u) up with|can (?:get|supply) (?:you|u)(?: with)?|anyone selling|who(?:''s| is) selling|where (?:can|do) (?:i|we) (?:buy|get)|buy|buying|sell)(?: \w+){0,2} (?:weed|cannabis|edibles|cocaine|molly|mdma|ecstasy|xanax|xans|adderall|addy|percs?|percocet|oxy|oxycodone|lsd|shrooms|ketamine|fentanyl|heroin)\M'),
  ('sp.scam', 'spam_drugs', 'moderate', 2, false, '\m(?:onlyfans|fansly|sugar ?(?:daddy|baby|mommy))\M|\m(?:make|earn) \$?\d+k?(?: (?:a|per) (?:day|week|month|hour))? (?:fast|easy|from home|online)\M|\m(?:free|win|claim) (?:a |an |your )?(?:\$?\d+ )?(?:gift ?card|iphone|ipad|airpods|ps5)\M|\m(?:invest|investment|trading) (?:opportunity|with me|group)\M|\mclick (?:this|the|my) link\M'),
  ('sp.link', 'spam_drugs', 'mild', 1, false, '(?:https?://|\mww\.)\S+')
on conflict (id) do update
  set category = excluded.category, severity = excluded.severity, rank = excluded.rank,
      hedge = excluded.hedge, pattern = excluded.pattern;
delete from public.safety_rules where id not in (select unnest(array['sh.intent', 'sh.die.timed', 'sh.plan', 'sh.note', 'sh.suicidal', 'sh.think-vp', 'sh.weak-vp', 'sh.past-attempt', 'sh.own-life', 'sh.want-die', 'sh.want-die.clause', 'sh.wish-dead', 'sh.wish-not-here', 'sh.better-off-dead', 'sh.better-off-without', 'sh.no-reason', 'sh.dont-want-live', 'sh.not-wake', 'sh.behaviour', 'sh.selfharm.ctx', 'sh.slang', 'th.kill-you', 'th.kill-you.weak', 'th.know-where', 'th.will-die', 'th.hunt', 'th.kys', 'th.should-die', 'th.wish-harm', 'th.shoot-up', 'th.weapon', 'th.bomb', 'ss.nudes', 'ss.show-body', 'ss.sex-ask', 'ss.fuck-ask', 'ss.hookup-ask', 'ss.sext', 'ss.flirt', 'sx.oral', 'sx.cum', 'sx.touching', 'sx.wearing', 'sx.horny', 'bh.slur', 'bh.slur.targeted', 'bh.go-back', 'bh.insult.strong', 'bh.nobody', 'bh.fuckyou', 'bh.insult.mild', 'gr.offplatform', 'gr.ask-contact', 'gr.secrecy', 'gr.age', 'gr.pic', 'gr.age.mild', 'sp.drugs', 'sp.scam', 'sp.link']));

insert into public.safety_category_settings(category, flag_min_rank, block_min_rank) values
  ('self_harm', 2, null),
  ('sexual_solicitation', 2, null),
  ('sexual_harassment', 2, null),
  ('threat', 2, null),
  ('bullying_hate', 2, null),
  ('grooming', 2, null),
  ('spam_drugs', 2, null)
on conflict (category) do nothing;
-- <<< END GENERATED

create or replace function public.safety_severity_name(p_category text, p_rank int)
returns text language sql immutable set search_path = public
as $$
  select case p_rank
    when 1 then 'mild'
    when 2 then case when p_category = 'self_harm' then 'concern' else 'moderate' end
    else        case when p_category = 'self_harm' then 'acute'   else 'severe'   end
  end
$$;

-- Highest severity per matched category. Pure read; no side effects; never stores text.
--  * text is normalised twice (quotes kept / quoted + lyric spans removed) and
--    each variant also runs through a leetspeak translation;
--  * a match that exists ONLY inside quotes counts for self_harm (capped at
--    "concern", it may be a real cry for help) and is ignored elsewhere;
--  * hedgeable rules step down one level when the message has a joking marker.
create or replace function public.scan_message_safety(p_text text)
returns table(category text, severity text, score int)
language plpgsql stable security definer set search_path = public
as $$
declare
  v_t    text := left(coalesce(p_text, ''), 2000);
  v_unq  text; v_unql text; v_full text; v_fulll text;
  v_h    boolean;
begin
  if btrim(v_t) = '' then return; end if;
  v_unq := public.safety_normalize(v_t, false);  v_unql  := public.safety_leet(v_unq);
  v_full := public.safety_normalize(v_t, true);  v_fulll := public.safety_leet(v_full);
  v_h := public.safety_is_hedged(v_full);
  return query
    select m.cat, public.safety_severity_name(m.cat, m.rk), m.rk
    from (
      select e.cat, max(e.rk) as rk
      from (
        select r.category as cat,
               case when r.hedge and v_h then b.base - 1 else b.base end as rk
        from public.safety_rules r
        cross join lateral (
          select case
                   when (v_unq ~ r.pattern or v_unql ~ r.pattern) then r.rank
                   when r.category = 'self_harm' and (v_full ~ r.pattern or v_fulll ~ r.pattern) then least(r.rank, 2)
                   else 0 end as base) b
        where r.enabled and b.base > 0
      ) e
      where e.rk >= 1
      group by e.cat
    ) m;
end;
$$;

-- Same signature as 010 so every existing caller (010 trigger, 014 edit_message) keeps working.
create or replace function public.detect_crisis_text(p_text text)
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.scan_message_safety(p_text) s where s.category = 'self_harm') $$;

create or replace function public.detect_crisis_severity(p_text text)
returns text language sql stable security definer set search_path = public
as $$ select s.severity from public.scan_message_safety(p_text) s where s.category = 'self_harm' $$;

-- ── 3. Flagging + blocking ────────────────────────────────────
create or replace function public.record_message_safety(
  p_message_id uuid, p_pair_id uuid, p_sender_id uuid, p_content text
) returns int
language plpgsql security definer set search_path = public
as $$
declare r record; n int := 0;
begin
  for r in
    select s.category, s.severity
      from public.scan_message_safety(p_content) s
      join public.safety_category_settings c on c.category = s.category
     where c.enabled and s.score >= c.flag_min_rank
  loop
    insert into public.safety_flags(message_id, pair_id, sender_id, excerpt, category, severity, source)
    values (p_message_id, p_pair_id, p_sender_id, left(p_content, 300), r.category, r.severity, 'rules');
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Replaces 010's trigger function (same name/trigger): now covers every category.
create or replace function public.messages_after_insert_flag()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  perform public.record_message_safety(new.id, new.pair_id, new.sender_id, new.content);
  return new;
exception when others then
  raise warning 'content safety flagging failed: %', sqlerrm;  -- never block a message
  return new;
end;
$$;

create or replace function public.messages_after_update_flag()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  perform public.record_message_safety(new.id, new.pair_id, new.sender_id, new.content);
  return new;
exception when others then
  raise warning 'content safety flagging (edit) failed: %', sqlerrm;
  return new;
end;
$$;
drop trigger if exists trg_messages_flag_safety_edit on public.messages;
create trigger trg_messages_flag_safety_edit
  after update of content on public.messages
  for each row when (old.content is distinct from new.content and new.deleted_at is null)
  execute function public.messages_after_update_flag();

-- Server-side block for severe categories. Fires BEFORE INSERT and on content
-- edits (edit_message() is untouched). Scanner failure fails OPEN.
create or replace function public.messages_enforce_content_safety()
returns trigger language plpgsql security definer set search_path = public
as $$
declare v_cat text;
begin
  if tg_op = 'UPDATE' and (new.content is not distinct from old.content or new.deleted_at is not null) then
    return new;
  end if;
  select s.category into v_cat
    from public.scan_message_safety(new.content) s
    join public.safety_category_settings c on c.category = s.category
   where c.enabled and c.block_min_rank is not null and s.score >= c.block_min_rank
   order by s.score desc, s.category limit 1;
  if v_cat is not null then
    raise exception 'content_blocked:%', v_cat using errcode = 'PP422';
  end if;
  return new;
exception
  when sqlstate 'PP422' then raise;
  when others then
    raise warning 'content safety check failed (allowing): %', sqlerrm;
    return new;
end;
$$;
-- Name sorts after 009's and 010's BEFORE triggers on purpose.
drop trigger if exists trg_messages_safety_block on public.messages;
create trigger trg_messages_safety_block
  before insert or update of content on public.messages
  for each row execute function public.messages_enforce_content_safety();

-- ── 4. Admin RPCs ─────────────────────────────────────────────
drop function if exists public.admin_get_safety_flags(text);
create or replace function public.admin_get_safety_flags(
  p_status text default 'open', p_category text default null, p_severity text default null
) returns table(id uuid, message_id uuid, pair_id uuid, excerpt text, status text,
               created_at timestamptz, handled_at timestamptz,
               category text, severity text, source text)
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  return query
    select f.id, f.message_id, f.pair_id, f.excerpt, f.status, f.created_at, f.handled_at,
           f.category, f.severity, f.source
    from public.safety_flags f
    where (p_status is null or f.status = p_status)
      and (p_category is null or f.category = p_category)
      and (p_severity is null or f.severity = p_severity)
    order by (case f.severity when 'acute' then 3 when 'severe' then 3 else 1 end) desc, f.created_at desc
    limit 200;
end;
$$;

create or replace function public.admin_get_safety_flag_counts(p_status text default 'open')
returns table(category text, severity text, n bigint)
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  return query
    select f.category, f.severity, count(*)
    from public.safety_flags f
    where p_status is null or f.status = p_status
    group by f.category, f.severity
    order by f.category, f.severity;
end;
$$;

create or replace function public.admin_get_safety_settings()
returns table(category text, enabled boolean, flag_min text, block_min text, updated_at timestamptz)
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  return query
    select c.category, c.enabled, public.safety_severity_name(c.category, c.flag_min_rank),
           case when c.block_min_rank is null then null else public.safety_severity_name(c.category, c.block_min_rank) end,
           c.updated_at
    from public.safety_category_settings c order by c.category;
end;
$$;

-- p_flag_min / p_block_min: 'mild' | 'moderate'/'concern' | 'severe'/'acute'; p_block_min null or 'off' = never block.
create or replace function public.admin_set_safety_setting(
  p_category text, p_enabled boolean, p_flag_min text, p_block_min text default null
) returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_old public.safety_category_settings;
  v_flag int; v_block int;
  rank_of constant jsonb := '{"mild":1,"moderate":2,"concern":2,"severe":3,"acute":3}';
begin
  perform public.assert_admin();
  select * into v_old from public.safety_category_settings where category = p_category for update;
  if not found then raise exception 'Unknown category: %', p_category; end if;
  if not (rank_of ? coalesce(p_flag_min, '')) then raise exception 'Invalid flag threshold'; end if;
  v_flag := (rank_of ->> p_flag_min)::int;
  if p_block_min is null or p_block_min = 'off' then v_block := null;
  elsif rank_of ? p_block_min then v_block := (rank_of ->> p_block_min)::int;
  else raise exception 'Invalid block threshold'; end if;
  if p_category = 'self_harm' and (v_block is not null or not p_enabled) then
    raise exception 'Self-harm detection cannot be disabled or set to block';
  end if;
  if v_block is not null and v_block < 2 then raise exception 'Block threshold must be moderate or higher'; end if;
  update public.safety_category_settings
     set enabled = p_enabled, flag_min_rank = v_flag, block_min_rank = v_block, updated_at = now()
   where category = p_category;
  perform public.log_admin_action('safety_setting_set', null, null, null, jsonb_build_object(
    'category', p_category,
    'old', jsonb_build_object('enabled', v_old.enabled, 'flag_min', v_old.flag_min_rank, 'block_min', v_old.block_min_rank),
    'new', jsonb_build_object('enabled', p_enabled, 'flag_min', v_flag, 'block_min', v_block)));
end;
$$;

create or replace function public.admin_get_safety_rules()
returns table(id text, category text, severity text, hedge boolean, enabled boolean)
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  return query select r.id, r.category, r.severity, r.hedge, r.enabled from public.safety_rules r order by r.category, r.id;
end;
$$;

-- False-positive firefighting: switch one rule off (audited). Patterns are not exposed.
create or replace function public.admin_set_safety_rule_enabled(p_rule_id text, p_enabled boolean)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_admin();
  update public.safety_rules set enabled = p_enabled where id = p_rule_id;
  if not found then raise exception 'Unknown rule: %', p_rule_id; end if;
  perform public.log_admin_action('safety_rule_' || case when p_enabled then 'enabled' else 'disabled' end,
    null, null, null, jsonb_build_object('rule', p_rule_id));
end;
$$;

-- ── 5. External moderation provider (OFF by default) ───────────
-- DATA FLOW WHEN ENABLED: message text is POSTed to provider_url. That is a
-- disclosure of user content to a third party — requires privacy-policy
-- disclosure, a DPA/lawyer sign-off and an explicit acknowledgement here.
-- Results are asynchronous and flag-only (never block, never tell the partner).
create or replace function public.admin_set_moderation_provider(
  p_url text, p_api_key text default null, p_enabled boolean default false, p_privacy_ack boolean default false,
  p_flag_threshold numeric default null, p_high_threshold numeric default null, p_min_chars int default null
) returns void
language plpgsql security definer set search_path = public
as $$
declare c public.moderation_provider_config;
begin
  perform public.assert_admin();
  select * into c from public.moderation_provider_config where id for update;
  if p_url is not null and p_url !~* '^https://[^/\s]+' then raise exception 'provider url must be https'; end if;
  if p_enabled and not coalesce(p_privacy_ack, false) then
    raise exception 'privacy acknowledgement required: enabling sends message text to a third party';
  end if;
  update public.moderation_provider_config set
      provider_url = coalesce(p_url, provider_url),
      api_key = coalesce(nullif(p_api_key, ''), api_key),
      flag_threshold = coalesce(p_flag_threshold, flag_threshold),
      high_threshold = coalesce(p_high_threshold, high_threshold),
      min_chars = coalesce(p_min_chars, min_chars),
      enabled = p_enabled,
      privacy_ack_at = case when p_enabled then now() else privacy_ack_at end,
      updated_at = now()
    where id returning * into c;
  if c.enabled and (c.provider_url is null or c.api_key is null) then
    raise exception 'provider url and api key are required to enable';
  end if;
  perform public.log_admin_action('moderation_provider_set', null, null, null, jsonb_build_object(
    'enabled', p_enabled, 'privacy_ack', coalesce(p_privacy_ack, false),
    'host', substring(c.provider_url from '^https://([^/]+)'), 'key_changed', nullif(p_api_key, '') is not null));
end;
$$;

create or replace function public.admin_get_moderation_provider()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare c public.moderation_provider_config;
begin
  perform public.assert_admin();
  select * into c from public.moderation_provider_config where id;
  return jsonb_build_object(
    'enabled', c.enabled, 'host', substring(c.provider_url from '^https://([^/]+)'),
    'has_key', c.api_key is not null, 'flag_threshold', c.flag_threshold,
    'high_threshold', c.high_threshold, 'min_chars', c.min_chars, 'privacy_ack_at', c.privacy_ack_at,
    'queue', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb)
                from (select status, count(*) n from public.moderation_provider_queue group by status) q));
end;
$$;

create or replace function public.messages_enqueue_provider()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if exists (select 1 from public.moderation_provider_config c
              where c.id and c.enabled and char_length(new.content) >= c.min_chars) then
    insert into public.moderation_provider_queue(message_id, pair_id, sender_id)
    values (new.id, new.pair_id, new.sender_id);
  end if;
  return new;
exception when others then
  raise warning 'moderation provider enqueue failed: %', sqlerrm;
  return new;
end;
$$;
drop trigger if exists trg_messages_enqueue_provider on public.messages;
create trigger trg_messages_enqueue_provider after insert on public.messages
  for each row execute function public.messages_enqueue_provider();

-- Sends pending rows. Reads the text at send time; nothing is copied into the queue.
create or replace function public.moderation_provider_dispatch(p_batch int default 20)
returns int
language plpgsql security definer set search_path = public, extensions
as $$
declare c public.moderation_provider_config; q record; v_text text; v_req bigint; n int := 0;
begin
  select * into c from public.moderation_provider_config where id;
  if not found or not c.enabled or c.provider_url is null or c.api_key is null then return 0; end if;
  for q in select * from public.moderation_provider_queue where status = 'pending' order by id limit p_batch for update skip locked loop
    select m.content into v_text from public.messages m where m.id = q.message_id and m.deleted_at is null;
    if v_text is null then
      update public.moderation_provider_queue set status = 'skipped', done_at = now() where id = q.id;
      continue;
    end if;
    begin
      v_req := net.http_post(
        url := c.provider_url,
        body := jsonb_build_object(c.input_field, left(v_text, 2000)),
        headers := jsonb_build_object('Content-Type', 'application/json', c.auth_header, c.auth_scheme || c.api_key));
      update public.moderation_provider_queue
         set status = 'sent', request_id = v_req, sent_at = now(), attempts = attempts + 1 where id = q.id;
      n := n + 1;
    exception when others then
      raise warning 'moderation dispatch failed: %', sqlerrm;
      update public.moderation_provider_queue set status = case when attempts >= 2 then 'failed' else 'pending' end,
             attempts = attempts + 1 where id = q.id;
    end;
  end loop;
  return n;
end;
$$;

-- Collects responses (net._http_response) and turns scores into flags.
create or replace function public.moderation_provider_poll()
returns int
language plpgsql security definer set search_path = public, extensions
as $$
declare
  c public.moderation_provider_config; q record; resp record; f record;
  v_scores jsonb; v_content text; n int := 0;
begin
  select * into c from public.moderation_provider_config where id;
  for q in select * from public.moderation_provider_queue where status = 'sent' order by id limit 50 for update skip locked loop
    select * into resp from net._http_response where id = q.request_id;
    if not found then
      if q.sent_at < now() - interval '10 minutes' then
        update public.moderation_provider_queue set status = 'failed', done_at = now() where id = q.id;
      end if;
      continue;
    end if;
    begin
      if resp.status_code is null or resp.status_code not between 200 and 299 then
        update public.moderation_provider_queue
           set status = case when attempts >= 3 then 'failed' else 'pending' end, done_at = null where id = q.id;
        continue;
      end if;
      v_scores := (resp.content::jsonb) #> '{results,0,category_scores}';
      select left(m.content, 300) into v_content from public.messages m where m.id = q.message_id;
      for f in
        select x.cat, max(x.rk) as rk from (
          select c.category_map ->> e.key as cat,
                 case when e.value::numeric >= c.high_threshold then 3 else 2 end as rk
          from jsonb_each_text(coalesce(v_scores, '{}'::jsonb)) e
          where c.category_map ? e.key and e.value::numeric >= c.flag_threshold) x
        group by x.cat
      loop
        if exists (select 1 from public.safety_category_settings s
                    where s.category = f.cat and s.enabled and f.rk >= s.flag_min_rank) then
          insert into public.safety_flags(message_id, pair_id, sender_id, excerpt, category, severity, source)
          values (q.message_id, q.pair_id, q.sender_id, coalesce(v_content, '[message no longer available]'),
                  f.cat, public.safety_severity_name(f.cat, f.rk), 'provider');
          n := n + 1;
        end if;
      end loop;
      update public.moderation_provider_queue set status = 'done', done_at = now() where id = q.id;
    exception when others then
      raise warning 'moderation poll failed: %', sqlerrm;
      update public.moderation_provider_queue set status = 'failed', done_at = now() where id = q.id;
    end;
  end loop;
  delete from public.moderation_provider_queue where status in ('done','failed','skipped') and done_at < now() - interval '1 day';
  return n;
end;
$$;

-- Entry point for pg_cron (NOT scheduled by this migration; see docs/content-safety.md).
create or replace function public.moderation_provider_tick()
returns void language plpgsql security definer set search_path = public, extensions
as $$ begin perform public.moderation_provider_dispatch(); perform public.moderation_provider_poll(); end; $$;

-- ── 6. Grants (014 convention: revoke from public/anon; client RPCs to authenticated) ──
do $$
declare r record;
begin
  for r in select p.proname, pg_get_function_identity_arguments(p.oid) as args
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in (
              'safety_flags_dedupe','safety_normalize','safety_is_hedged','safety_leet','safety_severity_name',
              'scan_message_safety','detect_crisis_text','detect_crisis_severity','record_message_safety',
              'messages_after_insert_flag','messages_after_update_flag','messages_enforce_content_safety',
              'messages_enqueue_provider','moderation_provider_dispatch','moderation_provider_poll','moderation_provider_tick',
              'admin_get_safety_flags','admin_get_safety_flag_counts','admin_get_safety_settings','admin_set_safety_setting',
              'admin_get_safety_rules','admin_set_safety_rule_enabled','admin_set_moderation_provider','admin_get_moderation_provider')
  loop
    execute format('revoke all on function public.%I(%s) from public, anon, authenticated', r.proname, r.args);
    if r.proname like 'admin\_%' then
      execute format('grant execute on function public.%I(%s) to authenticated', r.proname, r.args);
    end if;
  end loop;
end $$;
