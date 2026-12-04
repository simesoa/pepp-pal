/**
 * Auth callback page – handles Supabase email confirmation redirects.
 *
 * Supabase redirects here after the user clicks the confirmation link.
 * The Supabase client (detectSessionInUrl: true on web) automatically
 * picks up the session from the URL hash. We just need to wait for
 * onAuthStateChange and then hand off to the root navigator.
 */
import { useEffect, useState } from 'react';
import { View, ActivityIndicator, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { Screen, Text } from '@/components/ui';
import { useTheme } from '@/lib/theme/ThemeContext';
import { t } from '@/lib/i18n';
import { getLastAuthLinkResult, subscribeAuthLinkResult } from '@/lib/authLinks';

export default function AuthCallbackScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const [message, setMessage] = useState(t('auth.callback.confirming'));
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    // Native: the root auth-link listener exchanges the code/tokens and routes
    // on success; here we only surface errors (or time out if no link arrives).
    if (Platform.OS !== 'web') {
      const show = (r: ReturnType<typeof getLastAuthLinkResult>) => {
        if (r?.status === 'error') {
          setMessage(t('auth.callback.linkError', { description: r.message }));
          setFailed(true);
        } else if (r) {
          router.replace('/(app)/status');
        }
      };
      show(getLastAuthLinkResult());
      const unsub = subscribeAuthLinkResult(show);
      const giveUp = setTimeout(async () => {
        const { data: { session } } = await supabase.auth.getSession();
        if (session) return router.replace('/(app)/status');
        setMessage(t('auth.callback.failed'));
        setFailed(true);
      }, 8000);
      const back = failed ? setTimeout(() => router.replace('/(auth)/login'), 3500) : undefined;
      return () => { unsub(); clearTimeout(giveUp); if (back) clearTimeout(back); };
    }

    // Expired/invalid links come back as #error=...&error_description=...
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const desc = params.get('error_description');
      if (params.get('error') && desc) {
        console.warn('[pennpal] auth callback error:', params.get('error_code'), desc);
        setMessage(t('auth.callback.linkError', { description: desc.replace(/\+/g, ' ') }));
        setFailed(true);
        const redirect = setTimeout(() => router.replace('/(auth)/login'), 3500);
        return () => clearTimeout(redirect);
      }
    }

    // Give the Supabase client a moment to process the URL hash,
    // then check the session manually as a fallback.
    const timeout = setTimeout(async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (session) {
        router.replace('/(app)/status');
      } else {
        setMessage(t('auth.callback.failed'));
        setFailed(true);
        setTimeout(() => router.replace('/(auth)/login'), 2500);
      }
    }, 1500);

    // Primary path: onAuthStateChange fires when Supabase detects the URL session
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' && session) {
        clearTimeout(timeout);
        router.replace('/(app)/status');
      }
    });

    return () => {
      clearTimeout(timeout);
      subscription.unsubscribe();
    };
  }, [router, failed]);

  return (
    <Screen>
      <View className="flex-1 items-center justify-center px-3">
        <View
          className="items-center"
          accessible
          accessibilityRole={failed ? 'alert' : 'progressbar'}
          accessibilityLabel={message}
          accessibilityLiveRegion={failed ? 'assertive' : 'polite'}
        >
          {failed ? null : <ActivityIndicator size="large" color={colors.accent} />}
          <Text
            variant={failed ? 'title' : 'body'}
            tone={failed ? 'primary' : 'secondary'}
            className={`text-center ${failed ? '' : 'mt-6'}`}
          >
            {message}
          </Text>
          {failed ? (
            <Text variant="footnote" tone="secondary" className="text-center mt-3">
              {t('auth.callback.redirecting')}
            </Text>
          ) : null}
        </View>
      </View>
    </Screen>
  );
}
