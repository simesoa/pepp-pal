import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useState,
} from 'react';
import { Platform, View, useColorScheme as useSystemScheme } from 'react-native';
import { vars, colorScheme as nwColorScheme } from 'nativewind';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ColorScheme, DEFAULT_THEME_PREFERENCE, ThemePreference, THEME_STORAGE_KEY,
  cssVars, palettes, parsePreference, resolveScheme,
} from './theme';
import type { Palette } from './tokens';

interface ThemeContextValue {
  /** What the user picked: system | light | dark. */
  preference: ThemePreference;
  /** What is actually rendered. */
  scheme: ColorScheme;
  isDark: boolean;
  /** Resolved hex colours for APIs that cannot take classes (StatusBar, placeholderTextColor, Stack contentStyle…). */
  colors: Palette;
  setPreference: (pref: ThemePreference) => void;
  /** False until the stored preference has been read. */
  isReady: boolean;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({
  children,
  initialPreference = DEFAULT_THEME_PREFERENCE,
}: {
  children: React.ReactNode;
  initialPreference?: ThemePreference;
}) {
  const system = useSystemScheme();
  const [preference, setPrefState] = useState<ThemePreference>(initialPreference);
  const [isReady, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(THEME_STORAGE_KEY)
      .then((raw) => {
        const p = parsePreference(raw);
        if (alive && p) setPrefState(p);
      })
      .catch(() => { /* storage unavailable: keep default */ })
      .finally(() => { if (alive) setReady(true); });
    return () => { alive = false; };
  }, []);

  const scheme = resolveScheme(preference, system === 'dark' ? 'dark' : 'light');

  // Keep NativeWind's `dark:` variant + web `.dark` class in sync with our resolved scheme.
  useEffect(() => {
    try { nwColorScheme.set(scheme); } catch { /* not available (tests) */ }
  }, [scheme]);

  // Web: Modals/portals render outside the wrapper <View>, so mirror the variables (and the
  // page background / native control scheme) onto <html>.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const root = document.documentElement;
    Object.entries(cssVars[scheme]).forEach(([k, v]) => root.style.setProperty(k, v));
    root.style.colorScheme = scheme;
  }, [scheme]);

  const setPreference = useCallback((pref: ThemePreference) => {
    setPrefState(pref);
    AsyncStorage.setItem(THEME_STORAGE_KEY, pref).catch(() => {});
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({ preference, scheme, isDark: scheme === 'dark', colors: palettes[scheme], setPreference, isReady }),
    [preference, scheme, setPreference, isReady],
  );

  return (
    <ThemeContext.Provider value={value}>
      <View style={[{ flex: 1 }, vars(cssVars[scheme])]}>{children}</View>
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>');
  return ctx;
}
