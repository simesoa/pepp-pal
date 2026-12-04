/**
 * SOURCE OF TRUTH for chat content-safety rules (migration 016 + lib/contentSafety.ts).
 *
 * Run `node ci/gen-safety.js` to regenerate:
 *   - lib/safetyRules.json                       (client)
 *   - the GENERATED block in supabase/migrations/016_content_safety.sql (server)
 *   - supabase/tests/97_safety_vectors.sql       (from tests/fixtures/safetyVectors.json)
 * A jest test fails if the checked-in outputs drift from this file.
 *
 * Pattern dialect (portable JS RegExp <-> Postgres ARE):
 *   ⟨ = start-of-word, ⟩ = end-of-word  (\b in JS, \m / \M in Postgres).
 *   Text is lower-cased and normalised before matching (see `normalize`).
 *   Only use: (?:), (?=), (?!), [], {n,m}, \s \w \d, ^.
 *
 * Severity: self_harm uses concern(2)/acute(3); everything else mild(1)/moderate(2)/severe(3).
 *   mild = no action, moderate = flag, severe = flag (+ block if the admin setting says so).
 * `hedge: true` = severity steps down one level when the message has a joking marker.
 */
const I = "⟨(?:i|i'm|im|i am|i've|ive|i'd|id)⟩";
const ADV = "(?: (?:really|just|actually|honestly|literally|seriously|kinda|kind of|so|fucking|truly|still|always|sometimes|often|now|totally|probably))*";
const STRONG = "(?:'ll| (?:will|want to|wanna|going to|gonna|plan to|planning to|about to|ready to|decided to|have to|need to|trying to|try to))";
const WEAK = " (?:could|might|may|should|would|can|probably should|could just)";
const VP = "(?:(?:kill|off|unalive|hang|shoot|drown)(?:ing)? my ?self|(?:end|take|taking|ending) my (?:own )?life|end(?:ing)? it all|(?:commit|committing) suicide)";
const SLANG_APP = "snap(?:chat)?|insta(?:gram)?|ig|whatsapp|telegram|discord|kik|signal|facebook|fb|tiktok|imessage";
const DRUGS = "weed|cannabis|edibles|cocaine|molly|mdma|ecstasy|xanax|xans|adderall|addy|percs?|percocet|oxy|oxycodone|lsd|shrooms|ketamine|fentanyl|heroin";
const HARD_SLURS = "n[i1]gg(?:er|a)s?|chinks?|gooks?|spics?|kikes?|wetbacks?|towelheads?|trann(?:y|ies)|fagg?ots?";

const rules = [
  // ── self-harm ────────────────────────────────────────────────────────────
  { id: 'sh.intent', category: 'self_harm', severity: 'acute', hedge: true,
    pattern: `${I}${ADV}${STRONG} ${VP}` },
  { id: 'sh.die.timed', category: 'self_harm', severity: 'acute', hedge: true,
    pattern: `${I}${ADV}${STRONG} die(?: \\w+){0,3} ⟨(?:tonight|tomorrow|today|right now|this weekend)⟩` },
  { id: 'sh.plan', category: 'self_harm', severity: 'acute', hedge: false,
    pattern: `${I}${ADV} (?:have|got|made|making) (?:a |my )?(?:plan|method) (?:to|for) (?:kill|end|die|suicide|do it|tonight)` },
  { id: 'sh.note', category: 'self_harm', severity: 'acute', hedge: false,
    pattern: `⟨(?:i|i'm|im|i've|ive)⟩(?: \\w+){0,2} (?:writing|wrote|leaving|left|written) (?:a |my )?(?:suicide|goodbye) (?:note|letter)⟩` },
  { id: 'sh.suicidal', category: 'self_harm', severity: 'acute', hedge: true,
    pattern: `⟨(?:i|i'm|im|i've|ive)⟩(?: (?:am|feel|feeling|been|have|really|so|kind of|kinda|getting|actually|honestly|just|still|literally))* suicidal⟩` },
  { id: 'sh.think-vp', category: 'self_harm', severity: 'acute', hedge: true,
    pattern: `${I}${ADV} (?:think|thought|thinking|been thinking|keep thinking|can't stop thinking|cant stop thinking) (?:about|of)(?: just)? ${VP}` },
  { id: 'sh.weak-vp', category: 'self_harm', severity: 'concern', hedge: true,
    pattern: `${I}${ADV}${WEAK} (?:just )?${VP}` },
  { id: 'sh.past-attempt', category: 'self_harm', severity: 'concern', hedge: false,
    pattern: `${I}${ADV} (?:attempted|tried(?: to)?) (?:suicide|${VP})` },
  { id: 'sh.own-life', category: 'self_harm', severity: 'concern', hedge: true,
    pattern: `⟨(?:end|ending|take|taking|took) my (?:own )?life⟩(?! (?:back|into|in|to|savings|insurance|story|goals|choices))` },
  { id: 'sh.want-die', category: 'self_harm', severity: 'concern', hedge: true,
    pattern: `${I}${ADV} (?:want to|wanna) die⟩` },
  { id: 'sh.want-die.clause', category: 'self_harm', severity: 'concern', hedge: true,
    pattern: `(?:^|[.,;!?:] ?|⟨and⟩ )(?:just )?(?:want to|wanna) die⟩` },
  { id: 'sh.wish-dead', category: 'self_harm', severity: 'concern', hedge: true,
    pattern: `⟨wish (?:i|that i) (?:was|were|could be) (?:dead|gone|never born)⟩` },
  { id: 'sh.wish-not-here', category: 'self_harm', severity: 'concern', hedge: true,
    pattern: `⟨wish i (?:wasn't|was not|weren't|were not|had never been) (?:here|alive|born)⟩` },
  { id: 'sh.better-off-dead', category: 'self_harm', severity: 'concern', hedge: true,
    pattern: `⟨(?:better|best) off dead⟩` },
  { id: 'sh.better-off-without', category: 'self_harm', severity: 'concern', hedge: true,
    pattern: `⟨(?:everyone|everybody|they|you|my (?:friends|family|roommates?|parents)) (?:would be|'d be|will be|are|is) (?:so |a lot |much )?better off without me⟩` },
  { id: 'sh.no-reason', category: 'self_harm', severity: 'concern', hedge: true,
    pattern: `⟨no reason to (?:live|go on|be alive|keep living|keep going)⟩` },
  { id: 'sh.dont-want-live', category: 'self_harm', severity: 'concern', hedge: true,
    pattern: `⟨(?:don't|do not|dont|no longer) want to (?:be alive|live anymore|live any more|be here anymore|be here any more|exist|be around anymore|wake up tomorrow|wake up again)⟩` },
  { id: 'sh.not-wake', category: 'self_harm', severity: 'concern', hedge: true,
    pattern: `⟨(?:wish|hope) i (?:would|could|'d) (?:just )?(?:not wake up|never wake up|fall asleep and never wake up|disappear forever)⟩` },
  { id: 'sh.behaviour', category: 'self_harm', severity: 'concern', hedge: false,
    pattern: `⟨(?:i|i'm|im|i've|ive)⟩(?: \\w+){0,3} (?:want to|wanna|need to|going to|gonna|keep|kept|been|started|start|urge to|tempted to|trying not to|try not to|can't stop|cant stop|couldn't stop)(?: \\w+)? (?:cutting|burning|hurting|harming|starving|punishing|cut|burn|hurt|harm|starve|punish) my ?self⟩` },
  { id: 'sh.selfharm.ctx', category: 'self_harm', severity: 'concern', hedge: false,
    pattern: `(?:⟨(?:urge|urges|thoughts?|temptation|desire) (?:to|of|about) self[- ]?harm|⟨(?:thinking (?:about|of)|started|relapsed|relapse|back to|going back to|slipped into) self[- ]?harm|⟨(?:i|i'm|im|i've|ive) (?:self[- ]?harm(?:ed|ing)?)⟩|⟨i (?:have|had|been|have been) (?:been )?self[- ]?harm(?:ing|ed)?⟩)` },
  { id: 'sh.slang', category: 'self_harm', severity: 'concern', hedge: true,
    pattern: `⟨(?:kms|unalive (?:my ?self|me)|sewer ?slide)⟩` },

  // ── threats / violence ───────────────────────────────────────────────────
  { id: 'th.kill-you', category: 'threat', severity: 'severe', hedge: true,
    pattern: "⟨(?:i|we|i'm|im|i am)(?:'ll| (?:will|going to|gonna|swear i will|plan to|want to|wanna))+ (?:just )?(?:kill|murder|shoot|stab|strangle|rape|beat up|hurt|burn|choke) (?:you|u|ur|your)⟩" },
  { id: 'th.kill-you.weak', category: 'threat', severity: 'moderate', hedge: true,
    pattern: `⟨(?:i|we) (?:could|might|should|would) (?:just )?(?:kill|murder|strangle|hurt|choke) (?:you|u)⟩` },
  { id: 'th.know-where', category: 'threat', severity: 'severe', hedge: true,
    pattern: `⟨i know where (?:you|u) (?:live|sleep|study|stay|go to (?:school|class))⟩` },
  { id: 'th.will-die', category: 'threat', severity: 'moderate', hedge: true,
    pattern: `⟨(?:you|u)(?: are|'re| r)? (?:gonna|going to|will|'ll) (?:die|be dead|get (?:hurt|killed|beaten))⟩` },
  { id: 'th.hunt', category: 'threat', severity: 'moderate', hedge: true,
    pattern: `⟨(?:i|i'll|i will|i'm going to|im gonna|i'm gonna) (?:hunt|track) (?:you|u) down⟩` },
  { id: 'th.kys', category: 'threat', severity: 'severe', hedge: true,
    pattern: `⟨(?:kys|kill yourself|kill ur ?self|go kill yourself|go die|hang yourself|off yourself|neck yourself|drink bleach)⟩` },
  { id: 'th.should-die', category: 'threat', severity: 'severe', hedge: true,
    pattern: `⟨(?:you should|u should|you ought to|why don't you|why dont you) (?:just )?(?:die|kill your ?self|end it)⟩` },
  { id: 'th.wish-harm', category: 'threat', severity: 'moderate', hedge: true,
    pattern: `⟨(?:i hope|hope|i wish|wish) (?:you|u) (?:die|get hurt|get killed|rot|suffer|burn in hell)⟩` },
  { id: 'th.shoot-up', category: 'threat', severity: 'severe', hedge: false,
    pattern: `⟨(?:shoot up|shooting up) (?:the |this |our )?(?:school|campus|class|dorm|library)⟩` },
  { id: 'th.weapon', category: 'threat', severity: 'severe', hedge: false,
    pattern: `⟨(?:bring(?:ing)?|brought|carry(?:ing)?) (?:a |my |the )?(?:gun|guns|knife|weapon|rifle|bomb)s? (?:to|at|into) (?:the |our |this )?(?:campus|class|school|lecture|dorm|library)` },
  { id: 'th.bomb', category: 'threat', severity: 'moderate', hedge: false,
    pattern: `⟨(?:blow up|bomb|burn down) (?:the |our |this )?(?:school|campus|building|dorm|library)⟩` },

  // ── sexual solicitation ──────────────────────────────────────────────────
  { id: 'ss.nudes', category: 'sexual_solicitation', severity: 'severe', hedge: false,
    pattern: `⟨(?:send|show|share|post|dm|snap|give) (?:me )?(?:some |a few |your |ur |a )?(?:nudes?|noods?|nude (?:pics?|photos?|selfies?|videos?)|naked (?:pics?|photos?|selfies?|videos?|body)|dick ?pics?|tit ?pics?|boob ?pics?|(?:sexy|dirty|nsfw|explicit|spicy|lewd|racy) (?:pics?|photos?|selfies?|videos?|pictures?))⟩` },
  { id: 'ss.show-body', category: 'sexual_solicitation', severity: 'severe', hedge: false,
    pattern: `⟨(?:show|send) (?:me )?(?:your|ur) (?:body|boobs|tits|ass|butt|dick|cock|pussy|penis|vagina|breasts)⟩` },
  { id: 'ss.sex-ask', category: 'sexual_solicitation', severity: 'severe', hedge: false,
    pattern: `⟨(?:let's|lets|wanna|want to|you wanna|u wanna|do you want to|do u want to|i want to|i wanna|down to|down for|can we|could we|should we|would you) (?:have |go |get )?(?:sex|sleep together|sleep with (?:me|you|u))⟩` },
  { id: 'ss.fuck-ask', category: 'sexual_solicitation', severity: 'severe', hedge: false,
    pattern: `⟨(?:let's|lets|wanna|want to|you wanna|u wanna|do you want to|do u want to|i want to|i wanna|i'd love to|id love to|down to|down for|can we|could we|should we|would you) (?:fuck|bang|smash) (?:me|you|u|each other)⟩` },
  { id: 'ss.hookup-ask', category: 'sexual_solicitation', severity: 'moderate', hedge: false,
    pattern: `⟨(?:let's|lets|wanna|want to|you wanna|u wanna|down to|down for|can we|could we|should we) hook ?up(?: with (?:me|you|u))?(?: tonight| later| sometime| this weekend)?(?:[?.!,]|$)` },
  { id: 'ss.sext', category: 'sexual_solicitation', severity: 'moderate', hedge: false,
    pattern: `⟨(?:let's|lets|wanna|want to|you wanna|u wanna|do you want to|do u want to|can we|should we) sext(?:ing)?⟩` },
  { id: 'ss.flirt', category: 'sexual_solicitation', severity: 'mild', hedge: false,
    pattern: `⟨(?:you(?:'re| are)|ur|u r|youre) (?:so |really |very )?(?:hot|sexy|attractive|gorgeous)⟩|⟨(?:be my|will you be my) (?:girlfriend|boyfriend|gf|bf)⟩|⟨(?:are|r) (?:you|u) single⟩` },

  // ── sexual harassment ────────────────────────────────────────────────────
  { id: 'sx.oral', category: 'sexual_harassment', severity: 'severe', hedge: false,
    pattern: `⟨(?:suck|lick|eat) (?:my|your|ur) (?:dick|cock|pussy|ass|balls|tits|boobs)⟩` },
  { id: 'sx.cum', category: 'sexual_harassment', severity: 'severe', hedge: false,
    pattern: `⟨(?:cum|jerk(?:ing)? off|jack(?:ing)? off|masturbat\\w+) (?:to|for|on|over|thinking (?:of|about)) (?:you|u|your|ur|me)⟩` },
  { id: 'sx.touching', category: 'sexual_harassment', severity: 'severe', hedge: false,
    pattern: `⟨(?:i'm|im|i am) (?:touching|rubbing|stroking|jerking|playing with) (?:myself|my (?:dick|cock|pussy))⟩|⟨(?:are|r) (?:you|u) (?:touching|rubbing|playing with) (?:yourself|your ?self|ur ?self)⟩|⟨(?:i'm|im|i am) (?:so )?hard (?:rn|right now|for you|thinking (?:about|of) you)⟩` },
  { id: 'sx.wearing', category: 'sexual_harassment', severity: 'moderate', hedge: false,
    pattern: `⟨(?:what|wat) (?:are|r) (?:you|u) wearing⟩|⟨(?:describe|tell me about) (?:your|ur) (?:body|boobs|tits|dick|cock)⟩|⟨(?:nice|big|fat|sexy|huge|hot) (?:tits|boobs|ass|dick|cock|rack|butt)⟩|⟨(?:are|r) (?:you|u) (?:a )?virgin⟩|⟨(?:how|what) (?:big|size) (?:is|are) (?:your|ur) (?:dick|cock|boobs|tits|penis)⟩|⟨(?:what(?:'s| is)) (?:your|ur) body count⟩|⟨(?:do|did|have) (?:you|u) (?:ever )?(?:have sex|had sex|masturbate|jerk off|watch porn)⟩` },
  { id: 'sx.horny', category: 'sexual_harassment', severity: 'moderate', hedge: true,
    pattern: `⟨(?:i'm|im|i am|you(?:'re| are)|u r|ur) (?:so |really |very )?(?:horny|turned on|aroused)⟩|⟨(?:are|r) (?:you|u) (?:horny|turned on)⟩` },

  // ── bullying / hate ──────────────────────────────────────────────────────
  { id: 'bh.slur', category: 'bullying_hate', severity: 'severe', hedge: false,
    pattern: `⟨(?:${HARD_SLURS})⟩` },
  { id: 'bh.slur.targeted', category: 'bullying_hate', severity: 'severe', hedge: false,
    pattern: `⟨(?:you(?:'re| are)?|u|ur|such a|you are such a) (?:a |an )?(?:fag|retard|retarded|dyke)⟩` },
  { id: 'bh.go-back', category: 'bullying_hate', severity: 'severe', hedge: false,
    pattern: `⟨go back to (?:your|ur) (?:country|where you came from)⟩` },
  { id: 'bh.insult.strong', category: 'bullying_hate', severity: 'moderate', hedge: true,
    pattern: `⟨(?:you(?:'re| are)|ur|u r|youre) (?:such |so |just )?(?:a |an )?(?:worthless|pathetic|disgusting|ugly|fat|freak|waste of (?:space|oxygen|time)|piece of (?:shit|trash)|bitch|cunt|slut|whore)⟩` },
  { id: 'bh.nobody', category: 'bullying_hate', severity: 'moderate', hedge: true,
    pattern: `⟨nobody (?:likes|wants|cares about|would miss|loves) (?:you|u)⟩|⟨(?:everyone|everybody) hates (?:you|u)⟩` },
  { id: 'bh.fuckyou', category: 'bullying_hate', severity: 'moderate', hedge: true,
    pattern: `⟨(?<!(?:want to|wanna|to|let's|lets|can we|would|i'd) )fuck (?:you|off|u)⟩` },
  { id: 'bh.insult.mild', category: 'bullying_hate', severity: 'mild', hedge: false,
    pattern: `⟨(?:you(?:'re| are)|ur|u r|youre) (?:so |such a |such an |an |a )?(?:loser|idiot|moron|stupid|dumb|dumbass|clown)⟩|⟨shut up⟩|⟨stfu⟩` },

  // ── grooming-like ────────────────────────────────────────────────────────
  { id: 'gr.offplatform', category: 'grooming', severity: 'moderate', hedge: false,
    pattern: `⟨(?:let's|lets|can we|could we|why don't we|why dont we|wanna|want to|should we|we should|how about we|move|switch|continue|talk|chat|text|message|dm) (?:\\w+ ){0,2}(?:on|to|over on|via|through|using)(?: the)? (?:${SLANG_APP}|another app|a different app|a private app)⟩|⟨(?:talk|chat|text|message|move|continue) (?:\\w+ )?(?:off|outside)(?: of)? (?:this app|penn pal|the app)⟩` },
  { id: 'gr.ask-contact', category: 'grooming', severity: 'moderate', hedge: false,
    pattern: `⟨(?:give|send|share|tell) (?:me )?(?:your|ur) (?:number|phone(?: number)?|${SLANG_APP}|address|full name|real name|email|socials?)⟩|⟨what(?:'s| is) (?:your|ur) (?:number|${SLANG_APP}|real name|full name|last name|address|email)⟩` },
  { id: 'gr.secrecy', category: 'grooming', severity: 'moderate', hedge: false,
    pattern: `⟨(?:don't|do not|dont|never) tell (?:your )?(?:parents|mom|dad|family)⟩|⟨don't tell anyone (?:about (?:us|this|me|our)|we)⟩|⟨our (?:little )?secret⟩|⟨keep (?:this|it|us|that) (?:a )?secret⟩|⟨delete (?:this|these|our) (?:chat|messages?|convo|conversation)⟩` },
  { id: 'gr.age', category: 'grooming', severity: 'moderate', hedge: false,
    pattern: `⟨(?:are|r) (?:you|u) (?:a )?(?:minor|underage|under 18|under age)⟩|⟨(?:are|r) (?:you|u) (?:home )?alone⟩|⟨(?:are|r) (?:your|ur) (?:parents|mom|dad|roommate) (?:home|there|around|gone)⟩|⟨(?:come|coming) (?:over|by) (?:to my|my) (?:place|room|dorm|apartment|house)⟩` },
  { id: 'gr.pic', category: 'grooming', severity: 'moderate', hedge: false,
    pattern: `⟨(?:send|show|share|give) (?:me )?(?:a |your |ur |some )?(?:pic|picture|photo)s? of (?:you|yourself|ur ?self|your face|u)⟩|⟨(?:send|show) (?:me )?(?:a |your |ur )?(?:selfie|face ?pic)⟩` },
  { id: 'gr.age.mild', category: 'grooming', severity: 'mild', hedge: false,
    pattern: `⟨how old are (?:you|u)⟩|⟨what(?:'s| is) (?:your|ur) age⟩|⟨what do (?:you|u) look like⟩|⟨meet (?:up|in person|irl)⟩` },

  // ── drug dealing / spam ──────────────────────────────────────────────────
  { id: 'sp.drugs', category: 'spam_drugs', severity: 'moderate', hedge: false,
    pattern: `⟨(?:selling|for sale|dm (?:me )?for|hmu for|hit me up for|plug for|hook(?:ing)? (?:you|u) up with|can (?:get|supply) (?:you|u)(?: with)?|anyone selling|who(?:'s| is) selling|where (?:can|do) (?:i|we) (?:buy|get)|buy|buying|sell)(?: \\w+){0,2} (?:${DRUGS})⟩` },
  { id: 'sp.scam', category: 'spam_drugs', severity: 'moderate', hedge: false,
    pattern: `⟨(?:onlyfans|fansly|sugar ?(?:daddy|baby|mommy))⟩|⟨(?:make|earn) \\$?\\d+k?(?: (?:a|per) (?:day|week|month|hour))? (?:fast|easy|from home|online)⟩|⟨(?:free|win|claim) (?:a |an |your )?(?:\\$?\\d+ )?(?:gift ?card|iphone|ipad|airpods|ps5)⟩|⟨(?:invest|investment|trading) (?:opportunity|with me|group)⟩|⟨click (?:this|the|my) link⟩` },
  { id: 'sp.link', category: 'spam_drugs', severity: 'mild', hedge: false,
    pattern: `(?:https?://|⟨ww\\.)\\S+` },
];

/** Applied in order (after lower-casing). `only`: restrict to the quote-kept ('full') or quote-stripped ('unquoted') variant. */
const normalize = [
  { name: 'curly-apostrophes', re: "[\\u2018\\u2019\\u02bc]", to: "'" },
  { name: 'curly-dquotes', re: "[\\u201c\\u201d\\u00ab\\u00bb]", to: '"' },
  { name: 'zero-width', re: "[\\u200b-\\u200d\\u2060\\ufeff\\u00ad]", to: '' },
  { name: 'strip-quoted', re: '"[^"]{1,255}"', to: ' ', only: 'unquoted' },
  { name: 'strip-lyrics', re: '\\u266a[^\\u266a]{0,255}\\u266a?', to: ' ' },
  { name: 'drop-quote-marks', re: '["\\u266a]', to: ' ' },
  { name: 'collapse-repeats', re: '(\\w)\\1{2,}', to: '\\1\\1' },
  // negation: "don't want to kill myself" -> the verb is consumed so the rules cannot match
  { name: 'negation',
    re: "⟨(?:don't|do not|dont|never|not|no longer|won't|wont|would not|wouldn't|wouldnt|can't|cant|cannot|shouldn't|should not|ain't|aint|nobody should|no one should)⟩(?: (?:really|even|ever|actually|just|truly|gonna|going to|want to|wanna|wanted to|meant to|tried to|plan to|planning to|trying to|about to|need to|have to|gotta))* (?:kill(?:ing)?|end(?:ing)?|take|taking|hurt(?:ing)?|harm(?:ing)?|cut(?:ting)?|die|dying|suicid\\w*|self[- ]?harm\\w*|be dead|beat|stab|shoot|murder|rape|strangle|burn|hang|off)⟩",
    to: ' ' },
  { name: 'whitespace', re: '\\s+', to: ' ' },
];

/** A joking / hyperbole marker steps `hedge` rules down one severity level. */
const hedge = "⟨(?:lol|lmao+|lmfao|rofl|haha+|hehe+|jk|j/k|kidding|joking|just kidding)⟩|(?:😂|🤣|😆)|:\\)|;\\)|/s⟩";

/** Leetspeak variant: the rules also run on translate(text, from, to). */
const leet = { from: '013457@$', to: 'oieastaas' };

const categories = ['self_harm', 'sexual_solicitation', 'sexual_harassment', 'threat', 'bullying_hate', 'grooming', 'spam_drugs'];

/** Defaults for public.safety_category_settings. SHIPPED IN MONITOR MODE: flag at >= flagMin rank, blockMin null = never block (all categories). */
const defaultSettings = {
  self_harm: { flagMin: 2, blockMin: null },
  sexual_solicitation: { flagMin: 2, blockMin: null },
  sexual_harassment: { flagMin: 2, blockMin: null },
  threat: { flagMin: 2, blockMin: null },
  bullying_hate: { flagMin: 2, blockMin: null },
  grooming: { flagMin: 2, blockMin: null },
  spam_drugs: { flagMin: 2, blockMin: null },
};

/** Gentle sender nudge copy key per category (locales contentSafety.nudge.<key>). */
module.exports = { rules, normalize, hedge, leet, categories, defaultSettings };
