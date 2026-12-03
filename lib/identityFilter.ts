/**
 * Identity filter – blocks messages that attempt to share personal
 * identifiable information before the graduation reveal.
 *
 * Returns { blocked: true, reason: string } if the message should be blocked,
 * or { blocked: false } if it is safe to send.
 *
 * Design principles:
 *   - Deterministic, regex/keyword based (no ML, no external calls)
 *   - Err on the side of blocking edge cases; false positives are handled
 *     by the warning UX (user can rephrase rather than being hard-blocked)
 *   - No PII logged
 */

// ── Phone numbers ──────────────────────────────────────────────────────────
// Matches US/international numbers with common separators AND obfuscated forms:
//   (555) 867-5309   555.867.5309   5 5 5 8 6 7 5 3 0 9   +1-555-867-5309
// The second pattern collapses spaces/symbols and checks for 10-digit runs.
const PHONE_STRICT = /(\+?1[\s.\-()]*)?\(?\d{3}\)?[\s.\-]{1,3}\d{3}[\s.\-]{1,3}\d{4}/;
const PHONE_SPACED = /\b(\d[\s\-.,]{0,2}){10,}\b/; // 10+ digits with noise between

// Spelled-out digits ("five five five 867 5309") are converted to digits first.
const DIGIT_WORDS: Record<string, string> = {
  zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4',
  five: '5', six: '6', seven: '7', eight: '8', nine: '9',
};
const DIGIT_WORD_PATTERN = /\b(zero|oh|one|two|three|four|five|six|seven|eight|nine)\b/gi;
function digitizeWords(text: string): string {
  return text.replace(DIGIT_WORD_PATTERN, (w) => DIGIT_WORDS[w.toLowerCase()]);
}

// ── Email addresses ────────────────────────────────────────────────────────
// Catches standard emails and common obfuscation: user [at] domain [dot] com
const EMAIL_STANDARD = /[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/;
const EMAIL_OBFUSCATED =
  /\b[a-zA-Z0-9._%+\-]+\s*[\[(]?\s*at\s*[\])]?\s*[a-zA-Z0-9.\-]+\s*[\[(]?\s*dot\s*[\])]?\s*[a-zA-Z]{2,}/i;

// ── Social media handles with symbol / spacing obfuscation ────────────────
// Matches things like:  i g : myhandle   snap_chat: foo   t i k t o k / foo
const SOCIAL_HANDLE_PATTERN =
  /\b(i[\s._\-]*g|insta[\s._\-]*gram?|snap[\s._\-]*chat|tik[\s._\-]*tok|twitt?er|face[\s._\-]*book|linked[\s._\-]*in|discord|telegram|what[\s._\-]*s[\s._\-]*app)\b/i;

// Platform names with letters separated by spaces/symbols ("t i k t o k").
const SPACED_PLATFORMS = [
  'instagram', 'snapchat', 'tiktok', 'whatsapp', 'discord', 'telegram',
  'facebook', 'twitter', 'linkedin', 'venmo', 'cashapp', 'bereal',
];
const SPACED_PLATFORM_PATTERN = new RegExp(
  '(^|[^a-z0-9])(' +
    SPACED_PLATFORMS.map((w) => w.split('').join('[\\s._\\-*]*')).join('|') +
    ')(?![a-z0-9])',
  'i',
);
// Leetspeak normalisation for platform names ("1nstagram", "sn4pchat", "inst@gram").
const LEET_MAP: Record<string, string> = {
  '1': 'i', '!': 'i', '4': 'a', '@': 'a', '0': 'o', '3': 'e', '$': 's', '5': 's',
};
function deleet(text: string): string {
  return text.toLowerCase().replace(/[1!4@03$5]/g, (c) => LEET_MAP[c]);
}
const LEET_PLATFORM_PATTERN =
  /instagram|snapchat|tiktok|whatsapp|facebook|telegram|discord|twitter|linkedin|venmo|cashapp|bereal|reddit/;

// ── Explicit contact / sharing intent ─────────────────────────────────────
const SHARING_INTENT_KEYWORDS: string[] = [
  // Platform names (direct, no obfuscation needed separately)
  'instagram', 'insta', 'snapchat', 'snap', 'tiktok', 'twitter', 'facebook',
  'fb', 'linkedin', 'venmo', 'cashapp', 'cash app', 'discord', 'telegram',
  'whatsapp', 'facetime', 'bereal', 'reddit',
  // Action phrases
  'text me', 'dm me', 'find me on', 'follow me', 'add me on', 'my handle',
  'my user', 'my username', 'my @ is', 'my number', 'my phone', 'my email',
  'my ig', 'my snap', 'call me', 'zoom me', 'reach me', 'contact me',
  'hit me up', 'hmu', 'slide into', 'slide in my',
];

// Whole-word matching so "snapshot" / "fbi" / "insta-gratification" aren't caught by "snap"/"fb"/"insta".
const KEYWORD_PATTERN = new RegExp(
  '\\b(' + SHARING_INTENT_KEYWORDS.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b',
);

// ── Name + identity disclosure ─────────────────────────────────────────────
// "my name is <word>" is always a disclosure. "I'm/I am" only counts when followed by
// a capitalised two-word name (case-sensitive, so "I am stressed about Finals Week" is judged
// by CAPITALIZED_NAME below only after an explicit intent phrase).
const NAME_INTENT_ANY = /\b(my name is|my name's|i go by|you can call me|they call me|known as)\s+\w+/i;
const NAME_INTENT_BE = /\b([Ii]'m|[Ii] am)\s+[A-Z][a-z]{1,20}\s+[A-Z][a-z]{1,20}\b/;

// ── URL / link sharing ──────────────────────────────────────────────────────
// Catches http(s), bare domains, and obfuscated domain references
const URL_PATTERN =
  /https?:\/\/|www\.[a-z0-9]+\.[a-z]{2,}|\b[a-z0-9\-]+\.(com|io|co|me|app|net|org|edu|gov|ee|ly|gg|tv|ai|us|xyz|dev|info|biz|link|page|site)\b|\bdot\s*(com|net|org|io|edu|me)\b|\s\.\s?(com|net|org|io|edu|me)\b/i;

export interface FilterResult {
  blocked: boolean;
  reason?: string;
}

const BLOCKED_REASON = 'Identity sharing is not allowed until graduation.';

// Common Cyrillic/Greek lookalikes mapped to Latin so "іnstagram" (Cyrillic і) can't slip through.
const HOMOGLYPHS: Record<string, string> = {
  'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'у': 'y', 'х': 'x', 'і': 'i', 'ј': 'j',
  'ѕ': 's', 'ԁ': 'd', 'ɡ': 'g', 'һ': 'h', 'ո': 'n', 'ο': 'o', 'ν': 'v', 'α': 'a', 'ε': 'e',
  'ι': 'i', 'κ': 'k', 'τ': 't', 'ρ': 'p', 'А': 'A', 'В': 'B', 'Е': 'E', 'К': 'K', 'М': 'M',
  'Н': 'H', 'О': 'O', 'Р': 'P', 'С': 'C', 'Т': 'T', 'Х': 'X', 'І': 'I',
};

/** NFKC (folds fullwidth chars like ＠ and ５), strips zero-width chars, maps homoglyphs. */
export function normalizeForFilter(input: string): string {
  return input
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u2060\uFEFF\u00AD]/g, '')
    .replace(/[^\u0000-\u007F]/g, (c) => HOMOGLYPHS[c] ?? c);
}

export function filterMessage(raw: string): FilterResult {
  const content = normalizeForFilter(raw);
  const lower = content.toLowerCase();

  // Phone numbers
  const digitized = digitizeWords(content);
  if (
    PHONE_STRICT.test(content) ||
    PHONE_STRICT.test(digitized) ||
    PHONE_SPACED.test(digitized.replace(/[^0-9\s\-.,]/g, ''))
  ) {
    return { blocked: true, reason: BLOCKED_REASON };
  }

  // Email addresses
  if (EMAIL_STANDARD.test(content) || EMAIL_OBFUSCATED.test(content)) {
    return { blocked: true, reason: BLOCKED_REASON };
  }

  // Social handles with obfuscation
  if (
    SOCIAL_HANDLE_PATTERN.test(content) ||
    SPACED_PLATFORM_PATTERN.test(content) ||
    LEET_PLATFORM_PATTERN.test(deleet(content))
  ) {
    return { blocked: true, reason: BLOCKED_REASON };
  }

  // URLs / links
  if (URL_PATTERN.test(content)) {
    return { blocked: true, reason: BLOCKED_REASON };
  }

  // Keyword / phrase matching (exact substring, case-insensitive)
  if (KEYWORD_PATTERN.test(lower)) {
    return { blocked: true, reason: BLOCKED_REASON };
  }

  // Name disclosure (intent phrase + capitalized name)
  if (NAME_INTENT_ANY.test(content) || NAME_INTENT_BE.test(content)) {
    return { blocked: true, reason: BLOCKED_REASON };
  }

  return { blocked: false };
}
