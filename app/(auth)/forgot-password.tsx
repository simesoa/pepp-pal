import React, { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { getResetRedirectUrl } from '@/lib/passwordReset';
import { Button, Input, PairMark, Screen, ScreenHeader, Text } from '@/components/ui';
import { t } from '@/lib/i18n';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  async function handleSubmit() {
    const value = email.trim().toLowerCase();
    if (!value) return setError(t('auth.forgot.errorRequired'));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) || !value.endsWith('.edu')) {
      return setError(t('auth.forgot.errorEdu'));
    }
    setError('');
    setLoading(true);
    try {
      // Result is intentionally ignored (other than rate limiting) so we never
      // reveal whether an address is registered.
      const { error: err } = await supabase.auth.resetPasswordForEmail(value, {
        redirectTo: getResetRedirectUrl(),
      });
      if (err && (err.status === 429 || /rate limit/i.test(err.message))) {
        setError(t('auth.forgot.errorRateLimit'));
        return;
      }
      setSent(true);
    } catch {
      setSent(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Screen scroll keyboard>
      <ScreenHeader title={t('auth.forgot.title')} onBack={() => router.back()} />

      {sent ? (
        <View className="items-center pt-8" accessibilityLiveRegion="polite">
          <View className="mb-6">
            <PairMark seed="forgot-sent" size={96} />
          </View>
          <Text variant="title" className="text-center">{t('auth.forgot.sentTitle')}</Text>
          <Text variant="body" tone="secondary" className="text-center mt-2 mb-8">
            {t('auth.forgot.sentBody')}
          </Text>
          <Button label={t('auth.forgot.backToSignIn')} onPress={() => router.replace('/(auth)/login')} />
        </View>
      ) : (
        <View className="pt-2">
          <Text variant="body" tone="secondary" className="mb-6">{t('auth.forgot.subtitle')}</Text>
          <Input
            label={t('auth.forgot.emailLabel')}
            placeholder={t('auth.forgot.emailPlaceholder')}
            value={email}
            onChangeText={(v) => {
              setEmail(v);
              if (error) setError('');
            }}
            error={error || undefined}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="emailAddress"
            returnKeyType="send"
            onSubmitEditing={handleSubmit}
            className="mb-6"
          />
          <Button label={t('auth.forgot.submit')} onPress={handleSubmit} loading={loading} size="lg" />
        </View>
      )}
    </Screen>
  );
}
