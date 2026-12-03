import React from 'react';
import renderer, { act, ReactTestInstance } from 'react-test-renderer';
import { ThemeProvider } from '@/lib/theme/ThemeContext';
import { Button, Chip, Input, MessageBubble, PairMark, Banner, Tabs, ListRow } from '@/components/ui';
import { hashSeed } from '@/components/ui/PairMark';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

// Reduced motion on: no spring/timer animations leak past test teardown.
jest.mock('@/hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));

// Mount, then flush ThemeProvider's async AsyncStorage read inside act().
async function render(ui: React.ReactElement) {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<ThemeProvider>{ui}</ThemeProvider>); });
  return tree;
}
const texts = (n: ReactTestInstance): string[] =>
  n.findAll((x) => (x.type as unknown) === 'Text').map((x) => [x.props.children].flat().join(''));

describe('Button', () => {
  it('is an accessible button that fires onPress', async () => {
    const onPress = jest.fn();
    const tree = await render(<Button label="Go" onPress={onPress} />);
    const btn = tree.root.findByProps({ accessibilityRole: 'button' });
    expect(btn.props.accessibilityLabel).toBe('Go');
    expect(btn.props.accessibilityState).toEqual({ disabled: false, busy: false });
    act(() => { btn.props.onPress(); });
    expect(onPress).toHaveBeenCalledTimes(1);
  });
  it('is disabled while loading and reports busy', async () => {
    const tree = await render(<Button label="Go" loading onPress={jest.fn()} />);
    const btn = tree.root.findByProps({ accessibilityRole: 'button' });
    expect(btn.props.accessibilityState).toEqual({ disabled: true, busy: true });
    expect(btn.props.disabled).toBe(true);
  });
});

describe('Input', () => {
  it('labels the field and shows an error with a live region', async () => {
    const tree = await render(<Input label="Email" error="Not a .edu address" />);
    const field = tree.root.find((n) => n.props.accessibilityLabel === 'Email' && n.props.placeholderTextColor);
    expect(field.props.accessibilityHint).toBe('Not a .edu address');
    expect(tree.root.findByProps({ accessibilityLiveRegion: 'polite' })).toBeTruthy();
  });
  it('password toggle flips secureTextEntry and its label', async () => {
    const tree = await render(<Input label="Password" password />);
    const field = () => tree.root.find((n) => n.props.accessibilityLabel === 'Password' && n.props.placeholderTextColor);
    expect(field().props.secureTextEntry).toBe(true);
    const toggle = tree.root.findByProps({ accessibilityLabel: 'Show password' });
    act(() => { toggle.props.onPress(); });
    expect(field().props.secureTextEntry).toBe(false);
    expect(tree.root.findByProps({ accessibilityLabel: 'Hide password' })).toBeTruthy();
  });
});

describe('MessageBubble', () => {
  it('failed bubbles are a retry button with explanatory text', async () => {
    const onRetry = jest.fn();
    const tree = await render(<MessageBubble text="hello" isSelf status="failed" onRetry={onRetry} />);
    const btn = tree.root.findByProps({ accessibilityRole: 'button' });
    expect(btn.props.accessibilityLabel).toMatch(/not sent/i);
    act(() => { btn.props.onPress(); });
    expect(onRetry).toHaveBeenCalled();
    expect(texts(tree.root)).toContain('Not sent. Tap to retry');
  });
  it('pending shows text (not just opacity)', async () => {
    const tree = await render(<MessageBubble text="hello" isSelf status="pending" />);
    expect(texts(tree.root)).toContain('Sending…');
  });
  it('deleted hides the original content', async () => {
    const tree = await render(<MessageBubble text="secret" isSelf={false} status="deleted" />);
    const all = texts(tree.root).join(' ');
    expect(all).toContain('This message was removed');
    expect(all).not.toContain('secret');
  });
  it('shows the sender label only on the first of a group and time on the last', async () => {
    const first = await render(<MessageBubble text="a" isSelf groupPosition="first" time="9:41" />);
    expect(texts(first.root)).toContain('You');
    expect(texts(first.root)).not.toContain('9:41');
    const last = await render(<MessageBubble text="b" isSelf groupPosition="last" time="9:42" />);
    expect(texts(last.root)).not.toContain('You');
    expect(texts(last.root)).toContain('9:42');
  });
});

describe('Chip / Tabs / Banner / ListRow', () => {
  it('chip exposes selected state', async () => {
    const tree = await render(<Chip label="Spam" selected onPress={() => {}} />);
    expect(tree.root.findByProps({ accessibilityRole: 'button' }).props.accessibilityState).toEqual({ selected: true });
  });
  it('tabs mark the active tab as selected and report changes', async () => {
    const onChange = jest.fn();
    const tree = await render(<Tabs items={[{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }]} value="a" onChange={onChange} />);
    const all = tree.root.findAll((n) => n.props.accessibilityRole === 'tab' && typeof n.props.onPress === 'function');
    const tabs = ['A', 'B'].map((l) => all.find((n) => n.props.accessibilityLabel === l)!);
    expect(tabs.map((t) => t.props.accessibilityState.selected)).toEqual([true, false]);
    act(() => { tabs[1].props.onPress(); });
    expect(onChange).toHaveBeenCalledWith('b');
  });
  it('danger banner is announced as an alert', async () => {
    const tree = await render(<Banner tone="danger" message="Oops" />);
    expect(tree.root.findByProps({ accessibilityRole: 'alert' })).toBeTruthy();
  });
  it('list row with onPress is a button labelled with title + subtitle', async () => {
    const tree = await render(<ListRow title="Crisis resources" subtitle="Call 988" onPress={() => {}} />);
    expect(tree.root.findByProps({ accessibilityRole: 'button' }).props.accessibilityLabel).toBe('Crisis resources, Call 988');
  });
});

describe('PairMark', () => {
  it('hash is deterministic and varies by seed', async () => {
    expect(hashSeed('pair-1')).toBe(hashSeed('pair-1'));
    expect(hashSeed('pair-1')).not.toBe(hashSeed('pair-2'));
  });
  it('is a labelled image with no personal info', async () => {
    const tree = await render(<PairMark seed="x" />);
    expect(tree.root.findByProps({ accessibilityRole: 'image' }).props.accessibilityLabel).toBe('Anonymous classmate');
  });
});
