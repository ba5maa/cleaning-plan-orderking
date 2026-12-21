import { describe, expect, it } from 'vitest';
import { darkPalette, lightPalette, type Palette } from '../src/ui/palette';

const lum = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string): number => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

// text / background pairs that carry words (>= 4.5:1, WCAG AA)
const TEXT_PAIRS: [keyof Palette, keyof Palette][] = [
  ['ink', 'bg'], ['ink', 'surface'], ['text', 'surface'], ['muted', 'surface'], ['muted', 'bg'], ['muted', 'neutralSoft'],
  ['onBrand', 'brand'], ['brand', 'surface'], ['brand', 'bg'],
  ['success', 'successSoft'], ['warn', 'warnSoft'], ['danger', 'dangerSoft'], ['info', 'infoSoft'], ['brand', 'brandSoft'],
  ['success', 'surface'], ['danger', 'surface'], ['warn', 'surface'], ['info', 'surface'],
];

describe.each([['light', lightPalette], ['dark', darkPalette]] as const)('%s palette contrast', (_name, p) => {
  it.each(TEXT_PAIRS)('%s on %s is at least 4.5:1', (fg, bg) => {
    expect(ratio(p[fg], p[bg])).toBeGreaterThanOrEqual(4.5);
  });
  it('icons / placeholders (faint) are at least 3:1 on the surface', () => {
    expect(ratio(p.faint, p.surface)).toBeGreaterThanOrEqual(3);
  });
});
