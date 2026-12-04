jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));
jest.mock('@/lib/registration', () => ({ logSupabaseError: jest.fn() }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.0.0' } } }));
import fs from 'fs';
import path from 'path';
import { INTEREST_TAGS, MAX_INTERESTS, toggleInterest, formatUtcOffset, humanizeHours, InterestTag } from '@/lib/matchPrefs';
import { classifySupportError } from '@/lib/support';
import en from '@/locales/en.json';

describe('matchPrefs', () => {
  it('interest list matches match_interest_options() in migration 020', () => {
    const sql = fs.readFileSync(path.join(__dirname, '../../supabase/migrations/020_support_pause_matching.sql'), 'utf8');
    const m = sql.match(/select array\[([^\]]+)\];/);
    expect(m).toBeTruthy();
    const sqlTags = m![1].split(',').map((s) => s.trim().replace(/'/g, ''));
    expect([...INTEREST_TAGS]).toEqual(sqlTags);
  });
  it('every tag has a label', () => {
    for (const tag of INTEREST_TAGS) expect((en.matchPrefs.tags as Record<string, string>)[tag]).toBeTruthy();
  });
  it('toggleInterest enforces max 5', () => {
    let cur: InterestTag[] = [];
    for (const tag of INTEREST_TAGS.slice(0, 7)) cur = toggleInterest(cur, tag);
    expect(cur).toHaveLength(MAX_INTERESTS);
    expect(toggleInterest(cur, cur[0])).toHaveLength(MAX_INTERESTS - 1);
  });
  it('formats offsets and durations', () => {
    expect(formatUtcOffset(-300)).toBe('UTC-5');
    expect(formatUtcOffset(330)).toBe('UTC+5:30');
    expect(humanizeHours(5)).toEqual({ unit: 'hours', count: 5 });
    expect(humanizeHours(72)).toEqual({ unit: 'days', count: 3 });
  });
});

describe('support errors', () => {
  it('classifies', () => {
    expect(classifySupportError({ code: 'PP429', message: 'rate_limited:support:10' })).toBe('rate_limited');
    expect(classifySupportError({ message: 'too_many_open_requests' })).toBe('too_many_open');
    expect(classifySupportError({ message: 'request_closed' })).toBe('closed');
    expect(classifySupportError({ message: 'boom' })).toBe('generic');
  });
});
