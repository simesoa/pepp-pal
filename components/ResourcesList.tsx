import React, { useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import { Banner, Card, Pill, Text, Button } from '@/components/ui';
import { t } from '@/lib/i18n';
import { safeWebUrl, smsUrl, telUrl, type Resource } from '@/lib/resources';

/** One resource card with tappable call / text / website actions. */
export function ResourceCard({ resource, emphasise }: { resource: Resource; emphasise?: boolean }) {
  const [failed, setFailed] = useState(false);
  const web = safeWebUrl(resource.url);
  function open(url: string) {
    setFailed(false);
    Linking.openURL(url).catch(() => setFailed(true));
  }
  return (
    <Card variant="flat" tone={emphasise ? 'mint' : 'surface'} className="p-4 mb-3" testID={`resource-${resource.id}`}>
      <View className="flex-row items-center mb-1" style={{ gap: 8 }}>
        <Pill label={t(`resources.kind.${resource.kind}`)} tone="neutral" />
        {resource.hours ? <Text variant="caption" tone="secondary">{resource.hours}</Text> : null}
      </View>
      <Text variant="bodyBold" className="mb-1">{resource.name}</Text>
      {resource.notes ? <Text variant="footnote" tone="secondary" className="mb-3">{resource.notes}</Text> : null}
      {failed ? <View className="mb-2"><Banner tone="info" message={t('resources.openError')} /></View> : null}
      <View style={{ gap: 8 }}>
        {resource.phone ? (
          <Button
            label={t('resources.call', { phone: resource.phone })}
            leftIcon="phone"
            variant={emphasise ? 'primary' : 'secondary'}
            onPress={() => open(telUrl(resource.phone as string))}
            accessibilityHint={t('resources.callHint', { name: resource.name })}
          />
        ) : null}
        {resource.text_number ? (
          <Button
            label={resource.text_keyword
              ? t('resources.textKeyword', { keyword: resource.text_keyword, number: resource.text_number })
              : t('resources.text', { number: resource.text_number })}
            leftIcon="chat"
            variant="secondary"
            onPress={() => open(smsUrl(resource.text_number as string, resource.text_keyword, Platform.OS))}
            accessibilityHint={t('resources.textHint', { name: resource.name })}
          />
        ) : null}
        {web ? (
          <Button label={t('resources.website')} variant="ghost" onPress={() => open(web)} accessibilityHint={t('resources.websiteHint', { name: resource.name })} />
        ) : null}
      </View>
    </Card>
  );
}

export function ResourcesList({ resources }: { resources: Resource[] }) {
  return <View>{resources.map((r) => <ResourceCard key={r.id} resource={r} />)}</View>;
}
