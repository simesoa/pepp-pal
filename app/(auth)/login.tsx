import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { Banner, Button, Input, Screen, ScreenHeader, Text } from '@/components/ui';
import { t } from '@/lib/i18n';

export default function LoginScreen() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  function validate(): boolean {
    const newErrors: Record<string, string> = {};
    if (!email.trim()) newErrors.email = t('auth.login.emailRequired');
    if (!password) newErrors.password = t('auth.login.passwordRequired');
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  }

  async function handleLogin() {
    if (!validate()) return;

    setLoading(true);
    setSubmitError(null);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });

      if (error) throw error;
      // AuthContext listener + root layout handle redirect
    } catch (err: unknown) {
      setSubmitError(err instanceof Error ? err.message : t('auth.login.failedFallback'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Screen scroll keyboard>
      <ScreenHeader title="" onBack={() => router.back()} />
      <Text variant="display" className="mb-2">{t('auth.login.title')}</Text>
      <Text variant="body" tone="secondary" className="mb-8">{t('auth.login.subtitle')}</Text>

      {submitError ? (
        <View className="mb-5">
          <Banner tone="danger" title={t('auth.login.failedTitle')} message={submitError} onDismiss={() => setSubmitError(null)} />
        </View>
      ) : null}

      <Input
        className="mb-5"
        label={t('auth.login.email')}
        placeholder={t('auth.login.emailPlaceholder')}
        value={email}
        onChangeText={(v) => {
          setEmail(v);
          if (errors.email) setErrors((e) => ({ ...e, email: '' }));
        }}
        error={errors.email || undefined}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        textContentType="username"
      />

      <Input
        label={t('auth.login.password')}
        placeholder={t('auth.login.passwordPlaceholder')}
        value={password}
        onChangeText={(v) => {
          setPassword(v);
          if (errors.password) setErrors((e) => ({ ...e, password: '' }));
        }}
        error={errors.password || undefined}
        password
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={handleLogin}
      />
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={t('auth.login.forgot')}
        onPress={() => router.push('/(auth)/forgot-password')}
        className="self-end min-h-touch justify-center mb-6"
      >
        <Text variant="footnote" tone="accent" className="underline">{t('auth.login.forgot')}</Text>
      </Pressable>

      <Button size="lg" label={t('auth.login.submit')} onPress={handleLogin} loading={loading} />

      <View className="flex-row flex-wrap items-center justify-center mt-4">
        <Text variant="footnote" tone="secondary">{t('auth.login.noAccount')} </Text>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={t('auth.login.signUp')}
          onPress={() => router.push('/(auth)/signup')}
          className="min-h-touch justify-center px-1"
        >
          <Text variant="footnote" tone="accent" className="underline">{t('auth.login.signUp')}</Text>
        </Pressable>
      </View>
    </Screen>
  );
}
