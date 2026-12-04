import React from 'react';
import renderer, { act, ReactTestInstance } from 'react-test-renderer';
import { ThemeProvider } from '@/lib/theme/ThemeContext';
import { SenderNudge } from '@/components/SenderNudge';
import { mapModerationError } from '@/lib/moderation';
import { t } from '@/lib/i18n';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));

async function render(ui: React.ReactElement) {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<ThemeProvider>{ui}</ThemeProvider>); });
  return tree;
}
const texts = (n: ReactTestInstance): string => n.findAll((x) => (x.type as unknown) === 'Text').map((x) => [x.props.children].flat().join('')).join(' | ');

describe('SenderNudge', () => {
  it('shows the gentle copy and offers Edit / Send anyway', async () => {
    const onEdit = jest.fn(); const onSend = jest.fn();
    const tree = await render(<SenderNudge category="bullying_hate" onEdit={onEdit} onSendAnyway={onSend} />);
    const all = texts(tree.root);
    expect(all).toContain('This might make your Pal uncomfortable');
    expect(all).toContain('Want to rephrase?');
    const buttons = tree.root.findAllByProps({ accessibilityRole: 'button' }).filter((b) => typeof b.props.onPress === 'function');
    const byLabel = (l: string) => buttons.find((b) => b.props.accessibilityLabel === l)!;
    act(() => { byLabel('Edit').props.onPress(); });
    act(() => { byLabel('Send anyway').props.onPress(); });
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledTimes(1);
  });
  it('has copy for every nudgeable category', () => {
    for (const c of ['sexual_solicitation', 'sexual_harassment', 'threat', 'bullying_hate', 'grooming', 'spam_drugs']) {
      expect(t(`contentSafety.nudge.body.${c}` as never)).not.toMatch(/missing/i);
    }
  });
});

describe('server block error mapping', () => {
  it('maps PP422 / content_blocked to a friendly, non-leaking message', () => {
    for (const e of [{ code: 'PP422', message: 'x' }, { message: 'content_blocked:threat' }]) {
      const m = mapModerationError(e);
      expect(m.kind).toBe('content_blocked');
      expect(m.message).toMatch(/edit it and try again/);
    }
  });
});
