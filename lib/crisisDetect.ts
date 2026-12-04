/**
 * Client-side crisis phrase detection (pure, no dependencies).
 *
 * Thin wrapper over lib/contentSafety.ts (rules shared with the server's
 * detect_crisis_text() / detect_crisis_severity(), migration 016) with two severities:
 *   'concern' – passive ideation / distress ("I wish I was dead", "I've been hurting myself")
 *   'acute'   – active intent, plan or timing ("I'm going to kill myself tonight")
 * Handles negation ("I don't want to die"), quoting and joking markers.
 * Use ONLY to gently offer support to the sender about their own message
 * (e.g. open SafetyModal). Never block the message or tell the partner.
 *
 * Limits: English only; heuristic; will miss indirect or non-English expressions.
 */
import { selfHarmHit } from '@/lib/contentSafety';

export type CrisisSeverity = 'concern' | 'acute';

export function crisisSeverity(text: string): CrisisSeverity | null {
  const hit = selfHarmHit(text);
  return hit ? (hit.severity as CrisisSeverity) : null;
}

export function matchesCrisisLanguage(text: string): boolean {
  return crisisSeverity(text) !== null;
}
