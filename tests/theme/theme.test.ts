import { parsePreference, resolveScheme, cssVars, DEFAULT_THEME_PREFERENCE } from '@/lib/theme/theme';

describe('theme helpers', () => {
  it('parses only valid preferences', () => {
    expect(parsePreference('dark')).toBe('dark');
    expect(parsePreference('light')).toBe('light');
    expect(parsePreference('system')).toBe('system');
    expect(parsePreference('sepia')).toBeNull();
    expect(parsePreference(null)).toBeNull();
  });
  it('resolves system against the OS scheme, explicit prefs win', () => {
    expect(resolveScheme('system', 'dark')).toBe('dark');
    expect(resolveScheme('system', 'light')).toBe('light');
    expect(resolveScheme('system', null)).toBe('light');
    expect(resolveScheme('light', 'dark')).toBe('light');
    expect(resolveScheme('dark', 'light')).toBe('dark');
  });
  it('exposes the same variable names for both schemes', () => {
    expect(Object.keys(cssVars.dark).sort()).toEqual(Object.keys(cssVars.light).sort());
    expect(cssVars.light['--c-bg']).toBe('255 248 231');
  });
  it('defaults to dark until screens migrate', () => {
    expect(DEFAULT_THEME_PREFERENCE).toBe('dark');
  });
});
