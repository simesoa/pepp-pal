import React, { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Icon, Text } from '@/components/ui';
import { t } from '@/lib/i18n';

const POINTS = ['optIn', 'share', 'withdraw', 'date', 'alumni', 'noPressure'] as const;

/** Plain-language consent explainer shown above the opt-in form. */
export function RevealExplainer() {
  return (
    <Card variant="flat" tone="accentSoft" className="mb-5">
      <View className="p-4" testID="reveal-explainer">
        <Text variant="bodyBold" tone="inherit" className="text-ink mb-2" accessibilityRole="header">{t('graduation.explainer.title')}</Text>
        {POINTS.map((k) => (
          <View key={k} className="flex-row mb-2">
            <View className="mr-2 mt-0.5"><Icon name="check" size={16} color="ink" /></View>
            <Text variant="footnote" tone="inherit" className="flex-1 text-ink font-body">{t(`graduation.explainer.${k}`)}</Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

/**
 * "Practice" preview: shows, from the partner's point of view, exactly what their
 * Penn Pal's shared details would look like. Purely local, nothing is sent.
 */
export function RevealPreview({ name, contact }: { name: string; contact: string }) {
  const [open, setOpen] = useState(false);
  return (
    <View className="mb-6">
      <Button
        label={open ? t('graduation.preview.toggleHide') : t('graduation.preview.toggleShow')}
        variant="ghost"
        onPress={() => setOpen((o) => !o)}
      />
      {open ? (
        <Card tone="butter" className="mt-3">
          <View className="p-5" testID="reveal-preview">
            <Text variant="overline" tone="inherit" className="text-ink mb-1">{t('graduation.preview.title')}</Text>
            <Text variant="footnote" tone="inherit" className="text-ink font-body mb-3">{t('graduation.preview.body')}</Text>
            <Text variant="overline" tone="inherit" className="text-ink mb-1">{t('reveal.revealed.firstName')}</Text>
            <Text variant="title" tone="inherit" className="text-ink mb-3">{name.trim() || t('graduation.preview.nameEmpty')}</Text>
            <Text variant="overline" tone="inherit" className="text-ink mb-1">{t('reveal.revealed.contact')}</Text>
            <Text variant="bodyBold" tone="inherit" className="text-ink">{contact.trim() || t('graduation.preview.contactEmpty')}</Text>
          </View>
        </Card>
      ) : null}
    </View>
  );
}
