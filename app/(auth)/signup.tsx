import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Banner, Button, Card, Chip, Icon, Input, Screen, ScreenHeader, Text } from '@/components/ui';
import { t } from '@/lib/i18n';
import { getConfirmRedirectUrl } from '@/lib/authLinks';
import { supabase } from '@/lib/supabase';
import { track } from '@/lib/analytics';
import { MIN_SIGNUP_AGE } from '@/lib/config';
import {
  checkEmailAllowedDetail,
  localEmailProblem,
  domainProblemMessage,
  logSupabaseError,
  savePendingRegistration,
  recordAgeConfirmation,
  AGE_CONFIRMED_META_KEY,
} from '@/lib/registration';
import { getCurrentTermsVersion, recordPendingTermsAcceptance, TERMS_ACCEPTED_META_KEY } from '@/lib/consent';
import { joinSchoolWaitlist } from '@/lib/trust';

const CURRENT_YEAR = new Date().getFullYear();
const GRAD_YEARS = Array.from({ length: 8 }, (_, i) => CURRENT_YEAR + i);

export default function SignupScreen() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [gradYear, setGradYear] = useState<number | null>(null);
  const [prompt, setPrompt] = useState('');
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [waitlistOffer, setWaitlistOffer] = useState(false);
  const [waitlistContact, setWaitlistContact] = useState(false);
  const [waitlistState, setWaitlistState] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle');

  function validate(): boolean {
    const newErrors: Record<string, string> = {};

    if (!email.trim()) {
      newErrors.email = t('auth.signup.emailRequired');
    } else {
      const problem = localEmailProblem(email);
      if (problem) newErrors.email = domainProblemMessage(problem);
    }

    if (!password || password.length < 8) {
      newErrors.password = t('auth.signup.passwordShort');
    }

    if (!gradYear) {
      newErrors.gradYear = t('auth.signup.gradYearRequired');
    }

    if (!ageConfirmed) {
      newErrors.age = t('trust.consent.required', { age: MIN_SIGNUP_AGE });
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  }

  async function handleSignup() {
    if (!validate()) return;

    setLoading(true);
    setSubmitError(null);
    try {
      const cleanEmail = email.trim().toLowerCase();
      const cleanPrompt = prompt.trim();

      // 0. Server-side .edu / blocklist / allowlist pre-check (friendly error)
      const { message: domainError, reason: domainReason } = await checkEmailAllowedDetail(cleanEmail);
      if (domainError) {
        setErrors((prev) => ({ ...prev, email: domainError }));
        setWaitlistOffer(domainReason === 'not_allowlisted');
        setWaitlistState('idle');
        return;
      }
      setWaitlistOffer(false);
      const termsVersion = await getCurrentTermsVersion();

      // 1. Create auth account. grad_year/prompt are also stored in auth
      // user metadata so the status screen can finish registration even if
      // the user confirms their email in a different browser/device.
      const { data: authData, error: authError } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          emailRedirectTo: getConfirmRedirectUrl(),
          data: { grad_year: gradYear, prompt: cleanPrompt || null, [AGE_CONFIRMED_META_KEY]: MIN_SIGNUP_AGE, [TERMS_ACCEPTED_META_KEY]: termsVersion },
        },
      });

      if (authError) {
        logSupabaseError('auth.signUp', authError);
        throw authError;
      }
      if (!authData.user) throw new Error('Signup failed – no user returned');

      // Supabase returns an obfuscated user with no identities when the
      // email is already registered.
      if (authData.user.identities && authData.user.identities.length === 0) {
        throw new Error('An account with this email already exists. Try signing in.');
      }

      // Fallback copy for same-browser recovery (keyed to this email).
      await savePendingRegistration(cleanEmail, gradYear!, cleanPrompt);

      // 2. Create public profile and attempt matching. Only possible when a
      // session exists (email confirmation disabled); otherwise the status
      // screen completes registration after the user confirms and signs in.
      if (authData.session) {
        const { error: rpcError } = await supabase.rpc('register_and_match', {
          p_grad_year: gradYear,
          p_prompt: cleanPrompt || null,
        });
        if (rpcError) {
          logSupabaseError('rpc register_and_match (signup; status screen will retry)', rpcError);
        } else {
          await recordAgeConfirmation(MIN_SIGNUP_AGE);
          await recordPendingTermsAcceptance();
        }
      }

      track('signup_completed', { grad_year: gradYear });
      // Router redirect happens automatically via AuthContext listener
    } catch (err: unknown) {
      setSubmitError(err instanceof Error ? err.message : t('auth.signup.failedFallback'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Screen scroll keyboard>
      <ScreenHeader title="" onBack={() => router.back()} />
      <Text variant="display" className="mb-2">{t('auth.signup.title')}</Text>
      <Text variant="body" tone="secondary" className="mb-8">{t('auth.signup.subtitle')}</Text>

      {submitError ? (
        <View className="mb-5">
          <Banner tone="danger" title={t('auth.signup.failedTitle')} message={submitError} onDismiss={() => setSubmitError(null)} />
        </View>
      ) : null}

      <Input
        className="mb-5"
        label={t('auth.signup.email')}
        placeholder={t('auth.signup.emailPlaceholder')}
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
        className="mb-5"
        label={t('auth.signup.password')}
        placeholder={t('auth.signup.passwordPlaceholder')}
        value={password}
        onChangeText={(v) => {
          setPassword(v);
          if (errors.password) setErrors((e) => ({ ...e, password: '' }));
        }}
        error={errors.password || undefined}
        password
        autoComplete="new-password"
        textContentType="newPassword"
      />

      {/* Graduation year */}
      <View className="mb-5">
        <Text variant="footnote" className="mb-2">{t('auth.signup.gradYear')}</Text>
        <View className="flex-row flex-wrap gap-2">
          {GRAD_YEARS.map((year) => (
            <Chip
              key={year}
              label={String(year)}
              selected={gradYear === year}
              onPress={() => {
                setGradYear(year);
                if (errors.gradYear) setErrors((e) => ({ ...e, gradYear: '' }));
              }}
            />
          ))}
        </View>
        {errors.gradYear ? (
          <Text variant="caption" tone="danger" className="mt-1.5" accessibilityLiveRegion="polite">
            {errors.gradYear}
          </Text>
        ) : null}
      </View>

      {/* Optional prompt */}
      <Input
        className="mb-6"
        label={t('auth.signup.prompt')}
        placeholder={t('auth.signup.promptPlaceholder')}
        value={prompt}
        onChangeText={setPrompt}
        multiline
        numberOfLines={3}
        maxLength={200}
        hint={t('auth.signup.promptCount', { count: prompt.length, max: 200 })}
      />

      {/* Community notice */}
      <Card tone="accentSoft" variant="flat" className="mb-6">
        <View className="p-4">
          <Text variant="overline" tone="accent" className="mb-2">{t('auth.signup.noteTitle')}</Text>
          <Text variant="footnote" tone="secondary" className="font-body">{t('auth.signup.noteBody')}</Text>
        </View>
      </Card>

      {/* Age confirmation (required) */}
      <View className="mb-5">
        <Pressable
          onPress={() => {
            setAgeConfirmed((v) => !v);
            if (errors.age) setErrors((e) => ({ ...e, age: '' }));
          }}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: ageConfirmed }}
          accessibilityLabel={t('trust.consent.agreeLabel', { age: MIN_SIGNUP_AGE })}
          accessibilityHint={t('age.confirmHint')}
          testID="age-confirm-checkbox"
          className="min-h-touch flex-row items-center"
        >
          <View
            className={`w-7 h-7 rounded-lg border-[2.5px] border-line items-center justify-center mr-3 ${ageConfirmed ? 'bg-accent' : 'bg-surface'}`}
          >
            {ageConfirmed ? <Icon name="check" size={16} color="ink" /> : null}
          </View>
          <Text variant="footnote" className="flex-1">{t('trust.consent.agreeLabel', { age: MIN_SIGNUP_AGE })}</Text>
        </Pressable>
        {errors.age ? (
          <Text variant="caption" tone="danger" className="mt-1.5" accessibilityLiveRegion="polite">
            {errors.age}
          </Text>
        ) : null}
      </View>

      {waitlistOffer ? (
        <Card tone="accentSoft" variant="flat" className="mb-6">
          <View className="p-4" accessibilityLiveRegion="polite">
            <Text variant="title" className="mb-1">{t('trust.waitlist.title')}</Text>
            {waitlistState === 'done' ? (
              <Text variant="footnote">{t('trust.waitlist.joined')}</Text>
            ) : (
              <>
                <Text variant="footnote" tone="secondary" className="mb-2">{t('trust.waitlist.body')}</Text>
                <Pressable
                  onPress={() => setWaitlistContact((v) => !v)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: waitlistContact }}
                  accessibilityLabel={t('trust.waitlist.notifyLabel')}
                  className="min-h-touch flex-row items-center"
                >
                  <View className={`w-7 h-7 rounded-lg border-[2.5px] border-line items-center justify-center mr-3 ${waitlistContact ? 'bg-accent' : 'bg-surface'}`}>
                    {waitlistContact ? <Icon name="check" size={16} color="ink" /> : null}
                  </View>
                  <Text variant="footnote" className="flex-1">{t('trust.waitlist.notifyLabel')}</Text>
                </Pressable>
                {waitlistState === 'failed' ? <Text variant="caption" tone="danger" className="mb-2">{t('trust.waitlist.failed')}</Text> : null}
                <Button
                  label={t('trust.waitlist.join')}
                  accessibilityHint={t('trust.waitlist.joinHint')}
                  variant="secondary"
                  loading={waitlistState === 'busy'}
                  onPress={async () => {
                    setWaitlistState('busy');
                    const ok = await joinSchoolWaitlist(email.trim().toLowerCase(), waitlistContact);
                    setWaitlistState(ok ? 'done' : 'failed');
                  }}
                />
              </>
            )}
          </View>
        </Card>
      ) : null}

      <Button size="lg" label={t('auth.signup.submit')} onPress={handleSignup} loading={loading} />

      <View className="flex-row flex-wrap items-center justify-center mt-4">
        <Text variant="footnote" tone="secondary">{t('auth.signup.haveAccount')} </Text>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={t('auth.signup.signIn')}
          onPress={() => router.push('/(auth)/login')}
          className="min-h-touch justify-center px-1"
        >
          <Text variant="footnote" tone="accent" className="underline">{t('auth.signup.signIn')}</Text>
        </Pressable>
      </View>

      {/* Policy acknowledgement */}
      <View className="flex-row flex-wrap items-center justify-center mt-1">
        <Text variant="caption" tone="secondary">{t('auth.signup.agree')} </Text>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={t('auth.signup.terms')}
          onPress={() => router.push('/(app)/policy/terms')}
          className="min-h-touch justify-center px-1"
        >
          <Text variant="caption" tone="accent" className="underline">{t('auth.signup.terms')}</Text>
        </Pressable>
        <Text variant="caption" tone="secondary"> {t('auth.signup.and')} </Text>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={t('auth.signup.privacy')}
          onPress={() => router.push('/(app)/policy/privacy')}
          className="min-h-touch justify-center px-1"
        >
          <Text variant="caption" tone="accent" className="underline">{t('auth.signup.privacy')}</Text>
        </Pressable>
      </View>
    </Screen>
  );
}
