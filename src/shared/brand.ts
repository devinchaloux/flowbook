import type { BrandFont, BrandThemeData } from '../format';

/** Font choices use fonts already on the reader's computer, so nothing is downloaded. */
export const fontStacks: Record<BrandFont, string> = {
  system: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  humanist: "Seravek, 'Gill Sans Nova', Ubuntu, Calibri, 'DejaVu Sans', sans-serif",
  geometric: "Avenir, 'Avenir Next', Montserrat, Corbel, 'URW Gothic', sans-serif",
  serif: "Charter, 'Bitstream Charter', 'Sitka Text', Cambria, Georgia, serif",
};

export const fontNames: Record<BrandFont, string> = {
  system: 'Clean',
  humanist: 'Humanist',
  geometric: 'Geometric',
  serif: 'Serif',
};

export const DEFAULT_PRIMARY = '#2f5bd3';

function channels(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** White or near-black, whichever reads better on the color. */
export function inkOn(hex: string): string {
  const [r, g, b] = channels(hex).map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.4 ? '#1d2330' : '#ffffff';
}

/** CSS variables for a brand theme. */
export function brandStyle(theme: BrandThemeData | undefined): Record<string, string> {
  const primary = theme?.primary ?? DEFAULT_PRIMARY;
  const [r, g, b] = channels(primary);
  return {
    '--accent': primary,
    '--accent-ink': inkOn(primary),
    '--accent-soft': `rgba(${r}, ${g}, ${b}, 0.12)`,
    '--brand-font': fontStacks[theme?.font ?? 'system'],
  };
}
