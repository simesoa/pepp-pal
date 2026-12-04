/**
 * Consent, check-ins and aggregate-export helpers (migration 021).
 *
 * Privacy rules enforced here AND in SQL (defence in depth):
 *  - research is opt-in; surveys are only shown to users who opted in;
 *  - nothing below k = RESEARCH_MIN_CELL is ever shown or exported;
 *  - free text must not contain personal info (client pre-check; server rejects too).
 */
import { filterMessage } from '@/lib/identityFilter';

/** Minimum cell size. Mirrors public.research_min_cell() in migration 021. */
export const RESEARCH_MIN_CELL = 10;

/**
 * Consent text versions. Mirror public.research_current_versions() in migration 021;
 * bump BOTH (and RESEARCH_DISCLOSURE in lib/policyContent.ts) when the wording changes.
 * tests/lib/surveys.test.ts fails if they drift.
 */
export const CONSENT_VERSIONS = { analytics: 'analytics-v1', research: 'research-v1' } as const;
export type ConsentKind = keyof typeof CONSENT_VERSIONS;

/**
 * Where "Do you want to talk to someone?" sends users. The crisis-resources
 * screen is owned by the safety work; change this ONE constant if its route
 * differs. (Until then the app's existing 988 line is shown next to it.)
 */
export const RESOURCES_ROUTE = '/(app)/resources';
export const CRISIS_PHONE = 'tel:988';

export const MAX_FREE_TEXT = 500;

export interface ScaleQuestion { id: string; type: 'scale'; prompt: string; min: number; max: number; min_label?: string; max_label?: string; required?: boolean }
export interface ChoiceQuestion { id: string; type: 'choice'; prompt: string; options: { value: string; label: string }[]; safety_option?: string; required?: boolean }
export interface TextQuestion { id: string; type: 'text'; prompt: string; max_length?: number; required?: boolean }
export type SurveyQuestion = ScaleQuestion | ChoiceQuestion | TextQuestion;
export type AnswerValue = string | number;
export type Answers = Record<string, AnswerValue>;

export interface DueCheckin { survey_id: string; key: string; version: number; title: string; kind: string; questions: SurveyQuestion[] }

export interface ResearchConsent {
  analytics: boolean;
  analytics_chosen: boolean;
  analytics_version: string | null;
  analytics_at: string | null;
  research: boolean;
  research_version: string | null;
  research_at: string | null;
  survey_responses: number;
  current_versions: Record<ConsentKind, string>;
}

const EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;

/** Client pre-check for free text. The server re-checks; this just avoids a round trip. */
export function freeTextProblem(text: string): 'tooLong' | 'personalInfo' | null {
  if (text.length > MAX_FREE_TEXT) return 'tooLong';
  if (EMAIL.test(text) || filterMessage(text).blocked) return 'personalInfo';
  return null;
}

export type AnswerProblem = 'required' | 'tooLong' | 'personalInfo' | 'invalid';

/** Mirrors submit_checkin validation. Returns a problem per question id (empty = valid). */
export function validateAnswers(questions: SurveyQuestion[], answers: Answers): Record<string, AnswerProblem> {
  const out: Record<string, AnswerProblem> = {};
  for (const q of questions) {
    const v = answers[q.id];
    const empty = v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
    if (empty) { if (q.required) out[q.id] = 'required'; continue; }
    if (q.type === 'scale') {
      if (typeof v !== 'number' || !Number.isInteger(v) || v < q.min || v > q.max) out[q.id] = 'invalid';
    } else if (q.type === 'choice') {
      if (typeof v !== 'string' || !q.options.some((o) => o.value === v)) out[q.id] = 'invalid';
    } else {
      if (typeof v !== 'string') out[q.id] = 'invalid';
      else { const p = freeTextProblem(v); if (p) out[q.id] = p; }
    }
  }
  return out;
}

/** Drop empty answers so the payload only contains what the user actually answered. */
export function cleanAnswers(answers: Answers): Answers {
  return Object.fromEntries(Object.entries(answers).filter(([, v]) => !(typeof v === 'string' && v.trim() === '')));
}

/** True if any answer selected a question's safety option (e.g. "Yes, show me resources"). */
export function wantsSupport(questions: SurveyQuestion[], answers: Answers): boolean {
  return questions.some((q) => q.type === 'choice' && q.safety_option != null && answers[q.id] === q.safety_option);
}

// ── Admin aggregate rows ────────────────────────────────────────────────────

export interface AggregateRow {
  survey_key: string; survey_version: number; group_by: string; group: string; n_respondents: number;
  question_id: string; question_type: string; option: string; count: number | null; n_answered: number | null; mean: number | null;
}

/**
 * Last line of defence before display/CSV: any cell under k (or any group under k) is
 * blanked, even if the server somehow returned it.
 */
export function enforceMinCell(rows: AggregateRow[], k: number = RESEARCH_MIN_CELL): AggregateRow[] {
  return rows
    .filter((r) => r.n_respondents >= k)
    .map((r) => ({
      ...r,
      count: r.count != null && r.count >= k ? r.count : null,
      n_answered: r.n_answered != null && r.n_answered >= k ? r.n_answered : null,
      mean: r.n_answered != null && r.n_answered >= k ? r.mean : null,
    }));
}

export const AGGREGATE_COLUMNS = [
  'survey_key', 'survey_version', 'group_by', 'group', 'n_respondents', 'question_id', 'question_type', 'option', 'count', 'n_answered', 'mean',
] as const;

/** Whitelisted columns of the de-identified dataset (long format). Anything else is dropped. */
export const DATASET_COLUMNS = [
  'respondent_id', 'survey_key', 'survey_version', 'submitted_date', 'grad_year', 'school_domain', 'question_id', 'value',
] as const;

export function pickColumns<T extends Record<string, unknown>>(rows: T[], cols: readonly string[]): Record<string, string | number | null>[] {
  return rows.map((r) => Object.fromEntries(cols.map((c) => [c, (r[c] ?? null) as string | number | null])));
}
