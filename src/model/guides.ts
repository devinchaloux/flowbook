import type { Rect } from './containers';

/**
 * Smart guides: while a step is dragged on a Freeform sheet, it snaps to line up with the
 * edges and centers of the steps around it, or to leave the same gap as its neighbors do.
 */

/** 'x' is about left-to-right positions (guides drawn as vertical lines), 'y' top-to-bottom. */
type Axis = 'x' | 'y';

export type Guide =
  /** Edges or centers in line at `at`, drawn from one step to the other. */
  | { kind: 'line'; axis: Axis; at: number; from: number; to: number }
  /** Equal gaps along the axis, each drawn at `at` across it. */
  | { kind: 'gaps'; axis: Axis; gaps: { from: number; to: number; at: number }[] };

export interface Snap {
  dx: number;
  dy: number;
  /** Whether a guide decided each direction (otherwise it's free for the grid). */
  snappedX: boolean;
  snappedY: boolean;
  guides: Guide[];
}

/** Steps have whole-number positions, so centers can be half a unit out and still count. */
const CLOSE = 0.75;

const start = (r: Rect, a: Axis) => (a === 'x' ? r.x : r.y);
const length = (r: Rect, a: Axis) => (a === 'x' ? r.width : r.height);
const end = (r: Rect, a: Axis) => start(r, a) + length(r, a);
const middle = (r: Rect, a: Axis) => start(r, a) + length(r, a) / 2;
const other = (a: Axis): Axis => (a === 'x' ? 'y' : 'x');

/** Edges line up with edges and centers with centers. */
function lines(r: Rect, a: Axis) {
  return { edges: [start(r, a), end(r, a)], center: middle(r, a) };
}

/** Pairs of lines the two could share: how far to move, and where the shared line is. */
function alignments(moving: Rect, still: Rect, a: Axis): { by: number; at: number }[] {
  const m = lines(moving, a);
  const s = lines(still, a);
  return [
    { by: s.center - m.center, at: s.center },
    ...s.edges.flatMap((at) => m.edges.map((from) => ({ by: at - from, at }))),
  ];
}

/** The steps in the same row (or column) as the dragged one: the nearest two on each side. */
function neighbors(moving: Rect, others: Rect[], a: Axis) {
  const b = other(a);
  const inRow = others.filter((r) => start(r, b) < end(moving, b) && end(r, b) > start(moving, b));
  const before = inRow
    .filter((r) => middle(r, a) < middle(moving, a))
    .sort((p, q) => end(q, a) - end(p, a));
  const after = inRow
    .filter((r) => middle(r, a) >= middle(moving, a))
    .sort((p, q) => start(p, a) - start(q, a));
  return { before, after };
}

/** Places with equal gaps: between two neighbors, or carrying on the spacing of two in a row. */
function spacings(moving: Rect, others: Rect[], a: Axis): { by: number; rects: Rect[] }[] {
  const { before, after } = neighbors(moving, others, a);
  const found: { by: number; rects: Rect[] }[] = [];
  const add = (at: number, rects: Rect[]) => found.push({ by: at - start(moving, a), rects });
  const [p, pp] = before;
  const [n, nn] = after;
  if (p && n) {
    const room = start(n, a) - end(p, a) - length(moving, a);
    if (room > 0) add(end(p, a) + room / 2, [p, n]);
  }
  if (p && pp && start(p, a) > end(pp, a)) add(end(p, a) + start(p, a) - end(pp, a), [pp, p]);
  if (n && nn && start(nn, a) > end(n, a))
    add(start(n, a) - (start(nn, a) - end(n, a)) - length(moving, a), [n, nn]);
  return found;
}

/** The smallest move, within reach, that lines the step up or evens out its spacing. */
function best(moving: Rect, others: Rect[], a: Axis, reach: number): number | null {
  const moves = [
    ...others.flatMap((r) => alignments(moving, r, a).map((m) => m.by)),
    ...spacings(moving, others, a).map((s) => s.by),
  ].filter((by) => Math.abs(by) <= reach);
  return moves.length ? moves.reduce((x, y) => (Math.abs(y) < Math.abs(x) ? y : x)) : null;
}

/** What the step lines up with where it now is. */
export function guidesAt(moving: Rect, others: Rect[]): Guide[] {
  const guides: Guide[] = [];
  for (const a of ['x', 'y'] as const) {
    const b = other(a);
    const shared = new Map<number, { from: number; to: number }>();
    for (const r of others) {
      for (const { by, at } of alignments(moving, r, a)) {
        if (Math.abs(by) > CLOSE) continue;
        const line = shared.get(at) ?? { from: start(moving, b), to: end(moving, b) };
        shared.set(at, {
          from: Math.min(line.from, start(r, b)),
          to: Math.max(line.to, end(r, b)),
        });
      }
    }
    for (const [at, line] of shared) guides.push({ kind: 'line', axis: a, at, ...line });

    for (const { by, rects } of spacings(moving, others, a)) {
      if (Math.abs(by) > CLOSE) continue;
      const row = [...rects, moving].sort((p, q) => start(p, a) - start(q, a));
      const low = Math.max(...row.map((r) => start(r, b)));
      const high = Math.min(...row.map((r) => end(r, b)));
      const at = low < high ? (low + high) / 2 : middle(moving, b);
      guides.push({
        kind: 'gaps',
        axis: a,
        gaps: row.slice(1).map((r, i) => ({ from: end(row[i]!, a), to: start(r, a), at })),
      });
    }
  }
  return guides;
}

/** How far to move a dragged step so it lines up with others within `reach`. */
export function snapToOthers(moving: Rect, others: Rect[], reach: number): Omit<Snap, 'guides'> {
  const dx = best(moving, others, 'x', reach);
  const dy = best(moving, others, 'y', reach);
  return { dx: dx ?? 0, dy: dy ?? 0, snappedX: dx !== null, snappedY: dy !== null };
}
