import React from 'react';
import { Text, useColorScheme } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ThemeProvider, useTheme } from '@/lib/theme/ThemeContext';
import { THEME_STORAGE_KEY } from '@/lib/theme/theme';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

// jest preset mocks RN's useColorScheme hook (always 'light' by default); drive it directly.
function mockSystemScheme(v: 'light' | 'dark') {
  (useColorScheme as jest.Mock).mockReturnValue(v);
}

let latest: ReturnType<typeof useTheme>;
function Probe() { latest = useTheme(); return <Text>{latest.scheme}</Text>; }

async function mount(initial?: 'system' | 'light' | 'dark') {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<ThemeProvider initialPreference={initial}><Probe /></ThemeProvider>);
  });
  return tree;
}

beforeEach(async () => { await AsyncStorage.clear(); jest.restoreAllMocks(); });

describe('ThemeProvider / useTheme', () => {
  it('defaults to following the system (light OS) and becomes ready', async () => {
    mockSystemScheme('light');
    await mount();
    expect(latest.preference).toBe('system');
    expect(latest.scheme).toBe('light');
    expect(latest.isReady).toBe(true);
    expect(latest.colors.bg).toBe('#FFF8E7');
  });

  it('system preference resolves to dark on a dark OS', async () => {
    mockSystemScheme('dark');
    await mount();
    expect(latest.preference).toBe('system');
    expect(latest.scheme).toBe('dark');
    expect(latest.isDark).toBe(true);
    expect(latest.colors.bg).toBe('#1B1730');
  });

  it('an explicit stored preference beats the OS scheme and survives remount', async () => {
    mockSystemScheme('dark');
    await AsyncStorage.setItem(THEME_STORAGE_KEY, 'light');
    await mount();
    expect(latest.scheme).toBe('light');
  });

  it('restores a stored preference', async () => {
    await AsyncStorage.setItem(THEME_STORAGE_KEY, 'light');
    await mount();
    expect(latest.preference).toBe('light');
    expect(latest.scheme).toBe('light');
    expect(latest.colors.bg).toBe('#FFF8E7');
  });

  it('ignores garbage in storage', async () => {
    await AsyncStorage.setItem(THEME_STORAGE_KEY, 'neon');
    await mount('light');
    expect(latest.preference).toBe('light');
  });

  it('persists changes to AsyncStorage', async () => {
    await mount('dark');
    await act(async () => { latest.setPreference('light'); });
    expect(latest.scheme).toBe('light');
    expect(await AsyncStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    await act(async () => { latest.setPreference('system'); });
    expect(latest.preference).toBe('system');
    expect(await AsyncStorage.getItem(THEME_STORAGE_KEY)).toBe('system');
  });

  it('throws when used outside the provider', () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => { act(() => { renderer.create(<Probe />); }); }).toThrow(/ThemeProvider/);
    spy.mockRestore();
  });
});
