import React from 'react';
import { View } from 'react-native';
import { Text } from './Text';

export type PillTone = 'open' | 'neutral' | 'danger' | 'success' | 'accent';
const pillBox: Record<PillTone, string> = {
  open: 'bg-warning-soft', neutral: 'bg-surface-2', danger: 'bg-danger-soft',
  success: 'bg-success-soft', accent: 'bg-accent-soft',
};
const pillText: Record<PillTone, string> = {
  open: 'text-warning', neutral: 'text-secondary', danger: 'text-danger',
  success: 'text-success', accent: 'text-accent',
};

/** Small status label. Meaning is always in the text; colour is secondary. */
export function Pill({ label, tone = 'neutral' }: { label: string; tone?: PillTone }) {
  return (
    <View className={`${pillBox[tone]} rounded-md px-2 py-0.5 self-start`}>
      <Text variant="caption" tone="inherit" className={`${pillText[tone]} uppercase tracking-wider`}>{label}</Text>
    </View>
  );
}
