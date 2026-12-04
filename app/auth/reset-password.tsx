/**
 * Password recovery screen. Reached from the reset email link.
 *  - Web: supabase-js (detectSessionInUrl) consumes the URL and fires PASSWORD_RECOVERY.
 *  - Native: lib/useAuthLinkListener exchanges the deep link (#access_token… or ?code=…)
 *    and records the result via lib/authLinks; this screen reacts to it.
 */
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { validateNewPassword } from '@/lib/passwordReset';
import { Button, Input, PairMark, Screen, Text } from '@/components/ui';
import { useTheme } from '@/lib/theme/ThemeContext';
import { t } from '@/lib/i18n';
import { getLastAuthLinkResult, subscribeAuthLinkResult } from '@/lib/authLinks';

export default function ResetPasswordScreen() {
  const router = useRouter();
  const { colors } = useTheme();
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

    // Native: the root auth-link listener (lib/useAuthLinkListener) exchanges the
    // link; it may finish before or after this screen mounts, so read + subscribe.
    let unsub = () => {};
    if (Platform.OS !== 'web') {
      const apply = (r: ReturnType<typeof getLastAuthLinkResult>) => {
        if (r?.status === 'recovery') markReady();
        else if (r?.status === 'error') { done = true; setInvalid(true); }
      };
      apply(getLastAuthLinkResult());
      unsub = subscribeAuthLinkResult(apply);
    }

    // Fallback: if no recovery event arrives, the link is invalid or expired.
    const timeout = setTimeout(() => {
      if (!done) setInvalid(true);
    }, 8000);

    return () => {
      clearTimeout(timeout);
      unsub();
      subscription.unsubscribe();
    };
  }, []);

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
