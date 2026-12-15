import type { SheetData } from '../format';

/**
 * Expand and collapse for the viewer.
 *
 * A collapsed step stays visible but its connectors are not followed. A step is visible when
 * some route from a starting step reaches it without passing through a collapsed step. So
 * where branches merge back together, collapsing one branch hides only what is reachable
 * solely through it.
 */

interface Graph {
  order: string[];
  out: Map<string, string[]>;
  inc: Map<string, string[]>;
}

function graphOf(sheet: SheetData): Graph {
  const order = sheet.nodes.map((n) => n.id);
  const out = new Map(order.map((id) => [id, [] as string[]]));
  const inc = new Map(order.map((id) => [id, [] as string[]]));
  for (const e of sheet.edges) {
    out.get(e.source)?.push(e.target);
    inc.get(e.target)?.push(e.source);
  }
  return { order, out, inc };
}

/**
 * Where reading starts: steps nothing points to. A loop with no way in gets its first step,
 * so every step is reachable from some start.
 */
export function startsOf(sheet: SheetData): string[] {
  const g = graphOf(sheet);
  const starts = g.order.filter((id) => g.inc.get(id)!.length === 0);
  const seen = reach(g, starts, new Set());
  for (const id of g.order) {
    if (seen.has(id)) continue;
    starts.push(id);
    for (const r of reach(g, [id], new Set())) seen.add(r);
  }
  return starts;
}

function reach(g: Graph, from: string[], collapsed: ReadonlySet<string>): Set<string> {
  const seen = new Set<string>(from);
  const queue = [...from];
  while (queue.length) {
    const id = queue.shift()!;
    if (collapsed.has(id)) continue;
    for (const next of g.out.get(id) ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen;
}

export function hasChildren(sheet: SheetData, id: string): boolean {
  return sheet.edges.some((e) => e.source === id);
}

export interface Visibility {
  visible: Set<string>;
  /** For each visible collapsed step: how many steps it hides ("+7"). */
  hiddenBy: Map<string, number>;
}

export function computeVisibility(sheet: SheetData, collapsed: ReadonlySet<string>): Visibility {
  const g = graphOf(sheet);
  const starts = startsOf(sheet);
  const visible = reach(g, starts, collapsed);
  const hiddenBy = new Map<string, number>();
  for (const id of collapsed) {
    if (!visible.has(id)) continue;
    const without = new Set(collapsed);
    without.delete(id);
    hiddenBy.set(id, reach(g, starts, without).size - visible.size);
  }
  return { visible, hiddenBy };
}

/** Level of each step: 1 for starting steps, then one more per connector, shortest route. */
export function levelsOf(sheet: SheetData): Map<string, number> {
  const g = graphOf(sheet);
  const level = new Map<string, number>();
  const queue = startsOf(sheet);
  for (const id of queue) level.set(id, 1);
  while (queue.length) {
    const id = queue.shift()!;
    for (const next of g.out.get(id) ?? []) {
      if (!level.has(next)) {
        level.set(next, level.get(id)! + 1);
        queue.push(next);
      }
    }
  }
  return level;
}

/** What the author asked clients to see first: chosen steps, and every step at one level. */
export function defaultCollapsed(sheet: SheetData): Set<string> {
  const collapsed = new Set<string>();
  const levels = sheet.collapseBelowLevel ? levelsOf(sheet) : null;
  for (const node of sheet.nodes) {
    if (!hasChildren(sheet, node.id)) continue;
    // Only steps at that level close; opening one then shows its whole branch.
    const atLevel = levels !== null && levels.get(node.id) === sheet.collapseBelowLevel;
    if (node.defaultCollapsed || atLevel) collapsed.add(node.id);
  }
  return collapsed;
}

/** Every step that has something under it: "Collapse all" leaves only the starting steps. */
export function allCollapsible(sheet: SheetData): Set<string> {
  return new Set(sheet.nodes.filter((n) => hasChildren(sheet, n.id)).map((n) => n.id));
}

/**
 * Expand just enough to show `target`: open the collapsed steps on the route to it that
 * passes through the fewest collapsed steps.
 */
export function reveal(
  sheet: SheetData,
  collapsed: ReadonlySet<string>,
  target: string,
): Set<string> {
  const g = graphOf(sheet);
  // Shortest route where leaving a collapsed step costs 1 and leaving an open one costs 0.
  const dist = new Map<string, number>();
  const from = new Map<string, string>();
  const deque = startsOf(sheet);
  for (const id of deque) dist.set(id, 0);
  while (deque.length) {
    const id = deque.shift()!;
    const cost = collapsed.has(id) ? 1 : 0;
    for (const next of g.out.get(id) ?? []) {
      const d = dist.get(id)! + cost;
      if (d >= (dist.get(next) ?? Infinity)) continue;
      dist.set(next, d);
      from.set(next, id);
      if (cost === 0) deque.unshift(next);
      else deque.push(next);
    }
  }
  const result = new Set(collapsed);
  for (let at = from.get(target); at !== undefined; at = from.get(at)) result.delete(at);
  return result;
}

/** The routes from the start to `id`: its ancestors and the connectors between them. */
export function routeTo(sheet: SheetData, id: string): { nodes: Set<string>; edges: Set<string> } {
  const g = graphOf(sheet);
  const nodes = new Set([id]);
  const queue = [id];
  while (queue.length) {
    for (const prev of g.inc.get(queue.shift()!) ?? []) {
      if (!nodes.has(prev)) {
        nodes.add(prev);
        queue.push(prev);
      }
    }
  }
  const edges = new Set(
    sheet.edges.filter((e) => nodes.has(e.source) && nodes.has(e.target)).map((e) => e.id),
  );
  return { nodes, edges };
}

/** Steps whose label, notes or HubSpot fields contain the query, top to bottom. */
export function searchSheet(sheet: SheetData, query: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return sheet.nodes
    .filter((n) =>
      [n.label, n.details, ...Object.values(n.hubspot ?? {}).map(String)]
        .join('\n')
        .toLowerCase()
        .includes(q),
    )
    .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)
    .map((n) => n.id);
}
