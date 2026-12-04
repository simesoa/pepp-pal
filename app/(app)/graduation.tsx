import React from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useGraduation } from '@/hooks/useGraduation';
import { useRevealStatus } from '@/hooks/useRevealStatus';
import { Banner, Button, Card, EmptyState, Icon, Screen, Skeleton, Text } from '@/components/ui';
import { RevealHero } from '@/components/RevealHero';
import { GraduationJourney } from '@/components/GraduationJourney';
import { GraduationExport } from '@/components/GraduationExport';
import { t } from '@/lib/i18n';

const fmt = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
};

/** The graduation ceremony: journey summary, then the (optional) reveal, then a keepsake. */
export default function GraduationScreen() {
  const { pairId } = useLocalSearchParams<{ pairId?: string }>();
  const router = useRouter();
  const { summary, error, loading, refresh } = useGraduation(pairId ?? null);
  const { status } = useRevealStatus(pairId ?? null, 30000);

  let body: React.ReactNode;
  if (!summary) {
    body = error ? (
      <Banner tone="danger" title={t('graduation.loadError.title')} message={t('graduation.loadError.body')} actionLabel={t('common.retry')} onAction={refresh} />
    ) : (
      <View accessible accessibilityLabel={t('graduation.loading')} accessibilityState={{ busy: loading }}>
        <Skeleton height={96} width={200} />
        <View className="mt-6"><Skeleton height={120} /></View>
      </View>
    );
  } else if (!summary.has_pair) {
    body = <EmptyState title={t('graduation.noPair.title')} body={t('graduation.noPair.body')} />;
  } else if (!summary.available) {
    body = (
      <>
        <View className="items-center mb-5"><RevealHero state="locked" /></View>
        <Text variant="display" className="text-center mb-2">{t('graduation.locked.title')}</Text>
        <Text variant="body" tone="secondary" className="text-center mb-4">{t('graduation.locked.body', { date: fmt(summary.available_on!) })}</Text>
        <Card variant="flat" tone="accentSoft">
          <View className="p-4 flex-row items-center">
            <View className="mr-3"><Icon name="lock" size={20} /></View>
            <Text variant="bodyBold">{t('graduation.locked.countdown', { days: summary.days_until ?? 0 })}</Text>
          </View>
        </Card>
      </>
    );
  } else {
    const revealed = !!status?.revealed;
    const canReveal = !!pairId && summary.pair_active !== false || !!status?.my_opted_in;
    body = (
      <>
        <View className="items-center mb-5 mt-2"><RevealHero state={revealed ? 'revealed' : 'open'} /></View>
        <Text variant="overline" tone="accent" className="text-center mb-1">{t('graduation.overline')}</Text>
        <Text variant="display" className="text-center mb-2" accessibilityRole="header">{t('graduation.title')}</Text>
        <Text variant="body" tone="secondary" className="text-center mb-6">{t('graduation.intro')}</Text>
        <GraduationJourney summary={summary} />

        {revealed ? (
          <Card tone="mint" variant="flat" className="mt-6">
            <View className="p-4">
              <Text variant="bodyBold" tone="inherit" className="text-ink mb-1">{t('graduation.alumni.title')}</Text>
              <Text variant="footnote" tone="inherit" className="text-ink font-body">{t('graduation.alumni.body')}</Text>
            </View>
          </Card>
        ) : null}

        <View className="mt-6" style={{ gap: 12 }}>
          {canReveal ? (
            <Button
              label={t('graduation.cta.reveal')}
              size="lg"
              accessibilityHint={t('graduation.cta.revealHint')}
              onPress={() => router.push({ pathname: '/(app)/reveal', params: { pairId: pairId ?? '' } })}
            />
          ) : null}
          <Button label={t('graduation.cta.chat')} variant="ghost" onPress={() => router.back()} />
        </View>

        {pairId ? (
          <View className="mt-8">
            <GraduationExport pairId={pairId} partnerName={revealed ? status?.partner_first_name : null} />
          </View>
        ) : null}
      </>
    );
  }

  return (
    <Screen scroll>
      <View className="py-2">
        <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={t('graduation.back')} className="min-w-touch min-h-touch items-start justify-center">
          <Icon name="back" />
        </Pressable>
      </View>
      {body}
    </Screen>
  );
}
