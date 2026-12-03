import React from 'react';
import { View } from 'react-native';
import { t } from '@/lib/i18n';

/**
 * Avatar-less identity treatment. A deterministic abstract blob pair seeded from
 * the pair id — never a face, initial or photo, so it reveals nothing about the
 * person. Same seed => same mark, both sides see the same one.
 */
const fills = ['bg-butter', 'bg-mint', 'bg-pink', 'bg-bubble-them'] as const;
const shapes = [
  [0.6, 0.4, 0.55, 0.45], [0.45, 0.55, 0.4, 0.6], [0.5, 0.5, 0.5, 0.5], [0.3, 0.7, 0.3, 0.7],
] as const;

export function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function PairMark({ seed, size = 40 }: { seed: string; size?: number }) {
  const h = hashSeed(seed);
  const a = fills[h % 4];
  const b = fills[(h >>> 3) % 4 === h % 4 ? ((h >>> 3) + 1) % 4 : (h >>> 3) % 4];
  const sa = shapes[(h >>> 5) % 4];
  const sb = shapes[(h >>> 7) % 4];
  const d = size * 0.68;
  const r = (s: readonly number[]) => ({
    borderTopLeftRadius: d * s[0], borderTopRightRadius: d * s[1], borderBottomRightRadius: d * s[2], borderBottomLeftRadius: d * s[3],
  });
  const bw = Math.max(1.5, size / 16);
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={t('ui.pairMark')} style={{ width: size, height: size }}>
      <View className={`${a} border-line`} style={[{ position: 'absolute', left: 0, top: size * 0.04, width: d, height: d, borderWidth: bw }, r(sa)]} />
      <View className={`${b} border-line`} style={[{ position: 'absolute', right: 0, bottom: size * 0.04, width: d, height: d, borderWidth: bw }, r(sb)]} />
    </View>
  );
}
