import { useEffect } from 'react';
import { Platform } from 'react-native';
import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { handleAuthUrl, parseAuthUrl, setLastAuthLinkResult } from '@/lib/authLinks';

/**
 * Native only: handles auth deep links (initial URL + url events). supabase-js
 * does not detect sessions in URLs on native, so we exchange them here, then
 * route to status (confirmation) or the reset form (recovery).
 */
export function useAuthLinkListener(): void {
  const router = useRouter();

  useEffect(() => {
    if (Platform.OS === 'web') return;
    let lastUrl: string | null = null;
    let cancelled = false;

    async function onUrl(url: string | null) {
      // initial URL and the url event can both deliver the same link
      if (!url || url === lastUrl || parseAuthUrl(url).kind === 'none') return;
      lastUrl = url;
      const parsed = parseAuthUrl(url);
      const route = parsed.kind === 'none' ? 'callback' : parsed.route;
      setLastAuthLinkResult(null);
      const result = await handleAuthUrl(url, supabase.auth);
      if (cancelled || !result) return;
      setLastAuthLinkResult(result);
      if (result.status === 'recovery') router.replace('/auth/reset-password');
      else if (result.status === 'confirmed') router.replace('/(app)/status');
      else router.replace(route === 'reset' ? '/auth/reset-password' : '/auth/callback');
    }

    Linking.getInitialURL().then(onUrl).catch(() => {});
    const sub = Linking.addEventListener('url', (e) => { onUrl(e.url); });
    return () => { cancelled = true; sub.remove(); };
  }, [router]);
}
