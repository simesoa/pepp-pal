import React, { useEffect, useRef, useState } from 'react';
import { View, Animated } from 'react-native';
import { Screen, Text, Button, Card, ListRow, useConfirm, useToast } from '@/components/ui';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { useTheme } from '@/lib/theme/ThemeContext';
import { t } from '@/lib/i18n';
import { useRouter } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { useMatchStatus } from '@/hooks/useMatchStatus';
import { ErrorState } from '@/components/ErrorState';
import { track } from '@/lib/analytics';
import {
  getMyMatchPrefs,
  getWaitEstimate,
  setSameSchoolOnly,
  waitBucketLabel,
  WaitBucket,
} from '@/lib/matching';
import { signOutWithCleanup } from '@/lib/notifications';
import { MatchPrefsWaiting } from '@/components/MatchPrefsWaiting';

export default function WaitingScreen() {
  const router = useRouter();
  const { userId } = useAuth();
  const { status, pairId, error, errorTitle, errorKind, refresh } = useMatchStatus(userId);

  const confirm = useConfirm();
  const toast = useToast();
  const reduced = useReducedMotion();
  const { colors } = useTheme();
  const pulse1 = useRef(new Animated.Value(1)).current;
  const pulse2 = useRef(new Animated.Value(1)).current;

  const [bucket, setBucket] = useState<WaitBucket | null>(null);
  const [sameSchool, setSameSchool] = useState<boolean | null>(null); // null = unsupported

  useEffect(() => {
    track('waiting_entered');
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [b, prefs] = await Promise.all([getWaitEstimate(), getMyMatchPrefs()]);
      if (cancelled) return;
      setBucket(b);
      setSameSchool(prefs ? prefs.sameSchoolOnly : null);
    })();
    return () => { cancelled = true; };
  }, []);

  async function toggleSameSchool(value: boolean) {
    setSameSchool(value);
    const ok = await setSameSchoolOnly(value);
    if (!ok) {
      setSameSchool(!value);
      toast({ message: `${t('waiting.updateFailedTitle')}. ${t('waiting.updateFailedBody')}`, tone: 'danger' });
      return;
    }
    setBucket(await getWaitEstimate());
    refresh();
  }

  useEffect(() => {
    if (reduced) {
      pulse1.setValue(1);
      pulse2.setValue(1);
      return;
    }
    const createPulse = (anim: Animated.Value, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(anim, { toValue: 1.6, duration: 1800, useNativeDriver: true }),
          Animated.timing(anim, { toValue: 1,   duration: 1800, useNativeDriver: true }),
        ]),
      );

    const a1 = createPulse(pulse1, 0);
    const a2 = createPulse(pulse2, 600);
    a1.start();
    a2.start();
    return () => { a1.stop(); a2.stop(); };
  }, [pulse1, pulse2, reduced]);

  // Navigate when matched
  useEffect(() => {
    if (status === 'matched' && pairId) {
      track('user_matched');
      router.replace({ pathname: '/(app)/chat', params: { pairId } });
    }
  }, [status, pairId, router]);

  // Profile row missing -> hand off to the status screen, which can recover.
  useEffect(() => {
    if (errorKind === 'missing') router.replace('/(app)/status');
  }, [errorKind, router]);

  async function handleSignOut() {
    const ok = await confirm({
      title: t('waiting.signOutTitle'),
      message: t('waiting.signOutBody'),
      confirmLabel: t('waiting.signOut'),
      destructive: true,
    });
    if (ok) signOutWithCleanup();
  }

  const footer = (
    <View className="pb-4 flex-row justify-center" style={{ gap: 8 }}>
      <View className="flex-1 max-w-[200px]">
        <Button label={t('waiting.settings')} variant="ghost" leftIcon="user" onPress={() => router.push('/(app)/settings')} />
      </View>
      <View className="flex-1 max-w-[200px]">
        <Button label={t('waiting.signOut')} variant="ghost" leftIcon="logout" onPress={handleSignOut} />
      </View>
    </View>
  );

  if (error) {
    return (
      <Screen>
        <ErrorState
          title={errorTitle ?? undefined}
          message={error}
          retryLabel={t('waiting.retry')}
          onRetry={refresh}
        />
        {footer}
      </Screen>
    );
  }

  const bucketLabel = waitBucketLabel(bucket);

  return (
    <Screen scroll>
      <View className="items-center pt-14">
        {/* Pulsing orb (static under reduced motion) */}
        <View
          className="items-center justify-center mb-6"
          style={{ width: 200, height: 200 }}
          accessible
          accessibilityRole="image"
          accessibilityLabel={t('waiting.orbLabel')}
        >
          <Animated.View
            style={{ position: 'absolute', width: 120, height: 120, borderRadius: 60, transform: [{ scale: pulse1 }], opacity: 0.35, backgroundColor: colors.butter }}
          />
          <Animated.View
            style={{ position: 'absolute', width: 90, height: 90, borderRadius: 45, transform: [{ scale: pulse2 }], opacity: 0.6, backgroundColor: colors.pink }}
          />
          <View className="w-16 h-16 rounded-full bg-mint border-[2.5px] border-line" />
        </View>

        <Text variant="display" className="text-center mb-3">{t('waiting.title')}</Text>
        <Text variant="body" tone="secondary" className="text-center max-w-xs">{t('waiting.subtitle')}</Text>

        <View className="mt-8 w-full">
          <Card tone="butter" className="px-5 py-4">
            <View accessible accessibilityLabel={[t('waiting.explainer'), bucketLabel].filter(Boolean).join(' ')} accessibilityLiveRegion="polite">
              <Text variant="footnote" tone="inherit" className="text-ink text-center font-body">{t('waiting.explainer')}</Text>
              {bucketLabel ? (
                <Text variant="footnote" tone="inherit" className="text-ink text-center mt-3">{bucketLabel}</Text>
              ) : null}
            </View>
          </Card>
        </View>

        <MatchPrefsWaiting />

        {sameSchool !== null && (
          <View className="mt-4 w-full">
            <Card variant="flat">
              <ListRow
                last
                title={t('waiting.sameSchool.title')}
                subtitle={t('waiting.sameSchool.body')}
                switchValue={sameSchool}
                onSwitchChange={toggleSameSchool}
              />
            </Card>
          </View>
        )}
      </View>
      <View className="mt-10">{footer}</View>
    </Screen>
  );
}
