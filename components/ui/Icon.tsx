import React from 'react';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '@/lib/theme/ThemeContext';
import type { ColorToken } from '@/lib/theme/tokens';

/**
 * Icon approach: a small inline SVG set (react-native-svg), 24px grid, rounded
 * 2.25 stroke to match Sunroom's chunky outlines. No icon font, no emoji in
 * chrome (emoji are fine as *content*). Add new glyphs here — keep strokes only.
 */
const paths = {
  back: 'M15 5l-7 7 7 7',
  close: 'M6 6l12 12M18 6L6 18',
  chevronRight: 'M9 5l7 7-7 7',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  send: 'M12 19V5M5 12l7-7 7 7',
  check: 'M5 12.5l4.5 4.5L19 7',
  alert: 'M12 8v5M12 16.5h.01',
  info: 'M12 11v6M12 7.5h.01',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 017-2.5A4 4 0 0119 10c0 5.6-7 10-7 10z',
  bell: 'M6 16V11a6 6 0 1112 0v5l1.5 2h-15L6 16zM10 21h4',
  moon: 'M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z',
  logout: 'M10 5H6a1 1 0 00-1 1v12a1 1 0 001 1h4M15 8l4 4-4 4M19 12H9',
  trash: 'M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z',
  eyeOff: 'M3 3l18 18M10.6 5.2A9.6 9.6 0 0112 5c6 0 10 7 10 7a17 17 0 01-3.2 3.9M6.4 6.5C3.6 8.3 2 12 2 12s4 7 10 7c1.6 0 3-.4 4.3-1',
  refresh: 'M20 11a8 8 0 00-14-4L4 9M4 4v5h5M4 13a8 8 0 0014 4l2-2M20 20v-5h-5',
  shield: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6l7-3z',
  phone: 'M6 3h3l2 5-2 1.5a11 11 0 005.5 5.5L16 13l5 2v3a2 2 0 01-2 2A16 16 0 014 5a2 2 0 012-2z',
  lock: 'M7 11V8a5 5 0 0110 0v3M6 11h12v9H6z',
  sparkle: 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2 2-6z',
  plus: 'M12 5v14M5 12h14',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0',
  chat: 'M4 5h16v11H9l-5 4V5z',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
} as const;

export type IconName = keyof typeof paths;
export const iconNames = Object.keys(paths) as IconName[];

export interface IconProps {
  name: IconName;
  size?: number;
  /** Semantic colour token; defaults to the primary text colour. */
  color?: ColorToken;
  /** Decorative by default (hidden from screen readers). Pass a label for meaningful icons. */
  accessibilityLabel?: string;
}

export function Icon({ name, size = 22, color = 'text', accessibilityLabel }: IconProps) {
  const { colors } = useTheme();
  const stroke = colors[color];
  return (
    <Svg
      width={size} height={size} viewBox="0 0 24 24" fill="none"
      accessible={!!accessibilityLabel} accessibilityLabel={accessibilityLabel}
      accessibilityElementsHidden={!accessibilityLabel} importantForAccessibility={accessibilityLabel ? 'yes' : 'no-hide-descendants'}
    >
      <Path d={paths[name]} stroke={stroke} strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
