import { pickPrompts, STARTER_PROMPTS, SILENCE_NUDGE_MINUTES } from '@/lib/starterPrompts';

describe('starterPrompts', () => {
  it('has unique ids and non-empty text', () => {
    const ids = STARTER_PROMPTS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    STARTER_PROMPTS.forEach((p) => expect(p.text.length).toBeGreaterThan(0));
  });
  it('returns n unique prompts', () => {
    const r = pickPrompts(3, 'seed');
    expect(r).toHaveLength(3);
    expect(new Set(r.map((p) => p.id)).size).toBe(3);
  });
  it('is deterministic for a seed and does not mutate the source', () => {
    const before = STARTER_PROMPTS.map((p) => p.id);
    expect(pickPrompts(4, 'abc')).toEqual(pickPrompts(4, 'abc'));
    expect(STARTER_PROMPTS.map((p) => p.id)).toEqual(before);
  });
  it('varies across seeds', () => {
    const orders = new Set(['a', 'b', 'c', 'd', 'e', 'f'].map((s) => pickPrompts(3, s).map((p) => p.id).join()));
    expect(orders.size).toBeGreaterThan(1);
  });
  it('caps at the number available', () => {
    expect(pickPrompts(999, 'x')).toHaveLength(STARTER_PROMPTS.length);
  });
  it('exposes a positive nudge delay', () => {
    expect(SILENCE_NUDGE_MINUTES).toBeGreaterThan(0);
  });
});
