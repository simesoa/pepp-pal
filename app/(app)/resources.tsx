/**
 * Campus support near you. The server resolves the caller's school from their own
 * account; nothing about it is ever shown to (or derivable by) a partner.
 * `?handoff=1` (from the crisis card / SafetyModal) adds a "Talk to someone now" section.
 */
import React, { useMemo } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Banner, Card, LoadingState, Screen, ScreenHeader, Section, Text } from '@/components/ui';
import { ResourceCard, ResourcesList } from '@/components/ResourcesList';
import { useResources } from '@/hooks/useResources';
import { pickHandoffResource, pickNationalHandoff, RESOURCES_HANDOFF_PARAM } from '@/lib/resources';
import { t } from '@/lib/i18n';

export default function ResourcesScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ [RESOURCES_HANDOFF_PARAM]?: string }>();
  const handoff = !!params[RESOURCES_HANDOFF_PARAM];
  const { resources, offline } = useResources();

  const { first, school, national } = useMemo(() => {
    const list = resources ?? [];
    const first = pickHandoffResource(list) ?? pickNationalHandoff(list);
    return {
      first,
      school: list.filter((r) => r.scope === 'school'),
      national: list.filter((r) => r.scope === 'global'),
    };
  }, [resources]);

  return (
    <Screen scroll>
      <ScreenHeader title={t('resources.title')} subtitle={t('resources.subtitle')} onBack={() => router.back()} />
      {resources === null ? (
        <LoadingState label={t('resources.loading')} />
      ) : (
        <>
          {offline ? <View className="mb-4"><Banner tone="info" message={t('resources.offline')} /></View> : null}

          {handoff && first ? (
            <Section title={t('resources.handoff.title')}>
              <Text variant="body" tone="secondary" className="mb-3">
                {first.scope === 'school' ? t('resources.handoff.bodySchool') : t('resources.handoff.bodyNational')}
              </Text>
              <ResourceCard resource={first} emphasise />
            </Section>
          ) : null}

          <Section title={t('resources.campus.title')}>
            {school.length > 0 ? (
              <ResourcesList resources={school} />
            ) : (
              <Card variant="flat" className="p-4 mb-3">
                <Text variant="footnote" tone="secondary">{t('resources.campus.empty')}</Text>
              </Card>
            )}
          </Section>

          <Section title={t('resources.national.title')}>
            <ResourcesList resources={national} />
          </Section>

          <Text variant="caption" tone="secondary" className="mb-6">{t('resources.privacy')}</Text>
        </>
      )}
    </Screen>
  );
}
