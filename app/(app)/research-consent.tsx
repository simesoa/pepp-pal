import React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Banner, ListRow, LoadingState, Panel, Screen, ScreenHeader, Text, useConfirm, useToast } from '@/components/ui';
import { useResearchConsent } from '@/hooks/useSurveys';
import { RESEARCH_DISCLOSURE } from '@/lib/policyContent';
import { t } from '@/lib/i18n';
import { formatDate } from '@/lib/format';

export default function ResearchConsentScreen() {
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const { consent, error, busy, setChoice, deleteResponses } = useResearchConsent();

  const flash = (ok: boolean, msg?: string) => toast(ok ? (msg ?? t('research.consent.saved')) : t('research.consent.error'));

  const toggleAnalytics = async (on: boolean) => {
    if (on) return flash(await setChoice('analytics', true));
    const del = await confirm({
      title: t('research.consent.analyticsOffTitle'), message: t('research.consent.analyticsOffMessage'),
      confirmLabel: t('research.consent.analyticsOffDelete'), cancelLabel: t('research.consent.analyticsOffKeep'), destructive: true,
    });
    flash(await setChoice('analytics', false, del));
  };

  const toggleResearch = async (on: boolean) => {
    if (on) return flash(await setChoice('research', true));
    const del = await confirm({
      title: t('research.consent.revokeTitle'), message: t('research.consent.revokeMessage'),
      confirmLabel: t('research.consent.revokeDelete'), cancelLabel: t('research.consent.revokeKeep'), destructive: true,
    });
    flash(await setChoice('research', false, del));
  };

  const removeAnswers = async () => {
    if (!(await confirm({
      title: t('research.consent.deleteConfirmTitle'), message: t('research.consent.deleteConfirmMessage'),
      confirmLabel: t('research.consent.deleteConfirm'), destructive: true,
    }))) return;
    flash(await deleteResponses(), t('research.consent.deleted'));
  };

  return (
    <Screen scroll>
      <ScreenHeader title={t('research.consent.title')} size="large" onBack={() => (router.canGoBack() ? router.back() : router.replace('/(app)/settings'))} />
      <Text variant="body" tone="secondary" className="mb-4">{t('research.consent.intro')}</Text>
      {error ? <View className="mb-3"><Banner tone="danger" message={t('research.consent.loadError')} /></View> : null}
      {!consent ? <LoadingState label={t('common.loading')} /> : (
        <>
          <Panel title={t('research.consent.analyticsTitle')}>
            <Text variant="footnote" tone="secondary" className="mb-2">{t('research.consent.analyticsBody')}</Text>
            <ListRow title={t('research.consent.analyticsTitle')} subtitle={t('research.consent.analyticsSub')} switchValue={consent.analytics} onSwitchChange={busy ? undefined : toggleAnalytics} last />
          </Panel>
          <Panel title={t('research.consent.researchTitle')}>
            <Text variant="footnote" tone="secondary" className="mb-2">{t('research.consent.researchBody')}</Text>
            <ListRow title={t('research.consent.researchTitle')} subtitle={t('research.consent.researchSub')} switchValue={consent.research} onSwitchChange={busy ? undefined : toggleResearch} last />
            {consent.research_at ? <Text variant="caption" tone="secondary" className="mt-2">{t('research.consent.lastChanged', { date: formatDate(consent.research_at) })}</Text> : null}
          </Panel>
          <Panel title={t('research.consent.dataTitle')}>
            <Text variant="footnote" tone="secondary" className="mb-2">
              {consent.survey_responses > 0 ? t('research.consent.dataCount', { count: consent.survey_responses }) : t('research.consent.dataNone')}
            </Text>
            {consent.survey_responses > 0 ? (
              <ListRow icon="trash" title={t('research.consent.deleteResponses')} subtitle={t('research.consent.deleteResponsesSub')} destructive onPress={removeAnswers} last />
            ) : null}
          </Panel>
          <Panel title={t('research.consent.neverTitle')}>
            {[t('research.consent.never1'), t('research.consent.never2'), t('research.consent.never3')].map((s) => (
              <Text key={s} variant="footnote" className="mb-1">• {s}</Text>
            ))}
          </Panel>
          {RESEARCH_DISCLOSURE.map((s) => (
            <Panel key={s.heading} title={s.heading}><Text variant="footnote" tone="secondary">{s.body}</Text></Panel>
          ))}
          <Text variant="caption" tone="secondary" className="mb-6">{t('research.consent.version', { version: consent.current_versions.research })}</Text>
        </>
      )}
    </Screen>
  );
}
