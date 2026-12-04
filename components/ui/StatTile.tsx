import React from 'react';
import { View } from 'react-native';
import { Text } from './Text';

/** KPI tile (value + label). Read as one unit by screen readers. */
export function StatTile({ label, value, accent }: { label: string; value: number | string; accent?: boolean }) {
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${value}`}
      className={`flex-1 min-w-[96px] rounded-2xl p-3 border-2 ${accent ? 'bg-accent-soft border-accent' : 'bg-surface border-border'}`}
    >
      <Text variant="display" tone={accent ? 'accent' : 'primary'}>{value}</Text>
      <Text variant="caption" tone="secondary">{label}</Text>
    </View>
  );
}
