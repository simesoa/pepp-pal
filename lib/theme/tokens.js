/**
 * Penn Pal design tokens — SINGLE SOURCE OF TRUTH ("Sunroom" direction).
 *
 * Plain CommonJS so tailwind.config.js can require it. Values are hex; they are
 * converted to space-separated RGB triplets for CSS variables
 * (`rgb(var(--c-bg) / <alpha-value>)`). global.css mirrors the triplets for the
 * pre-JS web first paint; tests/theme/tokens.test.ts fails if they drift.
 *
 * Token meaning (never use raw hex in screens — use the semantic class):
 *   bg / surface / surface-2     page, card, inset fill
 *   line                         chunky Sunroom outline + hard shadow ink (decorative)
 *   border                       subtle divider
 *   field-border                 input / control boundary (>= 3:1 on surface)
 *   text (text-primary) / text-2 (text-secondary)
 *   accent / on-accent / accent-soft / accent-deep
 *   bubble-me / bubble-them (+ on-*)
 *   butter / mint / pink         Sunroom sticker colours (decorative fills, ink text on top)
 *   danger / danger-soft / success / success-soft / warning / warning-soft
 *   overlay                      sheet scrim
 */
const light = {
  bg: '#FFF8E7',
  surface: '#FFFFFF',
  'surface-2': '#FFEFC2',
  line: '#26203A',
  border: '#E6DCC0',
  'field-border': '#26203A',
  text: '#26203A',
  'text-2': '#60587C',
  accent: '#6A48F0',
  'on-accent': '#FFFFFF',
  'accent-soft': '#E6DEFF',
  'accent-deep': '#4B34B8',
  'bubble-me': '#FFD84D',
  'on-bubble-me': '#26203A',
  'bubble-them': '#DCD3FF',
  'on-bubble-them': '#26203A',
  butter: '#FFD84D',
  mint: '#B8F0D2',
  pink: '#FFC2D6',
  ink: '#26203A',
  danger: '#C0301F',
  'on-danger': '#FFFFFF',
  'danger-soft': '#FFD9D2',
  success: '#1F7A55',
  'success-soft': '#B8F0D2',
  warning: '#8A5A00',
  'warning-soft': '#FFE9A8',
  overlay: '#26203A',
};

const dark = {
  bg: '#1B1730',
  surface: '#262040',
  'surface-2': '#2F2850',
  line: '#0C0A18',
  border: '#3A3262',
  'field-border': '#8C80BD',
  text: '#FFF3D1',
  'text-2': '#B3A9D6',
  accent: '#A48DFF',
  'on-accent': '#14102A',
  'accent-soft': '#3A3070',
  'accent-deep': '#5B49B0',
  'bubble-me': '#FFD84D',
  'on-bubble-me': '#26203A',
  'bubble-them': '#4A3F8C',
  'on-bubble-them': '#FFF3D1',
  butter: '#FFD84D',
  mint: '#58D9A0',
  pink: '#FF8FB6',
  ink: '#26203A',
  danger: '#FF8A7A',
  'on-danger': '#2A0B07',
  'danger-soft': '#4A2030',
  success: '#58D9A0',
  'success-soft': '#1F4A3C',
  warning: '#FFC857',
  'warning-soft': '#4A3A18',
  overlay: '#0C0A18',
};

/** '#RRGGBB' -> '255 248 231' */
function hexToTriplet(hex) {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).join(' ');
}

/** { bg: '#..' } -> { '--c-bg': '255 248 231' } (for NativeWind `vars()` and CSS) */
function toCssVars(palette) {
  const out = {};
  Object.keys(palette).forEach((k) => { out[`--c-${k}`] = hexToTriplet(palette[k]); });
  return out;
}

module.exports = { light, dark, hexToTriplet, toCssVars };
