import { BrandTheme, type BrandThemeData } from '../format';

/**
 * A person's own default brand theme, kept in this browser and given to each new workbook,
 * so the team sets their branding once rather than in every file.
 */
const KEY = 'flowbook.brandTheme';

export function readDefaultBrand(): BrandThemeData | undefined {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return undefined;
    const parsed = BrandTheme.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

export function saveDefaultBrand(theme: BrandThemeData): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(theme));
    return true;
  } catch {
    return false;
  }
}

export const emptyBrand = (): BrandThemeData => BrandTheme.parse({});
