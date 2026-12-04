import React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Card, Text } from '@/components/ui';
import { useDueCheckin } from '@/hooks/useSurveys';
import { t } from '@/lib/i18n';

/** Dismissible card shown in chat when a scheduled check-in is due (only for users who opted in to research). */
export function CheckinCard() {
  const router = useRouter();
  const { checkin, dismiss } = useDueCheckin();
  if (!checkin) return null;
  return (
    <View className="mx-4 mt-3">
      <Card variant="flat" tone="surface" className="p-4">
        <Text variant="bodyBold" accessibilityRole="header">{t('research.checkin.cardTitle')}</Text>
        <Text variant="footnote" tone="secondary" className="mt-1 mb-3">{t('research.checkin.cardBody')}</Text>
        <View style={{ gap: 8 }}>
          <Button label={t('research.checkin.start')} onPress={() => router.push('/(app)/checkin' as never)} />
          <Button label={t('research.checkin.dismiss')} variant="ghost" onPress={dismiss} accessibilityHint={t('research.checkin.dismissA11y')} />
        </View>
      </Card>
    </View>
  );
}
