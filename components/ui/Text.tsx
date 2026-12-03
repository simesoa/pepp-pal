import React from 'react';
import { Text as RNText, TextProps as RNTextProps } from 'react-native';

export type TextVariant = 'hero' | 'display' | 'title' | 'body' | 'bodyBold' | 'footnote' | 'caption' | 'overline';
export type TextTone = 'primary' | 'secondary' | 'accent' | 'danger' | 'success' | 'onAccent' | 'inherit';

const variantClass: Record<TextVariant, string> = {
  hero: 'font-display text-hero',
  display: 'font-display text-display',
  title: 'font-display text-title',
  body: 'font-body text-body',
  bodyBold: 'font-body-bold text-body',
  footnote: 'font-body-bold text-footnote',
  caption: 'font-body-bold text-caption',
  overline: 'font-body-heavy text-caption uppercase tracking-widest',
};
const toneClass: Record<TextTone, string> = {
  primary: 'text-primary',
  secondary: 'text-secondary',
  accent: 'text-accent',
  danger: 'text-danger',
  success: 'text-success',
  onAccent: 'text-on-accent',
  inherit: '',
};

export interface TextProps extends RNTextProps {
  variant?: TextVariant;
  tone?: TextTone;
  className?: string;
}

/** Typography primitive. Dynamic type stays ON (capped so layouts survive 200%). */
export function Text({ variant = 'body', tone = 'primary', className = '', maxFontSizeMultiplier = 2, accessibilityRole, ...rest }: TextProps) {
  const isHeading = variant === 'hero' || variant === 'display' || variant === 'title';
  return (
    <RNText
      accessibilityRole={accessibilityRole ?? (isHeading ? 'header' : undefined)}
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      className={`${variantClass[variant]} ${toneClass[tone]} ${className}`}
      {...rest}
    />
  );
}
