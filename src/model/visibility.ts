import type { FlowEdgeData, FlowNodeData, SheetData } from '../format';
import { isContainer, membersByContainer } from './containers';
import { stepNumbered } from './stepNumbers';

/**
 * Expand and collapse for the viewer.
 *
 * A collapsed step stays visible but its connectors are not followed. A step is visible when
 * some route from a starting step reaches it without passing through a collapsed step. So
 * where branches merge back together, collapsing one branch hides only what is reachable
 * solely through it.
 */

export interface Graph {
  order: string[];
  out: Map<string, string[]>;
  inc: Map<string, string[]>;
}

export function graphOf(sheet: SheetData): Graph {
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

export function reach(g: Graph, from: string[], collapsed: ReadonlySet<string>): Set<string> {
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

/**
 * What the author asked clients to see first: chosen steps and containers, and every step at
 * one level.
 */
export function defaultCollapsed(sheet: SheetData): Set<string> {
  const collapsed = new Set<string>();
  const levels = sheet.collapseBelowLevel ? levelsOf(sheet) : null;
  for (const [id, members] of membersByContainer(sheet)) {
    if (members.length && sheet.nodes.find((n) => n.id === id)?.defaultCollapsed) collapsed.add(id);
  }
  for (const node of sheet.nodes) {
    if (isContainer(node) || !hasChildren(sheet, node.id)) continue;
    // Only steps at that level close; opening one then shows its whole branch.
    const atLevel = levels !== null && levels.get(node.id) === sheet.collapseBelowLevel;
    if (node.defaultCollapsed || atLevel) collapsed.add(node.id);
  }
  return collapsed;
}

/**
 * "Collapse all": every step that has something under it, and every container with steps in
 * it, leaving only the starting steps and closed containers.
 */
export function allCollapsible(sheet: SheetData): Set<string> {
  const ids = new Set(
    sheet.nodes.filter((n) => !isContainer(n) && hasChildren(sheet, n.id)).map((n) => n.id),
  );
  for (const [id, members] of membersByContainer(sheet)) if (members.length) ids.add(id);
  return ids;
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

/** Whether a step's label, notes, open question or HubSpot fields contain the query. */
function mentions(n: FlowNodeData, query: string): boolean {
  return [
    n.label,
    n.details,
    n.openQuestion,
    n.internalNotes,
    ...Object.values(n.hubspot ?? {}).map(String),
  ]
    .join('\n')
    .toLowerCase()
    .includes(query.trim().toLowerCase());
}

/**
 * The steps that match a query, top to bottom. On a numbered sheet, "12" or "step 12" finds that
 * step first.
 */
export function searchSheet(
  sheet: SheetData,
  query: string,
  matches?: (node: FlowNodeData, query: string) => boolean,
): string[] {
  if (!query.trim()) return [];
  const found = sheet.nodes
    .filter((n) => (matches ?? mentions)(n, query))
    .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)
    .map((n) => n.id);
  // Other searches, such as for what can be replaced, look at the text only.
  const numbered = matches ? undefined : stepNumbered(sheet, query);
  return numbered ? [numbered, ...found.filter((id) => id !== numbered)] : found;
}

// ---------------------------------------------------------------------------
// Containers

export interface ReaderView {
  /** The sheet as drawn: closed containers stand in for their steps. */
  sheet: SheetData;
  visible: Set<string>;
  /** For each visible collapsed step: how many steps it hides. */
  hiddenBy: Map<string, number>;
  /** Closed containers and how many steps each holds. */
  closed: Map<string, number>;
}

/**
 * What readers see, with containers and branches open or closed. A closed container becomes a
 * single step: connectors to and from its steps attach to it instead, so the flow still reads
 * through it. Closing a container hides only what's inside it; closing a step hides its branch.
 */
export function readerView(sheet: SheetData, collapsed: ReadonlySet<string>): ReaderView {
  const members = membersByContainer(sheet);
  const closed = new Map<string, number>();
  const standIn = new Map<string, string>();
  for (const [id, ids] of members) {
    if (!collapsed.has(id) || ids.length === 0) continue;
    closed.set(id, ids.length);
    for (const m of ids) standIn.set(m, id);
  }
  const at = (id: string) => standIn.get(id) ?? id;

  const seen = new Set<string>();
  const edges: FlowEdgeData[] = [];
  for (const e of sheet.edges) {
    const source = at(e.source);
    const target = at(e.target);
    const key = `${source}>${target}`;
    if (source === target || seen.has(key)) continue;
    seen.add(key);
    edges.push(source === e.source && target === e.target ? e : { ...e, source, target });
  }
  const view: SheetData = {
    ...sheet,
    nodes: sheet.nodes
      .filter((n) => !standIn.has(n.id))
      .map((n) => {
        if (!closed.has(n.id)) return n;
        // Drawn as a step, so its saved box size doesn't apply.
        const { size: _size, ...rest } = n;
        void _size;
        return rest;
      }),
    edges,
  };

  // Branches close at steps; containers aren't branches.
  const branches = new Set([...collapsed].filter((id) => !members.has(id)));
  const { visible, hiddenBy } = computeVisibility(view, branches);
  // An open container shows only while some step in it does.
  for (const [id, ids] of members) {
    if (ids.length && !closed.has(id) && !ids.some((m) => visible.has(m))) visible.delete(id);
  }
  return { sheet: view, visible, hiddenBy, closed };
}

/** Is a step on screen with these containers and branches closed? */
export function isShown(sheet: SheetData, collapsed: ReadonlySet<string>, id: string): boolean {
  return readerView(sheet, collapsed).visible.has(id);
}

/** Open whatever hides `target`: its container, then the branches on the way to it. */
export function revealStep(
  sheet: SheetData,
  collapsed: ReadonlySet<string>,
  target: string,
): Set<string> {
  const next = new Set(collapsed);
  const parent = sheet.nodes.find((n) => n.id === target)?.parentId;
  if (parent && next.has(parent)) next.delete(parent);
  const view = readerView(sheet, next);
  if (view.visible.has(target)) return next;
  const branches = new Set(
    [...next].filter((id) => !isContainer(sheet.nodes.find((n) => n.id === id))),
  );
  const opened = reveal(view.sheet, branches, target);
  for (const id of branches) if (!opened.has(id)) next.delete(id);
  return next;
}
