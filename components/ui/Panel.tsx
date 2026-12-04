import React from 'react';
import { View } from 'react-native';
import { Text } from './Text';

/** Flat panel (calm-mode card: hairline border, no hard shadow) with optional overline title and trailing action. */
export function Panel({
  title, right, children, className = '',
}: { title?: string; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <View className={`bg-surface border-2 border-border rounded-2xl p-4 mb-3 ${className}`}>
      {title || right ? (
        <View className="flex-row items-center justify-between mb-2 min-h-[24px]">
          {title ? <Text variant="overline" tone="secondary" accessibilityRole="header" className="flex-1">{title}</Text> : <View />}
          {right}
        </View>
      ) : null}
      {children}
    </View>
  );
}

/** Titled group: overline label above a raised Card-style container. Used for settings sections. */
export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View className="mb-5">
      <Text variant="overline" tone="secondary" className="mb-2 ml-2" accessibilityRole="header">{title}</Text>
      {children}
    </View>
  );
}
