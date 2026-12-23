import type { SheetData } from '../format';
import { DEFAULT_SIZE, findNode, sizeOf, type Sizes } from './graph';

/** A step's sides: top, right, bottom, left. */
export type Side = 't' | 'r' | 'b' | 'l';

/** Space to a step placed beside another, along and across: enough for a label on the way. */
const GAP = { t: 64, b: 64, l: 80, r: 80 };
/** Space to anything else. */
const CLEAR = 24;

/**
 * Where a new step goes beside another, on a sheet where steps stay where they are put: in the
 * middle of that side. When something is there already, it goes further along until it fits.
 */
export function spotBeside(
  sheet: SheetData,
  sizes: Sizes,
  id: string,
  side: Side,
): { x: number; y: number } {
  const node = findNode(sheet, id);
  if (!node) return { x: 0, y: 0 };
  const from = { ...node.position, ...sizeOf(sizes, id) };
  const { width, height } = DEFAULT_SIZE;
  const upright = side === 't' || side === 'b';
  const spot = upright
    ? {
        x: from.x + (from.width - width) / 2,
        y: side === 't' ? from.y - GAP.t - height : from.y + from.height + GAP.b,
      }
    : {
        x: side === 'l' ? from.x - GAP.l - width : from.x + from.width + GAP.r,
        y: from.y + (from.height - height) / 2,
      };
  const taken = sheet.nodes
    .filter((n) => n.type !== 'container' && n.id !== id)
    .map((n) => ({ ...n.position, ...sizeOf(sizes, n.id) }));
  for (let tries = 0; tries <= taken.length; tries++) {
    const hit = taken.find(
      (t) =>
        spot.x < t.x + t.width + CLEAR &&
        t.x < spot.x + width + CLEAR &&
        spot.y < t.y + t.height + CLEAR &&
        t.y < spot.y + height + CLEAR,
    );
    if (!hit) break;
    if (upright) spot.x = hit.x + hit.width + CLEAR + 16;
    else spot.y = hit.y + hit.height + CLEAR;
  }
  return { x: Math.round(spot.x), y: Math.round(spot.y) };
}
