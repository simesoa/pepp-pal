/**
 * Password recovery screen. Reached from the reset email link.
 *  - Web: supabase-js (detectSessionInUrl) consumes the URL and fires PASSWORD_RECOVERY.
 *  - Native: deep link pennpal://auth/reset-password#access_token=...&refresh_token=...
 *    (or ?code=... for PKCE) is parsed here and exchanged for a session.
 */
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';
import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { validateNewPassword } from '@/lib/passwordReset';
import { Button, Input, PairMark, Screen, Text } from '@/components/ui';
import { useTheme } from '@/lib/theme/ThemeContext';
import { t } from '@/lib/i18n';

function parseParams(url: string): Record<string, string> {
  const out: Record<string, string> = {};
  const parts = [url.split('#')[1], url.split('#')[0].split('?')[1]];
  for (const part of parts) {
    if (!part) continue;
    new URLSearchParams(part).forEach((v, k) => { out[k] = v; });
  }
  return out;
}

export default function ResetPasswordScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const url = Linking.useURL();
  const [ready, setReady] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let done = false;
    const markReady = () => {
      done = true;
      setReady(true);
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') markReady();
    });

    (async () => {
      if (Platform.OS !== 'web' && url) {
        const p = parseParams(url);
        if (p.access_token && p.refresh_token) {
          const { error: e } = await supabase.auth.setSession({
            access_token: p.access_token,
            refresh_token: p.refresh_token,
          });
          if (!e) return markReady();
        } else if (p.code) {
          const { error: e } = await supabase.auth.exchangeCodeForSession(p.code);
          if (!e) return markReady();
        }
      }
    })();

    // Fallback: if no recovery event arrives, the link is invalid or expired.
    const timeout = setTimeout(() => {
      if (!done) setInvalid(true);
    }, 4000);

    return () => {
      clearTimeout(timeout);
      subscription.unsubscribe();
    };
  }, [url]);

  async function handleSubmit() {
    const msg = validateNewPassword(password, confirm);
    if (msg) return setError(msg);
    setError('');
    setLoading(true);
    const { error: e } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (e) return setError(e.message);
    router.replace('/(app)/status');
  }

  if (!ready) {
    return (
      <Screen>
        <View className="flex-1 items-center justify-center px-3">
          {invalid ? (
            <View className="items-center self-stretch" accessibilityLiveRegion="polite">
              <View className="mb-6">
                <PairMark seed="reset-invalid" size={96} />
              </View>
              <Text variant="title" className="text-center">{t('auth.reset.invalidTitle')}</Text>
              <Text variant="body" tone="secondary" className="text-center mt-2 mb-8">
                {t('auth.reset.invalidBody')}
              </Text>
              <Button
                label={t('auth.reset.requestNew')}
                onPress={() => router.replace('/(auth)/forgot-password')}
              />
            </View>
          ) : (
            <View
              className="items-center"
              accessible
              accessibilityRole="progressbar"
              accessibilityLabel={t('auth.reset.verifying')}
              accessibilityLiveRegion="polite"
            >
              <ActivityIndicator size="large" color={colors.accent} />
              <Text variant="body" tone="secondary" className="text-center mt-6">
                {t('auth.reset.verifying')}
              </Text>
            </View>
          )}
        </View>
      </Screen>
    );
  }

  return (
    <Screen scroll keyboard>
      <View className="pt-8">
        <Text variant="display" className="mb-2">{t('auth.reset.title')}</Text>
        <Text variant="body" tone="secondary" className="mb-6">{t('auth.reset.subtitle')}</Text>

        <Input
          label={t('auth.reset.newLabel')}
          value={password}
          onChangeText={(v) => {
            setPassword(v);
            if (error) setError('');
          }}
          password
          autoComplete="new-password"
          textContentType="newPassword"
          autoCapitalize="none"
          returnKeyType="next"
          className="mb-5"
        />
        <Input
          label={t('auth.reset.confirmLabel')}
          value={confirm}
          onChangeText={(v) => {
            setConfirm(v);
            if (error) setError('');
          }}
          error={error || undefined}
          password
          autoComplete="new-password"
          textContentType="newPassword"
          autoCapitalize="none"
          returnKeyType="done"
          onSubmitEditing={handleSubmit}
          className="mb-6"
        />
        <Button label={t('auth.reset.submit')} onPress={handleSubmit} loading={loading} size="lg" />
      </View>
    </Screen>
  );
}
