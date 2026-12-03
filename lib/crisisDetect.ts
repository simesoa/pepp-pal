/**
 * Client-side crisis phrase detection (pure, no dependencies).
 *
 * Conservative on purpose and mirrored by public.detect_crisis_text() in
 * supabase/migrations/010_moderation.sql — keep the two lists in sync.
 * Use ONLY to gently offer support to the sender about their own message
 * (e.g. open SafetyModal). Never block the message or tell the partner.
 *
 * Limits: English only, no negation handling ("I don't want to die" matches).
 */
const CRISIS_PATTERN = new RegExp(
  '\\b(' +
    [
      'kill(?:ing)? myself',
      '(?:end|ending|take|taking) my (?:own )?life',
      '(?:want to|wanna) die',
      'wish i (?:was|were) dead',
      'better off dead',
      'suicid(?:e|al)',
      '(?:hurt|hurting|harm|harming) myself',
      'self[- ]harm(?:ing)?',
      "(?:don't|do not|dont) want to (?:be alive|live anymore|live any more|be here anymore)",
      'no reason to (?:live|go on)',
      'end it all',
    ].join('|') +
    ')\\b',
  'i',
);

export function matchesCrisisLanguage(text: string): boolean {
  if (!text) return false;
  return CRISIS_PATTERN.test(text.replace(/[’‘]/g, "'"));
}
