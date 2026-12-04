import React from 'react';
import renderer, { act, ReactTestInstance } from 'react-test-renderer';
import { ThemeProvider } from '@/lib/theme/ThemeContext';
import { GraduationJourney } from '@/components/GraduationJourney';
import { RevealExplainer, RevealPreview } from '@/components/RevealExplainer';
import type { JourneySummary } from '@/lib/graduation';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@/hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));

async function render(ui: React.ReactElement) {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<ThemeProvider>{ui}</ThemeProvider>); });
  return tree;
}
const texts = (n: ReactTestInstance): string[] =>
  n.findAll((x) => (x.type as unknown) === 'Text').map((x) => [x.props.children].flat().join(''));

const summary: JourneySummary = {
  has_pair: true, available: true, pair_active: true, started_on: '2024-09-01', days_together: 200,
  messages_sent: 321, messages_received: 300, exchanges: 150, longest_reply_streak_days: 9,
  silence_gaps_survived: 1, longest_silence_days: 12, earlier_pairs: 1, earlier_pairs_messages: 14,
  milestones: [{ key: 'first_message', at: '2024-09-02T10:00:00Z' }, { key: 'messages_100', at: '2024-10-01T10:00:00Z' }],
};

describe('GraduationJourney', () => {
  it('shows counts, milestones, silence note and earlier-pair counts only', async () => {
    const all = texts((await render(<GraduationJourney summary={summary} />)).root).join(' | ');
    expect(all).toContain('321');
    expect(all).toContain('300');
    expect(all).toContain('Your first message');
    expect(all).toContain('100 messages shared');
    expect(all).toContain('12 days');
    expect(all).toContain('14 messages');
  });
  it('handles a brand-new pair without crashing', async () => {
    const tree = await render(<GraduationJourney summary={{ has_pair: true, available: true, days_together: 0, messages_sent: 0, messages_received: 0, milestones: [] }} />);
    expect(texts(tree.root).join(' ')).toContain('Your milestones will appear here');
  });
});

describe('Reveal explainer + practice preview', () => {
  it('explainer states mutual opt-in, withdraw rules and no-pressure', async () => {
    const all = texts((await render(<RevealExplainer />)).root).join(' ');
    expect(all).toMatch(/only happens if you both opt in/);
    expect(all).toMatch(/withdraw/);
    expect(all).toMatch(/No pressure/);
  });
  it('preview is collapsed until toggled and mirrors the entered values', async () => {
    const tree = await render(<RevealPreview name="Ada" contact="@ada" />);
    expect(tree.root.findAllByProps({ testID: 'reveal-preview' })).toHaveLength(0);
    const btn = tree.root.findAllByProps({ accessibilityRole: 'button' })[0];
    await act(async () => { btn.props.onPress(); });
    const all = texts(tree.root).join(' ');
    expect(all).toContain('Ada');
    expect(all).toContain('@ada');
  });
});
