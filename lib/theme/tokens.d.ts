export type ColorToken =
  | 'bg' | 'surface' | 'surface-2' | 'line' | 'border' | 'field-border'
  | 'text' | 'text-2' | 'accent' | 'on-accent' | 'accent-soft' | 'accent-deep'
  | 'bubble-me' | 'on-bubble-me' | 'bubble-them' | 'on-bubble-them'
  | 'butter' | 'mint' | 'pink' | 'ink'
  | 'danger' | 'on-danger' | 'danger-soft' | 'success' | 'success-soft'
  | 'warning' | 'warning-soft' | 'overlay';
export type Palette = Record<ColorToken, string>;
export const light: Palette;
export const dark: Palette;
export function hexToTriplet(hex: string): string;
export function toCssVars(p: Palette): Record<string, string>;
