import { light, dark, toCssVars, type Palette } from './tokens';

export type ThemePreference = 'system' | 'light' | 'dark';
export type ColorScheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'pp.theme';

/** Follow the OS until the user picks light or dark in Settings. */
export const DEFAULT_THEME_PREFERENCE: ThemePreference = 'system';

export function parsePreference(raw: unknown): ThemePreference | null {
  return raw === 'system' || raw === 'light' || raw === 'dark' ? raw : null;
}

export function resolveScheme(pref: ThemePreference, system: ColorScheme | null | undefined): ColorScheme {
  if (pref === 'system') return system === 'dark' ? 'dark' : 'light';
  return pref;
}

export const palettes: Record<ColorScheme, Palette> = { light, dark };

/** CSS-variable maps for nativewind `vars()` — computed once. */
export const cssVars: Record<ColorScheme, Record<string, string>> = {
  light: toCssVars(light),
  dark: toCssVars(dark),
};
