import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRevealStatus } from '@/hooks/useRevealStatus';
import { Banner } from '@/components/ui';
import { countdownKey, openedKey, shouldAutoOpen, shouldShowCountdown } from '@/lib/graduation';
import { t } from '@/lib/i18n';

function formatLong(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

/**
 * Chat-level graduation hooks:
 *  - in the weeks before the reveal opens, a gentle dismissible heads-up;
 *  - once it opens, takes the user to the graduation screen ONCE (then never forces again).
 * Uses the same date logic as the reveal (get_reveal_status.available / available_on).
 */
export function GraduationBanner({ pairId }: { pairId: string }) {
  const router = useRouter();
  const { status } = useRevealStatus(pairId, 60000);
  const [dismissed, setDismissed] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(countdownKey(pairId)).then((v) => alive && setDismissed(v === '1')).catch(() => alive && setDismissed(false));
    return () => { alive = false; };
  }, [pairId]);

  useEffect(() => {
    if (!status || !status.available) return;
    if (status.revealed && status.confirmed) return;
    if (!shouldAutoOpen(status.available_on, status.available)) return;
    let alive = true;
    (async () => {
      try {
        if ((await AsyncStorage.getItem(openedKey(pairId))) === '1') return;
        await AsyncStorage.setItem(openedKey(pairId), '1');
      } catch { return; }
      if (alive) router.push({ pathname: '/(app)/graduation', params: { pairId } });
    })();
    return () => { alive = false; };
  }, [status, pairId, router]);

  if (!status || dismissed !== false) return null;
  if (!shouldShowCountdown(status.available_on, status.available)) return null;

  return (
    <View className="mx-4 mt-3" testID="graduation-countdown-banner">
      <Banner
        tone="info"
        title={t('graduation.banner.title')}
        message={t('graduation.banner.message', { date: formatLong(status.available_on) })}
        actionLabel={t('graduation.banner.cta')}
        onAction={() => router.push({ pathname: '/(app)/graduation', params: { pairId } })}
        onDismiss={() => {
          setDismissed(true);
          AsyncStorage.setItem(countdownKey(pairId), '1').catch(() => {});
        }}
      />
    </View>
  );
}
