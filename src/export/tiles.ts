import type { Rect } from '../model/containers';

/**
 * How to cut a large diagram into pages. Each step (and connector label) belongs to the one
 * piece that holds its center and is drawn whole on that page, never cut in two; connectors and
 * group outlines are cut at the piece's edge. Cuts go where they cross the fewest steps, and
 * share the diagram evenly, so no page is left with a single step.
 */

type Span = [number, number];

/** Edges of the pieces along one direction, from 0 to `total`. */
export function cuts(total: number, page: number, spans: Span[]): number[] {
  const crossing = (at: number) => spans.filter(([a, b]) => a < at && at < b).length;
  const edges = [0];
  let start = 0;
  while (total - start > page) {
    const limit = start + page;
    // Just past the end of a step, or the full page: whichever crosses the fewest steps,
    // and the furthest along of those. Pieces stay at least 40% of a page.
    const candidates = [limit, ...spans.map(([, b]) => b + 8)].filter(
      (at) => at > start + page * 0.4 && at <= limit,
    );
    let best = limit;
    for (const at of candidates) {
      const [c, d] = [crossing(at), crossing(best)];
      if (c < d || (c === d && at > best)) best = at;
    }
    // An even share of what's left, if a cut near it is as clean and needs no extra piece.
    const pieces = Math.ceil((total - start) / page);
    const share = start + (total - start) / pieces;
    const even = candidates
      .filter((at) => crossing(at) <= crossing(best) && total - at <= (pieces - 1) * page)
      .sort((a, b) => Math.abs(a - share) - Math.abs(b - share))[0];
    if (even !== undefined) best = even;
    edges.push(best);
    start = best;
  }
  edges.push(total);
  return edges;
}

export interface Tile extends Rect {
  /** The boxes drawn on this page (indexes into the drawing's boxes). */
  owned: number[];
  /** The area to show: the piece, grown to hold its steps whole. */
  extent: Rect;
}

const union = (a: Rect, b: Rect): Rect => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
};

/** Page-sized pieces of a `width` × `height` drawing, row by row, leaving out empty ones. */
export function tiles(
  width: number,
  height: number,
  page: { width: number; height: number },
  boxes: Rect[],
): Tile[] {
  const xs = cuts(
    width,
    page.width,
    boxes.map((b) => [b.x, b.x + b.width]),
  );
  const ys = cuts(
    height,
    page.height,
    boxes.map((b) => [b.y, b.y + b.height]),
  );
  const out: Tile[] = [];
  for (let r = 0; r < ys.length - 1; r++) {
    for (let c = 0; c < xs.length - 1; c++) {
      const piece = {
        x: xs[c]!,
        y: ys[r]!,
        width: xs[c + 1]! - xs[c]!,
        height: ys[r + 1]! - ys[r]!,
      };
      const owned: number[] = [];
      let extent: Rect = piece;
      boxes.forEach((b, i) => {
        const cx = b.x + b.width / 2;
        const cy = b.y + b.height / 2;
        const last = (edges: number[], at: number) => at === edges.at(-1);
        const inX =
          cx >= piece.x && (cx < piece.x + piece.width || last(xs, piece.x + piece.width));
        const inY =
          cy >= piece.y && (cy < piece.y + piece.height || last(ys, piece.y + piece.height));
        if (inX && inY) {
          owned.push(i);
          extent = union(extent, b);
        }
      });
      if (owned.length || boxes.length === 0) out.push({ ...piece, owned, extent });
    }
  }
  return out;
}

/**
 * Pieces per page. A drawing cut only across (one row of pieces, as with a long left-to-right
 * flow) wraps like lines of text: as many strips on a page as fit. Otherwise one per page.
 */
export function packStrips(pieces: Tile[], pageHeight: number, scale: number, gap = 24): Tile[][] {
  const oneRow = pieces.every((p) => p.y === pieces[0]?.y);
  if (!oneRow || pieces.length < 2) return pieces.map((p) => [p]);
  const pages: Tile[][] = [];
  let used = Infinity;
  for (const piece of pieces) {
    const height = piece.extent.height * scale;
    if (used + gap + height > pageHeight) {
      pages.push([piece]);
      used = height;
    } else {
      pages.at(-1)!.push(piece);
      used += gap + height;
    }
  }
  return pages;
}

export interface SplitPlan {
  scale: number;
  pages: Tile[][];
  /** Cut both across and down: the hardest to put back together. */
  grid: boolean;
}

/**
 * How a drawing splits over pages with this much room. It is drawn at `scale`, or a little
 * smaller (down to `minScale`) when that keeps its full width, or height, on every page.
 */
export function splitPlan(
  drawing: { width: number; height: number; boxes: Rect[] },
  area: { width: number; height: number },
  scale: number,
  minScale: number,
): SplitPlan {
  const at = (s: number): SplitPlan => {
    const page = { width: area.width / s, height: area.height / s };
    const pieces = tiles(drawing.width, drawing.height, page, drawing.boxes);
    return {
      scale: s,
      pages: packStrips(pieces, area.height, s),
      grid: drawing.width > page.width && drawing.height > page.height,
    };
  };
  const plan = at(scale);
  if (!plan.grid) return plan;
  const whole = Math.max(area.width / drawing.width, area.height / drawing.height);
  return whole >= minScale ? at(whole) : plan;
}
