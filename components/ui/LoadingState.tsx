import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useTheme } from '@/lib/theme/ThemeContext';

/** Centred spinner filling its parent, announced as a progress bar. */
export function LoadingState({ label }: { label: string }) {
  const { colors } = useTheme();
  return (
    <View className="flex-1 items-center justify-center" accessibilityRole="progressbar" accessibilityLabel={label}>
      <ActivityIndicator color={colors.accent} />
    </View>
  );
}
