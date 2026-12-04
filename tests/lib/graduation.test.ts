jest.mock('@/lib/supabase', () => ({ supabase: {} }));
import { buildTranscript, daysUntil, shouldAutoOpen, shouldShowCountdown, TranscriptMessage } from '@/lib/graduation';

const opts = (scope: 'mine' | 'both', partnerLabel = 'Penn Pal') => ({
  userId: 'me', scope, youLabel: 'Me', partnerLabel, title: 'T', exportedLine: 'E',
});
const msgs: TranscriptMessage[] = [
  { sender_id: 'them', content: 'hi there', created_at: '2025-03-02T10:00:00Z' },
  { sender_id: 'me', content: 'hello!', created_at: '2025-03-02T10:05:00Z' },
  { sender_id: 'me', content: 'oops', created_at: '2025-03-02T10:06:00Z', deleted_at: '2025-03-02T10:07:00Z' },
];

describe('graduation dates', () => {
  const now = new Date(2027, 3, 10); // 10 Apr 2027 (local)
  it('daysUntil counts calendar days', () => {
    expect(daysUntil('2027-05-01', now)).toBe(21);
    expect(daysUntil('2027-04-10', now)).toBe(0);
    expect(daysUntil('2027-04-01', now)).toBe(-9);
  });
  it('countdown shows only in the weeks before, never once open', () => {
    expect(shouldShowCountdown('2027-05-01', false, now)).toBe(true);
    expect(shouldShowCountdown('2027-09-01', false, now)).toBe(false); // too far
    expect(shouldShowCountdown('2027-05-01', true, now)).toBe(false);
  });
  it('auto-open only near the opening day', () => {
    expect(shouldAutoOpen('2027-04-05', true, now)).toBe(true);
    expect(shouldAutoOpen('2025-05-01', true, now)).toBe(false);
    expect(shouldAutoOpen('2027-05-01', false, now)).toBe(false);
  });
});

describe('buildTranscript', () => {
  it('own half only by default scope: no partner text, no deleted messages', () => {
    const out = buildTranscript(msgs, opts('mine'));
    expect(out).toContain('Me: hello!');
    expect(out).not.toContain('hi there');
    expect(out).not.toContain('oops');
  });
  it('both sides labels the partner generically unless a shared name is supplied', () => {
    expect(buildTranscript(msgs, opts('both'))).toContain('Penn Pal: hi there');
    expect(buildTranscript(msgs, opts('both', 'Grace'))).toContain('Grace: hi there');
  });
  it('is chronological and contains no ids', () => {
    const out = buildTranscript([...msgs].reverse(), opts('both'));
    expect(out.indexOf('hi there')).toBeLessThan(out.indexOf('hello!'));
    expect(out).not.toMatch(/sender_id|pair_id/);
  });
});
