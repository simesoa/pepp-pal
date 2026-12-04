/**
 * Gentle pre-send nudge shown above the composer when lib/contentSafety.ts finds likely
 * uncomfortable (moderate, non-self-harm) wording. Sender-only; nothing is reported or logged.
 * "Edit" is the primary action; "Send anyway" always works.
 */
import React from 'react';
import { View } from 'react-native';
import { Button, Icon, Text } from '@/components/ui';
import { t, TranslationKey } from '@/lib/i18n';
import type { SafetyCategory } from '@/lib/contentSafety';

export interface SenderNudgeProps {
  category: SafetyCategory;
  onEdit: () => void;
  onSendAnyway: () => void;
  testID?: string;
}

export function nudgeBodyKey(category: SafetyCategory): TranslationKey {
  const specific = `contentSafety.nudge.body.${category}` as TranslationKey;
  return category === 'self_harm' ? 'contentSafety.nudge.body.default' : specific;
}

export function SenderNudge({ category, onEdit, onSendAnyway, testID = 'sender-nudge' }: SenderNudgeProps) {
  return (
    <View
      testID={testID}
      accessibilityLiveRegion="polite"
      className="mx-4 mb-2 bg-warning-soft border-[2.5px] border-line rounded-[20px] p-3.5"
    >
      <View className="flex-row">
        <View className="mr-3 mt-0.5"><Icon name="info" size={20} color="ink" /></View>
        <View className="flex-1">
          <Text variant="footnote" tone="inherit" className="text-ink">{t('contentSafety.nudge.title')}</Text>
          <Text variant="footnote" tone="inherit" className="text-ink font-body">
            {t(nudgeBodyKey(category))} {t('contentSafety.nudge.question')}
          </Text>
        </View>
      </View>
      <View className="flex-row mt-3" style={{ gap: 8 }}>
        <View className="flex-1">
          <Button label={t('contentSafety.nudge.edit')} onPress={onEdit} variant="primary"
            accessibilityHint={t('contentSafety.nudge.editHint')} testID={`${testID}-edit`} />
        </View>
        <View className="flex-1">
          <Button label={t('contentSafety.nudge.sendAnyway')} onPress={onSendAnyway} variant="secondary"
            accessibilityHint={t('contentSafety.nudge.sendAnywayHint')} testID={`${testID}-send`} />
        </View>
      </View>
    </View>
  );
}
