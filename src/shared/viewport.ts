import type { LayoutDirection } from '../format';

/** Where the canvas looks, in React Flow terms: screen = flow * zoom + (x, y). */
export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** Room to keep clear at each edge of the canvas, e.g. for a floating toolbar. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Below this zoom, labels get hard to read: open at 100% at the start instead. */
export const READABLE_ZOOM = 0.75;

/**
 * How far to move the view so `box` comes inside `area` (both in screen terms), moving as
 * little as possible. When it doesn't fit, its top and left edges win.
 */
export function panInto(box: Rect, area: Rect): { dx: number; dy: number } {
  const shift = (from: number, size: number, low: number, room: number) =>
    from < low
      ? low - from
      : from + size > low + room
        ? Math.max(low + room - from - size, low - from)
        : 0;
  return {
    dx: shift(box.x, box.width, area.x, area.width),
    dy: shift(box.y, box.height, area.y, area.height),
  };
}

/** The smallest box around all of these. Null for none. */
export function boundsOf(rects: Rect[]): Rect | null {
  if (!rects.length) return null;
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  const right = Math.max(...rects.map((r) => r.x + r.width));
  const bottom = Math.max(...rects.map((r) => r.y + r.height));
  return { x, y, width: right - x, height: bottom - y };
}

/** Zoom levels the zoom buttons and Ctrl/⌘+= and − step through. */
export const ZOOM_STEPS = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 2, 2.5];

export function nextZoom(current: number, direction: 1 | -1, min = 0.1, max = 2.5): number {
  const steps = ZOOM_STEPS.filter((z) => z >= min && z <= max);
  // A little slack, so 99.9% after a fit counts as 100%.
  const next =
    direction > 0
      ? steps.find((z) => z > current * 1.01)
      : [...steps].reverse().find((z) => z < current * 0.99);
  return next ?? (direction > 0 ? max : min);
}

/** The viewport that shows all of `bounds`, centered in the space inside the insets. */
export function fitViewport(
  bounds: Rect,
  view: { width: number; height: number },
  insets: Insets,
  { minZoom = 0.1, maxZoom = 1 }: { minZoom?: number; maxZoom?: number } = {},
): Viewport {
  const width = Math.max(1, view.width - insets.left - insets.right);
  const height = Math.max(1, view.height - insets.top - insets.bottom);
  const raw = Math.min(width / Math.max(1, bounds.width), height / Math.max(1, bounds.height));
  const zoom = Math.min(maxZoom, Math.max(minZoom, raw));
  return {
    x: insets.left + (width - bounds.width * zoom) / 2 - bounds.x * zoom,
    y: insets.top + (height - bounds.height * zoom) / 2 - bounds.y * zoom,
    zoom,
  };
}

/**
 * How a sheet opens: all of it, if that is readable; otherwise at 100% with the start of the
 * flow at the top (or left) edge. Along the other axis the start is centered, without
 * scrolling past the edge of the diagram.
 */
export function readableViewport(
  bounds: Rect,
  start: Rect | null,
  view: { width: number; height: number },
  insets: Insets,
  direction: LayoutDirection,
): Viewport {
  const fit = fitViewport(bounds, view, insets);
  if (fit.zoom >= READABLE_ZOOM || !start) return fit;
  const width = view.width - insets.left - insets.right;
  const height = view.height - insets.top - insets.bottom;
  /** Center `at` in `size`, but keep the diagram's edges from coming inside the view. */
  const across = (offset: number, size: number, lo: number, extent: number, at: number) => {
    if (extent <= size) return offset + (size - extent) / 2 - lo;
    const centered = offset + size / 2 - at;
    return Math.min(offset - lo, Math.max(offset + size - (lo + extent), centered));
  };
  if (direction === 'right') {
    return {
      x: insets.left - Math.max(bounds.x, start.x),
      y: across(insets.top, height, bounds.y, bounds.height, start.y + start.height / 2),
      zoom: 1,
    };
  }
  return {
    x: across(insets.left, width, bounds.x, bounds.width, start.x + start.width / 2),
    y: insets.top - Math.max(bounds.y, start.y),
    zoom: 1,
  };
}

/**
 * The step a reader starts from: one with nothing leading into it and something after it,
 * nearest the top (or the left, for left-to-right sheets). Containers don't count.
 */
export function startStep<T extends Rect & { id: string }>(
  steps: T[],
  edges: { source: string; target: string }[],
  direction: LayoutDirection,
): T | null {
  const targets = new Set(edges.map((e) => e.target));
  const sources = new Set(edges.map((e) => e.source));
  const roots = steps.filter((s) => !targets.has(s.id) && sources.has(s.id));
  const pool = roots.length ? roots : steps;
  const [main, cross] = direction === 'right' ? (['x', 'y'] as const) : (['y', 'x'] as const);
  let best: T | null = null;
  for (const s of pool) {
    if (!best || s[main] < best[main] || (s[main] === best[main] && s[cross] < best[cross]))
      best = s;
  }
  return best;
}
