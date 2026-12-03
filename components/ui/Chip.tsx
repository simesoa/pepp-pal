import React from 'react';
import { Pressable, View } from 'react-native';
import { Text } from './Text';
import { Icon } from './Icon';

export interface ChipProps {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  onRemove?: () => void;
  tone?: 'default' | 'mint' | 'pink' | 'butter';
  testID?: string;
}
const toneBg = { default: 'bg-surface', mint: 'bg-mint', pink: 'bg-pink', butter: 'bg-butter' } as const;

/** Selectable / removable pill. Selection is shown by fill + check icon, never colour alone. */
export function Chip({ label, selected = false, onPress, onRemove, tone = 'default', testID }: ChipProps) {
  const fill = selected ? 'bg-accent' : toneBg[tone];
  const textClass = selected ? 'text-on-accent' : tone === 'default' ? 'text-primary' : 'text-ink';
  return (
    <View className="flex-row items-center">
      <Pressable
        testID={testID}
        onPress={onPress}
        disabled={!onPress}
        accessibilityRole={onPress ? 'button' : 'text'}
        accessibilityLabel={label}
        accessibilityState={{ selected }}
        hitSlop={{ top: 6, bottom: 6 }}
        className={`${fill} border-[2.5px] border-line rounded-full min-h-[44px] px-4 flex-row items-center justify-center`}
      >
        {selected ? <View className="mr-1.5"><Icon name="check" size={16} color="on-accent" /></View> : null}
        <Text variant="footnote" tone="inherit" className={textClass}>{label}</Text>
      </Pressable>
      {onRemove ? (
        <Pressable onPress={onRemove} accessibilityRole="button" accessibilityLabel={`${label} ×`} className="min-w-touch min-h-touch items-center justify-center -ml-1">
          <Icon name="close" size={16} color="text-2" />
        </Pressable>
      ) : null}
    </View>
  );
}
