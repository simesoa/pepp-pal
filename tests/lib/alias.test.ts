jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));
import { markSeed, parseMyIdentity, parsePartnerCard } from '@/lib/alias';

describe('alias helpers', () => {
  it('parses a partner card and keeps only alias/mark/school', () => {
    const card = parsePartnerCard({ alias: 'Quiet Fox', mark: 42, school: { label: 'Test U', monogram: 'TU', email: 'x@y.edu' }, email: 'leak@y.edu' });
    expect(card).toEqual({ alias: 'Quiet Fox', mark: 42, school: { label: 'Test U', monogram: 'TU' } });
  });
  it('school is null unless the server sent one', () => {
    expect(parsePartnerCard({ alias: 'A B', mark: 1, school: null })?.school).toBeNull();
    expect(parsePartnerCard(null)).toBeNull();
  });
  it('mark seed is stable and falls back', () => {
    expect(markSeed(7, 'pair')).toBe(markSeed(7, 'other'));
    expect(markSeed(null, 'pair')).toBe('pair');
  });
  it('unknown show_school modes normalise to off', () => {
    expect(parseMyIdentity({ show_school: 'everyone' })?.show_school).toBe('off');
    expect(parseMyIdentity({ show_school: 'reveal', regens_left: 2 })?.regens_left).toBe(2);
  });
});
