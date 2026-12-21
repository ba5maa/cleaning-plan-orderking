// Pure colour tokens (no React Native imports) so tests can check contrast.
export interface Palette {
  brand: string;
  brandDark: string;
  brandSoft: string;
  brandTint: string;
  onBrand: string;
  ink: string;
  text: string;
  muted: string;
  faint: string;
  line: string;
  surface: string;
  surfaceAlt: string;
  bg: string;
  success: string;
  successSoft: string;
  warn: string;
  warnSoft: string;
  danger: string;
  dangerSoft: string;
  info: string;
  infoSoft: string;
  neutralSoft: string;
  skeleton: string;
  overlay: string;
  shadow: string;
}

export const lightPalette: Palette = {
  brand: '#0f766e', brandDark: '#115e59', brandSoft: '#ccfbf1', brandTint: '#f0fdfa', onBrand: '#ffffff',
  ink: '#0f172a', text: '#1e293b', muted: '#556275', faint: '#76859a', line: '#e2e8f0',
  surface: '#ffffff', surfaceAlt: '#f8fafc', bg: '#f1f5f9',
  success: '#047857', successSoft: '#d1fae5', warn: '#b45309', warnSoft: '#fef3c7',
  danger: '#b91c1c', dangerSoft: '#fee2e2', info: '#1d4ed8', infoSoft: '#dbeafe',
  neutralSoft: '#e2e8f0', skeleton: '#dbe3ec', overlay: 'rgba(2,6,23,0.55)', shadow: '#0f172a',
};

// Dark: text/background pairs below keep >= 4.5:1 (verified by tests/theme-contrast.test.ts).
export const darkPalette: Palette = {
  brand: '#2dd4bf', brandDark: '#5eead4', brandSoft: '#0f3b37', brandTint: '#0c2a28', onBrand: '#042f2e',
  ink: '#f1f5f9', text: '#e2e8f0', muted: '#a3b0c2', faint: '#7b8aa0', line: '#26334a',
  surface: '#131c2e', surfaceAlt: '#18233a', bg: '#0a1220',
  success: '#6ee7b7', successSoft: '#06402f', warn: '#fcd34d', warnSoft: '#463208',
  danger: '#fca5a5', dangerSoft: '#4a1616', info: '#93c5fd', infoSoft: '#12306a',
  neutralSoft: '#26334a', skeleton: '#26334a', overlay: 'rgba(0,0,0,0.65)', shadow: '#000000',
};

