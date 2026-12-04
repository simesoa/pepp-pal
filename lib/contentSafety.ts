/**
 * Client-side content-safety scanner (pure, no network, nothing logged or stored).
 *
 * Mirrors public.scan_message_safety() in supabase/migrations/016_content_safety.sql.
 * Both are generated from ci/safety-rules.src.js (see lib/safetyRules.json) and are
 * checked against the SAME test vectors (tests/fixtures/safetyVectors.json), so a
 * rule change cannot silently drift between client and server.
 *
 * What the client does with a result:
 *   - self_harm: offer support resources to the SENDER (never blocks, never tells the partner)
 *   - non-severe categories: a gentle "want to rephrase?" nudge before sending (nudgeForMessage)
 *   - severe: the SERVER decides (some categories are blocked with PP422); no client nudge
 *
 * Limits: English only; heuristic rules (no ML); a determined user can evade them.
 * False positives are expected to be rare but possible — nothing here shames or reports anyone.
 */
import rulesJson from '@/lib/safetyRules.json';

export type SafetyCategory =
  | 'self_harm' | 'sexual_solicitation' | 'sexual_harassment' | 'threat'
  | 'bullying_hate' | 'grooming' | 'spam_drugs';
export type SafetySeverity = 'mild' | 'moderate' | 'severe' | 'concern' | 'acute';

export interface SafetyHit {
  category: SafetyCategory;
  severity: SafetySeverity;
  /** 1 (mild) .. 3 (severe / acute) */
  score: 1 | 2 | 3;
}

interface RuleDef { id: string; category: SafetyCategory; rank: 1 | 2 | 3; hedge: boolean; pattern: string }
interface Compiled extends RuleDef { re: RegExp }
interface NormStep { re: string; to: string; only: 'full' | 'unquoted' | null }

const data = rulesJson as unknown as {
  normalize: NormStep[]; hedge: string; leet: { from: string; to: string }; rules: RuleDef[];
};

const MAX_CHARS = 2000;

const steps = data.normalize.map((s) => ({ re: new RegExp(s.re, 'g'), to: s.to, only: s.only }));
const hedgeRe = new RegExp(data.hedge);
const leetMap: Record<string, string> = {};
for (let i = 0; i < data.leet.from.length; i++) leetMap[data.leet.from[i]] = data.leet.to[i];
const leetRe = new RegExp('[' + data.leet.from.replace(/[\]\\^-]/g, '\\$&') + ']', 'g');

// A rule that fails to compile on an old engine (e.g. no lookbehind) is skipped, not fatal.
const compiled: Compiled[] = [];
for (const r of data.rules) {
  try { compiled.push({ ...r, re: new RegExp(r.pattern) }); } catch { /* skip rule */ }
}

function normalize(text: string, keepQuotes: boolean): string {
  let v = text.toLowerCase();
  for (const s of steps) {
    if (s.only && s.only !== (keepQuotes ? 'full' : 'unquoted')) continue;
    v = v.replace(s.re, s.to);
  }
  return v.trim();
}
const leet = (v: string) => v.replace(leetRe, (c) => leetMap[c] ?? c);

const SEVERITY: Record<SafetyCategory, Record<1 | 2 | 3, SafetySeverity>> = {
  self_harm: { 1: 'mild', 2: 'concern', 3: 'acute' },
  sexual_solicitation: { 1: 'mild', 2: 'moderate', 3: 'severe' },
  sexual_harassment: { 1: 'mild', 2: 'moderate', 3: 'severe' },
  threat: { 1: 'mild', 2: 'moderate', 3: 'severe' },
  bullying_hate: { 1: 'mild', 2: 'moderate', 3: 'severe' },
  grooming: { 1: 'mild', 2: 'moderate', 3: 'severe' },
  spam_drugs: { 1: 'mild', 2: 'moderate', 3: 'severe' },
};

/** Highest severity per matched category (same semantics as the SQL scanner). */
export function scanMessage(text: string): SafetyHit[] {
  if (!text || !text.trim()) return [];
  const t = text.slice(0, MAX_CHARS);
  const unq = normalize(t, false);
  const full = normalize(t, true);
  const unqL = leet(unq);
  const fullL = leet(full);
  const hedged = hedgeRe.test(full);
  const best = new Map<SafetyCategory, number>();
  for (const r of compiled) {
    let base = 0;
    if (r.re.test(unq) || r.re.test(unqL)) base = r.rank;
    else if (r.category === 'self_harm' && (r.re.test(full) || r.re.test(fullL))) base = Math.min(r.rank, 2);
    if (!base) continue;
    const rk = r.hedge && hedged ? base - 1 : base;
    if (rk >= 1 && rk > (best.get(r.category) ?? 0)) best.set(r.category, rk);
  }
  return [...best.entries()]
    .map(([category, rk]) => ({ category, severity: SEVERITY[category][rk as 1 | 2 | 3], score: rk as 1 | 2 | 3 }))
    .sort((a, b) => b.score - a.score || a.category.localeCompare(b.category));
}

/** Self-harm result for the sender-support card; null when none/mild. */
export function selfHarmHit(text: string): SafetyHit | null {
  return scanMessage(text).find((h) => h.category === 'self_harm' && h.score >= 2) ?? null;
}

/**
 * The pre-send nudge: a moderate (non-severe) hit in a non-self-harm category, and
 * NO severe hit anywhere (severe content is handled by the server policy instead).
 * Returns null for mild text and for self-harm (that gets the support card, not a nudge).
 */
export function nudgeForMessage(text: string): SafetyHit | null {
  const hits = scanMessage(text);
  if (hits.some((h) => h.category !== 'self_harm' && h.score >= 3)) return null;
  return hits.find((h) => h.category !== 'self_harm' && h.score === 2) ?? null;
}
