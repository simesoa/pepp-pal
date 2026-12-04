/**
 * Admin-specific chrome. Generic pieces (Panel, Pill, ActionButton, LinkButton,
 * ChoiceRow, EmptyState compact, LoadingState, StatTile) live in components/ui.
 */
import React from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '@/components/ui';
import { Icon } from '@/components/ui/Icon';
import { t } from '@/lib/i18n';

/** Top bar: back, centred title, trailing actions. Flat, bottom divider. */
export function AdminHeader({
  title, onBack, right,
}: { title: string; onBack: () => void; right?: React.ReactNode }) {
  return (
    <View className="flex-row items-center py-1 border-b border-border">
      <Pressable
        onPress={onBack}
        accessibilityRole="button"
        accessibilityLabel={t('admin.common.back')}
        className="min-w-touch min-h-touch items-center justify-center -ml-2"
      >
        <Icon name="back" />
      </Pressable>
      <Text variant="title" numberOfLines={1} className="flex-1 ml-1">{title}</Text>
      <View className="flex-row items-center">{right}</View>
    </View>
  );
}
