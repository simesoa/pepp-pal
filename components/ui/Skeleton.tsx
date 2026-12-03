import React, { useEffect, useRef } from 'react';
import { Animated, DimensionValue, View } from 'react-native';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { useTheme } from '@/lib/theme/ThemeContext';

export interface SkeletonProps {
  variant?: 'line' | 'circle' | 'block';
  width?: DimensionValue;
  height?: number;
}

/** Loading placeholder. Pulses opacity; static under reduced motion. Hidden from screen readers (parent announces loading). */
export function Skeleton({ variant = 'line', width, height }: SkeletonProps) {
  const reduced = useReducedMotion();
  const { colors } = useTheme();
  const o = useRef(new Animated.Value(0.55)).current;
  useEffect(() => {
    if (reduced) { o.setValue(0.7); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(o, { toValue: 1, duration: 800, useNativeDriver: true }),
      Animated.timing(o, { toValue: 0.55, duration: 800, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [reduced, o]);
  const h = height ?? (variant === 'line' ? 14 : variant === 'circle' ? 40 : 80);
  const w: DimensionValue = width ?? (variant === 'circle' ? h : '100%');
  const radius = variant === 'circle' ? h / 2 : variant === 'line' ? 7 : 18;
  return (
    <Animated.View
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      // Animated.View ignores className (NativeWind doesn't wrap it) — colour via style.
      style={{ width: w, height: h, borderRadius: radius, opacity: o, backgroundColor: colors['accent-soft'] }}
    />
  );
}

/** Convenience: n stacked text lines. */
export function SkeletonLines({ lines = 3 }: { lines?: number }) {
  return (
    <View accessibilityLabel="Loading" accessibilityRole="progressbar" style={{ gap: 10 }}>
      {Array.from({ length: lines }, (_, i) => <Skeleton key={i} width={i === lines - 1 ? '60%' : '100%'} />)}
    </View>
  );
}
