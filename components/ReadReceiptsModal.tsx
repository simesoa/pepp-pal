import React from 'react';
import { Switch, View } from 'react-native';
import { Button, Sheet, Text } from '@/components/ui';
import { useTheme } from '@/lib/theme/ThemeContext';
import { t } from '@/lib/i18n';

interface Props {
  visible: boolean;
  enabled: boolean;
  onChange: (enabled: boolean) => void;
  onClose: () => void;
}

/** Opt-in "Seen" indicator. Receipts only appear when BOTH users enable them. */
export function ReadReceiptsModal({ visible, enabled, onChange, onClose }: Props) {
  const { colors } = useTheme();
  return (
    <Sheet visible={visible} onClose={onClose} title={t('chat.receipts.title')}>
      <View className="flex-row items-center justify-between min-h-touch">
        <Text variant="bodyBold" className="flex-1 pr-3">{t('chat.receipts.toggle')}</Text>
        <Switch
          value={enabled}
          onValueChange={onChange}
          accessibilityLabel={t('chat.receipts.toggle')}
          trackColor={{ false: colors['text-2'], true: colors.accent }}
          thumbColor={colors.surface}
        />
      </View>
      <Text variant="footnote" tone="secondary" className="mt-3 mb-5">{t('chat.receipts.body')}</Text>
      <Button label={t('chat.receipts.done')} onPress={onClose} />
    </Sheet>
  );
}
