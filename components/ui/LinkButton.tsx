import React from 'react';
import { Pressable, View } from 'react-native';
import { Text } from './Text';
import { Icon, IconName } from './Icon';

/** Compact text/icon action with a 44pt target. */
export function LinkButton({
  label, onPress, icon, tone = 'accent', accessibilityLabel, disabled,
}: {
  label: string; onPress: () => void; icon?: IconName; tone?: 'accent' | 'secondary';
  accessibilityLabel?: string; disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled }}
      className="min-h-touch px-2 flex-row items-center justify-center"
      style={{ opacity: disabled ? 0.5 : 1 }}
    >
      {icon ? <View className="mr-1"><Icon name={icon} size={16} color={tone === 'accent' ? 'accent' : 'text-2'} /></View> : null}
      <Text variant="footnote" tone={tone === 'accent' ? 'accent' : 'secondary'}>{label}</Text>
    </Pressable>
  );
}

export type ActionTone = 'neutral' | 'danger' | 'success';
const toneBox: Record<ActionTone, string> = {
  neutral: 'bg-surface border-field-border',
  danger: 'bg-danger-soft border-danger',
  success: 'bg-success-soft border-success',
};

/** Flat outlined action button (no hard shadow; the calm counterpart of Button), 44pt tall. */
export function ActionButton({
  label, onPress, tone = 'neutral', disabled, accessibilityLabel, grow,
}: {
  label: string; onPress: () => void; tone?: ActionTone; disabled?: boolean;
  accessibilityLabel?: string; grow?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled }}
      className={`${toneBox[tone]} border-2 rounded-xl min-h-touch px-4 items-center justify-center ${grow ? 'flex-1' : ''}`}
      style={{ opacity: disabled ? 0.5 : 1 }}
    >
      <Text variant="footnote" tone={tone === 'danger' ? 'danger' : tone === 'success' ? 'success' : 'primary'}>{label}</Text>
    </Pressable>
  );
}
