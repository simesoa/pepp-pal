import fs from 'fs';
import path from 'path';
import { light, dark, toCssVars } from '@/lib/theme/tokens';

function lum(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

// [foreground token, background token, minimum ratio]
const pairs: [string, string, number][] = [
  ['text', 'bg', 4.5], ['text', 'surface', 4.5], ['text-2', 'bg', 4.5], ['text-2', 'surface', 4.5],
  ['text-2', 'surface-2', 4.5], ['text-2', 'accent-soft', 4.5],
  ['on-accent', 'accent', 4.5], ['accent', 'bg', 3], ['accent', 'surface', 3],
  ['on-bubble-me', 'bubble-me', 4.5], ['on-bubble-them', 'bubble-them', 4.5],
  ['ink', 'butter', 4.5], ['ink', 'mint', 4.5], ['ink', 'pink', 4.5],
  ['on-danger', 'danger', 4.5], ['danger', 'bg', 4.5], ['danger', 'surface', 4.5],
  ['success', 'bg', 3], ['text', 'accent-soft', 4.5], ['text', 'danger-soft', 4.5],
  ['text', 'warning-soft', 4.5], ['text', 'success-soft', 4.5],
  ['field-border', 'surface', 3], // input boundary
];

describe('design tokens', () => {
  it('light and dark define the same tokens', () => {
    expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
  });

  for (const [name, p] of [['light', light], ['dark', dark]] as const) {
    describe(`${name} contrast`, () => {
      it.each(pairs)('%s on %s >= %f:1', (fg, bg, min) => {
        expect(ratio(p[fg as keyof typeof p], p[bg as keyof typeof p])).toBeGreaterThanOrEqual(min);
      });
    });
  }

  it('global.css mirrors tokens.js (no drift)', () => {
    const css = fs.readFileSync(path.join(__dirname, '../../global.css'), 'utf8');
    for (const [selector, palette] of [[':root', light], ['.dark', dark]] as const) {
      const block = css.slice(css.indexOf(`${selector} {`));
      const body = block.slice(0, block.indexOf('}'));
      for (const [k, v] of Object.entries(toCssVars(palette))) {
        expect(body).toContain(`${k}: ${v};`);
      }
    }
  });
});
