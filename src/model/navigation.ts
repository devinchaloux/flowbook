import type { SheetData } from '../format';
import { childrenOf, parentsOf, sizeOf, type Sizes } from './graph';

export type Direction = 'up' | 'down' | 'left' | 'right';

/**
 * Find the node to move to when pressing an arrow key. Along the flow, that is the first step
 * after this one (a question goes to its Yes), or the closest step before it. Otherwise it is
 * the closest node whose center lies in that direction, preferring nodes that line up with the
 * current one. Works for any layout.
 */
export function nearestInDirection(
  sheet: SheetData,
  sizes: Sizes,
  fromId: string,
  direction: Direction,
): string | null {
  const center = (id: string, x: number, y: number) => {
    const s = sizeOf(sizes, id);
    return { x: x + s.width / 2, y: y + s.height / 2 };
  };
  const from = sheet.nodes.find((n) => n.id === fromId);
  if (!from) return null;
  const a = center(from.id, from.position.x, from.position.y);

  const [onward, back] = sheet.layoutDirection === 'right' ? ['right', 'left'] : ['down', 'up'];
  const linked = new Set(
    direction === onward
      ? childrenOf(sheet, fromId)
      : direction === back
        ? parentsOf(sheet, fromId)
        : [],
  );

  let best: { id: string; score: number } | null = null;
  let bestLinked: { id: string; score: number } | null = null;
  for (const node of sheet.nodes) {
    if (node.id === fromId) continue;
    const b = center(node.id, node.position.x, node.position.y);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    // Distance along the arrow's direction, and sideways from it.
    const along = { up: -dy, down: dy, left: -dx, right: dx }[direction];
    const across = direction === 'up' || direction === 'down' ? Math.abs(dx) : Math.abs(dy);
    if (along <= 1) continue;
    const score = along + across * 2;
    if (!best || score < best.score) best = { id: node.id, score };
    if (!linked.has(node.id)) continue;
    // Of the steps after this one, the first in reading order: leftmost, or topmost.
    const place = direction === onward ? (onward === 'down' ? b.x : b.y) : score;
    if (!bestLinked || place < bestLinked.score) bestLinked = { id: node.id, score: place };
  }
  return (bestLinked ?? best)?.id ?? null;
}
