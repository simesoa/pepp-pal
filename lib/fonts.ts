import { useEffect, useState } from 'react';
import { useFonts } from 'expo-font';

/** Four font files total (Sunroom): Bricolage 800 for display, Nunito 500/700/800 for UI. */
// Require the .ttf files directly: the packages' index files import EVERY weight,
// which would bundle ~40 font files into the web export.
/* eslint-disable @typescript-eslint/no-var-requires */
export const appFonts = {
  BricolageGrotesque_800ExtraBold: require('@expo-google-fonts/bricolage-grotesque/800ExtraBold/BricolageGrotesque_800ExtraBold.ttf'),
  Nunito_500Medium: require('@expo-google-fonts/nunito/500Medium/Nunito_500Medium.ttf'),
  Nunito_700Bold: require('@expo-google-fonts/nunito/700Bold/Nunito_700Bold.ttf'),
  Nunito_800ExtraBold: require('@expo-google-fonts/nunito/800ExtraBold/Nunito_800ExtraBold.ttf'),
};

/** Give up waiting for fonts after this long and fall back to system fonts. */
export const FONT_TIMEOUT_MS = 2500;

/**
 * True once fonts loaded, failed, or FONT_TIMEOUT_MS elapsed. Used only to decide
 * when to hide the splash screen — the app tree renders immediately, so a slow or
 * failed font fetch (esp. on web) never blocks first paint; text swaps in when ready.
 */
export function useFontsReady(): boolean {
  const [loaded, error] = useFonts(appFonts);
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setTimedOut(true), FONT_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, []);
  return loaded || !!error || timedOut;
}
