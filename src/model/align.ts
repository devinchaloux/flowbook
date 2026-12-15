import type { SheetData } from '../format';
import { sizeOf, type Sizes } from './graph';

export type AlignMode = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';
export type DistributeAxis = 'horizontal' | 'vertical';

function selected(sheet: SheetData, ids: string[], sizes: Sizes) {
  const set = new Set(ids);
  return sheet.nodes
    .filter((n) => set.has(n.id))
    .map((n) => ({ node: n, size: sizeOf(sizes, n.id) }));
}

/** Line up the selected nodes on one edge or center line of their bounding box. */
export function alignNodes(sheet: SheetData, ids: string[], sizes: Sizes, mode: AlignMode): void {
  const items = selected(sheet, ids, sizes);
  if (items.length < 2) return;
  const left = Math.min(...items.map((i) => i.node.position.x));
  const right = Math.max(...items.map((i) => i.node.position.x + i.size.width));
  const top = Math.min(...items.map((i) => i.node.position.y));
  const bottom = Math.max(...items.map((i) => i.node.position.y + i.size.height));
  for (const { node, size } of items) {
    switch (mode) {
      case 'left':
        node.position.x = left;
        break;
      case 'center':
        node.position.x = (left + right) / 2 - size.width / 2;
        break;
      case 'right':
        node.position.x = right - size.width;
        break;
      case 'top':
        node.position.y = top;
        break;
      case 'middle':
        node.position.y = (top + bottom) / 2 - size.height / 2;
        break;
      case 'bottom':
        node.position.y = bottom - size.height;
        break;
    }
  }
}

/** Space the selected nodes evenly between the first and last one along an axis. */
export function distributeNodes(
  sheet: SheetData,
  ids: string[],
  sizes: Sizes,
  axis: DistributeAxis,
): void {
  const items = selected(sheet, ids, sizes);
  if (items.length < 3) return;
  const key = axis === 'horizontal' ? 'x' : 'y';
  const dim = axis === 'horizontal' ? 'width' : 'height';
  items.sort((a, b) => a.node.position[key] - b.node.position[key]);
  const first = items[0]!;
  const last = items[items.length - 1]!;
  const span = last.node.position[key] + last.size[dim] - first.node.position[key];
  const total = items.reduce((sum, i) => sum + i.size[dim], 0);
  const gap = (span - total) / (items.length - 1);
  let cursor = first.node.position[key];
  for (const item of items) {
    item.node.position[key] = cursor;
    cursor += item.size[dim] + gap;
  }
}
