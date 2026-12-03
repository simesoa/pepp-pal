import React from 'react';
import { View, ViewProps } from 'react-native';
import { HardShadow } from './HardShadow';

export interface CardProps extends ViewProps {
  /** raised = chunky outline + hard shadow (default); flat = outline only (calm: safety/admin). */
  variant?: 'raised' | 'flat';
  tone?: 'surface' | 'butter' | 'mint' | 'pink' | 'accentSoft';
  className?: string;
}

const toneBg = { surface: 'bg-surface', butter: 'bg-butter', mint: 'bg-mint', pink: 'bg-pink', accentSoft: 'bg-accent-soft' } as const;

export function Card({ variant = 'raised', tone = 'surface', className = '', children, ...rest }: CardProps) {
  const inner = (
    <View className={`${toneBg[tone]} border-[2.5px] border-line rounded-card overflow-hidden ${className}`}>{children}</View>
  );
  return (
    <HardShadow flat={variant === 'flat'} {...rest}>
      {inner}
    </HardShadow>
  );
}
