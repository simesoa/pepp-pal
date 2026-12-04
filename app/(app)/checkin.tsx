import React from 'react';
import { useRouter } from 'expo-router';
import { LoadingState, Screen, ScreenHeader, Text } from '@/components/ui';
import { SurveyForm } from '@/components/SurveyForm';
import { useDueCheckin } from '@/hooks/useSurveys';
import { t } from '@/lib/i18n';

export default function CheckinScreen() {
  const router = useRouter();
  const { checkin, loading, submit } = useDueCheckin();
  const back = () => (router.canGoBack() ? router.back() : router.replace('/(app)/status'));
  return (
    <Screen scroll keyboard>
      <ScreenHeader title={checkin?.title ?? t('research.checkin.title')} onBack={back} />
      {loading ? <LoadingState label={t('common.loading')} /> : checkin ? (
        <SurveyForm checkin={checkin} onSubmit={submit} onDone={back} />
      ) : (
        <Text variant="body" tone="secondary">{t('research.checkin.noneDue')}</Text>
      )}
    </Screen>
  );
}
