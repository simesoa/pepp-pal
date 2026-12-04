import fs from 'fs';
import path from 'path';
import {
  AggregateRow, CONSENT_VERSIONS, DATASET_COLUMNS, RESEARCH_MIN_CELL, SurveyQuestion, enforceMinCell, freeTextProblem,
  pickColumns, validateAnswers, wantsSupport,
} from '@/lib/surveys';
import { RESEARCH_DISCLOSURE } from '@/lib/policyContent';

const mig = fs.readFileSync(path.join(__dirname, '../../supabase/migrations/021_research_surveys.sql'), 'utf8');

describe('client/server constants stay in sync', () => {
  it('k matches research_min_cell()', () => {
    expect(mig).toMatch(new RegExp(`research_min_cell\\(\\) returns int[\\s\\S]*?select ${RESEARCH_MIN_CELL} `));
  });
  it('consent versions match research_current_versions()', () => {
    expect(mig).toContain(`"analytics":"${CONSENT_VERSIONS.analytics}"`);
    expect(mig).toContain(`"research":"${CONSENT_VERSIONS.research}"`);
  });
  it('disclosure never promises what the code does not do', () => {
    const t = RESEARCH_DISCLOSURE.map((s) => s.body).join(' ');
    expect(t).toMatch(/off unless you turn it on/i);
    expect(t).toMatch(/fewer than 10/);
    expect(t).toMatch(/never sell/i);
  });
});

const qs: SurveyQuestion[] = [
  { id: 's', type: 'scale', prompt: 'p', min: 1, max: 5, required: true },
  { id: 'c', type: 'choice', prompt: 'p', options: [{ value: 'a', label: 'A' }, { value: 'yes', label: 'Y' }], safety_option: 'yes' },
  { id: 't', type: 'text', prompt: 'p' },
];

describe('validateAnswers', () => {
  it('requires required, range-checks scales and choices', () => {
    expect(validateAnswers(qs, {})).toEqual({ s: 'required' });
    expect(validateAnswers(qs, { s: 9 })).toEqual({ s: 'invalid' });
    expect(validateAnswers(qs, { s: 3, c: 'zzz' })).toEqual({ c: 'invalid' });
    expect(validateAnswers(qs, { s: 3, c: 'a' })).toEqual({});
  });
  it('rejects personal info in free text', () => {
    expect(freeTextProblem('mail me at jo@school.edu')).toBe('personalInfo');
    expect(freeTextProblem('call 215-555-0187')).toBe('personalInfo');
    expect(freeTextProblem('x'.repeat(501))).toBe('tooLong');
    expect(freeTextProblem('Mostly good, a bit stressed about exams')).toBeNull();
    expect(validateAnswers(qs, { s: 3, t: 'jo@school.edu' })).toEqual({ t: 'personalInfo' });
  });
  it('detects the safety option', () => {
    expect(wantsSupport(qs, { c: 'yes' })).toBe(true);
    expect(wantsSupport(qs, { c: 'a' })).toBe(false);
  });
});

describe('k-suppression (client guard)', () => {
  const row = (o: Partial<AggregateRow>): AggregateRow => ({
    survey_key: 'k', survey_version: 1, group_by: 'none', group: 'all', n_respondents: 20, question_id: 'q', question_type: 'scale',
    option: '1', count: 12, n_answered: 20, mean: 3, ...o,
  });
  it('drops groups < k and blanks cells < k', () => {
    const out = enforceMinCell([row({}), row({ n_respondents: 9 }), row({ count: 3 }), row({ n_answered: 4, mean: 2 })]);
    expect(out).toHaveLength(3);
    expect(out[1].count).toBeNull();
    expect(out[2].mean).toBeNull();
    expect(out[2].n_answered).toBeNull();
  });
});

describe('dataset leakage', () => {
  it('only whitelisted columns survive', () => {
    const [r] = pickColumns([{ respondent_id: 'r', user_id: 'u', email: 'e@x.edu', pair_id: 'p', value: 3 }], DATASET_COLUMNS);
    expect(Object.keys(r).sort()).toEqual([...DATASET_COLUMNS].sort());
    expect(JSON.stringify(r)).not.toMatch(/e@x\.edu|"u"|"p"/);
  });
  it('client never selects user ids from research tables', () => {
    const files = ['hooks/useSurveys.ts', 'app/(admin)/research.tsx'].map((f) => fs.readFileSync(path.join(__dirname, '../..', f), 'utf8')).join('\n');
    expect(files).not.toMatch(/\.from\(['"](survey_responses|research_)/);
  });
});
