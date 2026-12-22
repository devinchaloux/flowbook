import type { SheetData } from '../format';
import { containerRects, isContainer, type Rect } from '../model/containers';
import { sizeOf, type Sizes } from '../model/graph';
import { guidesAt, snapToOthers, type Guide } from '../model/guides';

/** How close, in screen pixels, a step has to come before it snaps into line. */
const REACH = 6;

interface Options {
  grid: number;
  zoom: number;
  /** What's on screen: steps out of sight don't pull. */
  view?: Rect;
}

/**
 * Where dragged steps land on a Freeform sheet: lined up with a step nearby if one is close,
 * otherwise on the grid. Steps dragged together move as one, keeping their arrangement.
 */
export function snapDrag(
  sheet: SheetData,
  sizes: Sizes,
  moves: { id: string; x: number; y: number }[],
  { grid, zoom, view }: Options,
): { dx: number; dy: number; guides: Guide[] } {
  const boxes = containerRects(sheet, sizes);
  const moved = new Set(moves.map((m) => m.id));
  const all: Rect[] = moves.map((m) => {
    const { width, height } = boxes.get(m.id) ?? sizeOf(sizes, m.id);
    return { x: m.x, y: m.y, width, height };
  });
  const x = Math.min(...all.map((r) => r.x));
  const y = Math.min(...all.map((r) => r.y));
  const moving: Rect = {
    x,
    y,
    width: Math.max(...all.map((r) => r.x + r.width)) - x,
    height: Math.max(...all.map((r) => r.y + r.height)) - y,
  };

  // Steps line up with steps. A group lines up with other groups and the steps outside it.
  const movesGroup = moves.some((m) => boxes.has(m.id));
  const others: Rect[] = [];
  for (const node of sheet.nodes) {
    if (moved.has(node.id) || (node.parentId && moved.has(node.parentId))) continue;
    if (isContainer(node) && !movesGroup) continue;
    const rect = boxes.get(node.id) ?? { ...node.position, ...sizeOf(sizes, node.id) };
    if (!view || overlaps(rect, view)) others.push(rect);
  }

  const snap = snapToOthers(moving, others, REACH / zoom);
  const toGrid = (at: number) => Math.round(at / grid) * grid - at;
  // Whole numbers, as the file stores them.
  const dx = Math.round(x + (snap.snappedX ? snap.dx : toGrid(x))) - x;
  const dy = Math.round(y + (snap.snappedY ? snap.dy : toGrid(y))) - y;
  return { dx, dy, guides: guidesAt({ ...moving, x: x + dx, y: y + dy }, others) };
}

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
