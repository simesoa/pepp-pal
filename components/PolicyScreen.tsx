/**
 * Reusable scrollable policy document screen (Sunroom).
 * Accepts a title and an array of sections: { heading, body }.
 */
import React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Card, Screen, ScreenHeader, Text } from '@/components/ui';
import { t } from '@/lib/i18n';

export interface PolicySection {
  heading?: string;
  body: string;
}

interface PolicyScreenProps {
  title: string;
  lastUpdated: string;
  sections: PolicySection[];
}

export function PolicyScreen({ title, lastUpdated, sections }: PolicyScreenProps) {
  const router = useRouter();

  return (
    <Screen scroll>
      <ScreenHeader
        title={title}
        subtitle={t('policy.lastUpdated', { date: lastUpdated })}
        size="large"
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      />
      <Card variant="flat" className="p-5 mt-2">
        {sections.map((section, i) => (
          <View key={i} className={i === sections.length - 1 ? '' : 'mb-6'}>
            {section.heading ? (
              <Text variant="bodyBold" className="mb-2">{section.heading}</Text>
            ) : null}
            <Text variant="body" tone="secondary" className="leading-6" selectable>{section.body}</Text>
          </View>
        ))}
      </Card>
    </Screen>
  );
}
