import type { BrandFont, BrandThemeData } from '../format';
import { typefaceOf, typefaces } from './typefaces';

/** Fonts already on the reader's computer, so they differ from one computer to the next. */
export const fontStacks: Record<BrandFont, string> = {
  system: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  humanist: "Seravek, 'Gill Sans Nova', Ubuntu, Calibri, 'DejaVu Sans', sans-serif",
  geometric: "Avenir, 'Avenir Next', Montserrat, Corbel, 'URW Gothic', sans-serif",
  serif: "Charter, 'Bitstream Charter', 'Sitka Text', Cambria, Georgia, serif",
};

export const fontNames: Record<BrandFont, string> = {
  system: 'Clean (default)',
  humanist: 'Humanist',
  geometric: 'Geometric',
  serif: 'Serif',
};

/** The CSS font for a brand: its typeface, or a font on the reader's computer. */
export function fontStackOf(theme: BrandThemeData | undefined): string {
  const id = typefaceOf(theme);
  if (!id) return fontStacks[theme?.font ?? 'system'];
  // Characters it lacks, such as arrows in some typefaces, come from the computer's font.
  return `'${typefaces[id].family}', ${fontStacks.system}`;
}

export const DEFAULT_PRIMARY = '#2f5bd3';

function channels(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two #rrggbb colors, from 1 to 21. */
export function contrast(a: string, b: string): number {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

const INK = '#1d2330';

/** White or near-black, whichever reads better on the color. */
export function inkOn(hex: string): string {
  return contrast(hex, '#ffffff') >= contrast(hex, INK) ? '#ffffff' : INK;
}

const hex2 = (n: number) => Math.round(n).toString(16).padStart(2, '0');

/**
 * The color, darkened just enough for small text on white (4.5:1). A light brand color still
 * fills buttons and borders; text in it uses this.
 */
export function readableOnWhite(hex: string): string {
  const [r, g, b] = channels(hex);
  for (let k = 1; k > 0; k -= 0.02) {
    const next = `#${hex2(r * k)}${hex2(g * k)}${hex2(b * k)}`;
    if (contrast(next, '#ffffff') >= 4.5) return next;
  }
  return INK;
}

/** CSS variables for a brand theme. */
export function brandStyle(theme: BrandThemeData | undefined): Record<string, string> {
  const primary = theme?.primary ?? DEFAULT_PRIMARY;
  const [r, g, b] = channels(primary);
  return {
    '--accent': primary,
    '--accent-ink': inkOn(primary),
    '--accent-text': readableOnWhite(primary),
    '--accent-soft': `rgba(${r}, ${g}, ${b}, 0.12)`,
    '--brand-font': fontStackOf(theme),
  };
}
