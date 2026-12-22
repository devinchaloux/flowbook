import type { FlowEdgeData, FlowNodeData, SheetData } from '../format';
import type { Positions } from '../layout/elkLayout';
import { computeVisibility, graphOf, reach, reveal, startsOf } from './visibility';

/**
 * Collapsing branches while editing. This is the editor's own view: it is never saved, isn't
 * undone, and doesn't change what clients see (that is `defaultCollapsed`, in visibility.ts).
 *
 * On a Tidy sheet the steps left on screen close up around the gaps. Those places are kept
 * apart from the sheet's own, so the file always holds the layout with everything open.
 */
export interface Branches {
  collapsed: ReadonlySet<string>;
  /** Where steps are drawn while branches are collapsed (Tidy sheets only). */
  placed: Positions | null;
}

/** What the editor draws. */
export interface ShownSheet {
  /** The sheet's visible steps and connectors, at the places they are drawn. */
  sheet: SheetData;
  /** For each collapsed step on screen: how many steps opening it shows. */
  hiddenBy: ReadonlyMap<string, number>;
  /** Whether any step is hidden. */
  partial: boolean;
}

const collapsibleCache = new WeakMap<FlowEdgeData[], ReadonlySet<string>>();

/**
 * The steps with a branch to collapse: at least one step can only be reached through them.
 * (A step whose next step is also reached another way has nothing of its own to hide.)
 */
export function collapsibleSteps(sheet: SheetData): ReadonlySet<string> {
  // Only connectors matter, and they stay the same object while labels and places change.
  const cached = collapsibleCache.get(sheet.edges);
  if (cached) return cached;
  const g = graphOf(sheet);
  const starts = startsOf(sheet);
  const isStart = new Set(starts);
  const everything = sheet.nodes.length;
  const ids = new Set<string>();
  for (const id of g.order) {
    const next = g.out.get(id)!.filter((n) => n !== id && g.inc.has(n) && !isStart.has(n));
    if (!next.length) continue;
    if (
      next.some((n) => g.inc.get(n)!.every((from) => from === id || from === n)) ||
      reach(g, starts, new Set([id])).size < everything
    )
      ids.add(id);
  }
  collapsibleCache.set(sheet.edges, ids);
  return ids;
}

const NOTHING_HIDDEN: ReadonlyMap<string, number> = new Map();

/** The sheet as the editor draws it, with these branches collapsed. */
export function shownSheet(sheet: SheetData, branches: Branches | undefined): ShownSheet {
  const placed = sheet.layoutMode === 'tidy' ? branches?.placed : null;
  const can = branches?.collapsed.size ? collapsibleSteps(sheet) : null;
  const collapsed = new Set(can ? [...branches!.collapsed].filter((id) => can.has(id)) : []);
  if (!collapsed.size && !placed) return { sheet, hiddenBy: NOTHING_HIDDEN, partial: false };

  const { visible, hiddenBy } = computeVisibility(sheet, collapsed);
  // A group shows while any of its steps does.
  const filled = new Map<string, boolean>();
  for (const n of sheet.nodes)
    if (n.parentId) filled.set(n.parentId, filled.get(n.parentId) || visible.has(n.id));
  const nodes = sheet.nodes.filter((n) => visible.has(n.id) && filled.get(n.id) !== false);
  const shown = new Set(nodes.map((n) => n.id));
  const edges = sheet.edges.filter(
    (e) => shown.has(e.source) && shown.has(e.target) && !collapsed.has(e.source),
  );
  return {
    sheet: { ...sheet, nodes: placed ? place(nodes, edges, placed) : nodes, edges },
    hiddenBy,
    partial: nodes.length < sheet.nodes.length,
  };
}

const placedCache = new WeakMap<FlowNodeData, FlowNodeData>();

/** The step drawn at `p`. The same object as last time if nothing changed, so it isn't redrawn. */
function placedAt(node: FlowNodeData, p: Positions[string]): FlowNodeData {
  const size =
    p.width !== undefined && p.height !== undefined
      ? { width: p.width, height: p.height }
      : node.size;
  const same = (n: FlowNodeData) =>
    n.position.x === p.x &&
    n.position.y === p.y &&
    n.size?.width === size?.width &&
    n.size?.height === size?.height;
  if (same(node)) return node;
  const last = placedCache.get(node);
  if (last && same(last)) return last;
  const next = { ...node, position: { x: p.x, y: p.y }, ...(size ? { size } : {}) };
  placedCache.set(node, next);
  return next;
}

/**
 * Put steps at their drawn places. One without a place yet (just added, or in a branch that
 * was just opened) goes where the sheet has it relative to a step it is connected to, until
 * the next layout.
 */
function place(nodes: FlowNodeData[], edges: FlowEdgeData[], placed: Positions): FlowNodeData[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const at = new Map<string, Positions[string]>();
  const queue: string[] = [];
  for (const n of nodes) {
    const p = placed[n.id];
    if (!p) continue;
    at.set(n.id, p);
    queue.push(n.id);
  }
  if (at.size < nodes.length) {
    const near = new Map<string, string[]>();
    const link = (a: string, b: string) => near.set(a, [...(near.get(a) ?? []), b]);
    for (const e of edges) link(e.source, e.target);
    for (const e of edges) link(e.target, e.source);
    for (const n of nodes) {
      if (!n.parentId || !byId.has(n.parentId)) continue;
      link(n.id, n.parentId);
      link(n.parentId, n.id);
    }
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
      const from = byId.get(id)!.position;
      const to = at.get(id)!;
      for (const other of near.get(id) ?? []) {
        if (at.has(other)) continue;
        const own = byId.get(other)!.position;
        at.set(other, { x: own.x - from.x + to.x, y: own.y - from.y + to.y });
        queue.push(other);
      }
    }
  }
  return nodes.map((n) => (at.has(n.id) ? placedAt(n, at.get(n.id)!) : n));
}

/** Where every step of a sheet is, in the form a layout returns. */
export function positionsOf(sheet: SheetData): Positions {
  return Object.fromEntries(sheet.nodes.map((n) => [n.id, { ...n.position, ...n.size }]));
}

/** Open just enough branches to show all of `ids`. */
export function revealAll(
  sheet: SheetData,
  collapsed: ReadonlySet<string>,
  ids: string[],
): ReadonlySet<string> {
  let next = collapsed;
  for (const id of ids) {
    const { visible } = computeVisibility(sheet, next);
    if (!visible.has(id)) next = reveal(sheet, next, id);
  }
  return next;
}

/**
 * The hidden steps that move along with `ids` when they are moved by hand: everything after a
 * collapsed step that isn't on screen.
 */
export function hiddenAfter(sheet: SheetData, shown: ShownSheet, ids: string[]): string[] {
  const from = ids.filter((id) => shown.hiddenBy.has(id));
  if (!from.length) return [];
  const visible = new Set(shown.sheet.nodes.map((n) => n.id));
  return [...reach(graphOf(sheet), from, new Set())].filter((id) => !visible.has(id));
}

/** Steps and connectors that `after` adds or changes, other than where they are. */
export function changedSteps(before: SheetData, after: SheetData): string[] {
  const place = new Set(['position', 'size']);
  const old = new Map(before.nodes.map((n) => [n.id, n]));
  const same = (a: FlowNodeData, b: FlowNodeData) =>
    a === b ||
    [...new Set([...Object.keys(a), ...Object.keys(b)])].every(
      (k) =>
        place.has(k) ||
        JSON.stringify(a[k as keyof FlowNodeData]) === JSON.stringify(b[k as keyof FlowNodeData]),
    );
  const changed = after.nodes.filter((n) => !old.has(n.id) || !same(old.get(n.id)!, n));
  const oldEdges = new Map(before.edges.map((e) => [e.id, JSON.stringify(e)]));
  const edges = after.edges.filter((e) => oldEdges.get(e.id) !== JSON.stringify(e));
  return [...new Set([...changed.map((n) => n.id), ...edges.map((e) => e.target)])];
}
