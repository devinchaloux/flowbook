import { stepKind, type PaletteColor, type SheetData } from '../format';
import { defaultColor, nodeTypeInfo, paletteNames } from './theme';

export interface LegendEntry {
  color: PaletteColor;
  /** What readers see: the author's name for the color, or one worked out from the steps. */
  label: string;
  /** The worked-out name, shown as the placeholder when the author renames an entry. */
  defaultLabel: string;
}

/**
 * The color key for a sheet, built from the colors its steps use, in the order they appear.
 * A color used only by the step types it belongs to is named after them ("Decision");
 * one shared by many types is just "Steps", and a color chosen by hand is named after the color
 * until the author renames it.
 */
export function legendEntries(sheet: SheetData): LegendEntry[] {
  const byColor = new Map<PaletteColor, { types: Set<string>; chosen: boolean }>();
  for (const node of sheet.nodes) {
    if (node.type === 'container') continue;
    const color = node.style?.color ?? defaultColor(node.type);
    const entry = byColor.get(color) ?? { types: new Set(), chosen: false };
    entry.types.add(nodeTypeInfo[stepKind(node)].label);
    if (color !== defaultColor(node.type)) entry.chosen = true;
    byColor.set(color, entry);
  }
  return [...byColor].map(([color, { types, chosen }]) => {
    const defaultLabel = chosen
      ? paletteNames[color]
      : types.size > 3
        ? 'Steps'
        : [...types].join(', ');
    return { color, defaultLabel, label: sheet.legend?.labels?.[color] || defaultLabel };
  });
}

/** Shown when the sheet uses two or more colors and the author hasn't hidden it. */
export function showsLegend(sheet: SheetData): boolean {
  return !sheet.legend?.hidden && legendEntries(sheet).length >= 2;
}
