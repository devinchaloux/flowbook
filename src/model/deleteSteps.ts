import type { FlowEdgeData, SheetData } from '../format';
import { isDecision, parentsOf } from './graph';
import { startsOf } from './visibility';

/** What a deletion left behind for someone to decide about. */
export interface Deletion {
  /** Steps that followed a deleted one and now have nothing leading to them. */
  unconnected: string[];
  /** Those steps and everything that only they lead to. */
  branches: string[];
}

/** Every step reachable from `from` along connectors, `from` included, not entering `closed`. */
function reach(edges: FlowEdgeData[], from: Iterable<string>, closed = new Set<string>()) {
  const seen = new Set([...from].filter((id) => !closed.has(id)));
  // A set visits what is added to it while it is being walked.
  for (const id of seen)
    for (const e of edges) if (e.source === id && !closed.has(e.target)) seen.add(e.target);
  return seen;
}

/** `roots` and the steps only they lead to: steps that `others` also reach are left out. */
function branchOf(edges: FlowEdgeData[], roots: string[], others: Iterable<string>) {
  const elsewhere = reach(edges, others, new Set(roots));
  return [...reach(edges, roots)].filter((id) => !elsewhere.has(id));
}

/**
 * Remove nodes (with their connectors) and edges. Nodes inside a removed container are kept.
 *
 * The flow closes over the gap when there is only one way it can: whatever led to the deleted
 * steps now leads to the one step that followed them, and keeps its label ("Yes"). A connector
 * that loops back to an earlier step doesn't count as a way on. When several steps followed,
 * nothing is guessed: they stay, unconnected, and are returned.
 */
export function deleteElements(
  sheet: SheetData,
  nodeIds: Iterable<string>,
  edgeIds: Iterable<string> = [],
): Deletion {
  const gone = new Set(nodeIds);
  const goneEdges = new Set(edgeIds);
  const before = sheet.edges.map((e) => ({ ...e }));
  const starts = startsOf(sheet);
  const decisions = new Set(sheet.nodes.filter(isDecision).map((n) => n.id));
  const place = new Map(sheet.nodes.map((n, i) => [n.id, i]));
  // Steps the flow still gets to without the deleted ones. Those can't be left unconnected.
  const reached = reach(before, starts, gone);
  const loopsBack = (id: string, to: string) => reached.has(id) && reach(before, [id]).has(to);

  sheet.nodes = sheet.nodes.filter((n) => !gone.has(n.id));
  for (const n of sheet.nodes) if (n.parentId && gone.has(n.parentId)) delete n.parentId;

  // Each connector into a deleted step either moves on to what followed, or goes.
  const moved = new Map<string, string>();
  for (const edge of sheet.edges) {
    if (gone.has(edge.source) || !gone.has(edge.target)) continue;
    const gap = edge.target;
    const passed = reach(
      before.filter((e) => gone.has(e.target)),
      [gap],
    );
    const exits = before.filter(
      (e) => passed.has(e.source) && !gone.has(e.target) && e.target !== edge.source,
    );
    const ways = [...new Set(exits.map((e) => e.target))];
    const onward = ways.filter((id) => !loopsBack(id, edge.source));
    const next = onward.length ? onward : ways;
    if (next.length !== 1) continue;
    edge.target = next[0]!;
    moved.set(edge.id, gap);
    // Without a label of its own it takes the way out's, unless that answered a question
    // that is now gone.
    const out = exits.filter((e) => e.target === edge.target);
    if (!edge.label && out.length === 1 && out[0]!.label && !decisions.has(out[0]!.source))
      edge.label = out[0]!.label;
  }

  const kept: FlowEdgeData[] = [];
  for (const edge of sheet.edges) {
    if (gone.has(edge.source) || gone.has(edge.target)) continue;
    if (goneEdges.has(edge.id) && !moved.has(edge.id)) continue;
    const twin = kept.find((e) => e.source === edge.source && e.target === edge.target);
    if (!twin) kept.push(edge);
    else if (!moved.has(edge.id) && !moved.has(twin.id)) kept.push(edge);
    // Two ways that now lead to the same step become one, with both labels ("Yes / No").
    else if (edge.label && twin.label && edge.label !== twin.label)
      twin.label = `${twin.label} / ${edge.label}`.slice(0, 200);
  }
  sheet.edges = kept;

  // Tidy layout keeps file order, so a step that moved up takes the deleted step's place
  // among its siblings, and brings what follows it.
  for (const edge of kept) {
    const gap = moved.get(edge.id);
    if (gap === undefined || reached.has(edge.target)) continue;
    for (const id of branchOf(kept, [edge.target], reached)) place.set(id, place.get(gap)!);
  }
  // Sorting is stable, so each branch keeps its own order.
  if (moved.size)
    sheet.nodes = [...sheet.nodes].sort((a, b) => place.get(a.id)! - place.get(b.id)!);

  const unconnected = before
    .filter((e) => gone.has(e.source) && !gone.has(e.target))
    .map((e) => e.target)
    .filter((id, i, all) => all.indexOf(id) === i)
    .filter((id) => !reached.has(id) && parentsOf(sheet, id).length === 0)
    .filter((id) => !isNewStart(before, gone, id));
  const elsewhere = startsOf(sheet).filter((id) => !unconnected.includes(id));
  return { unconnected, branches: branchOf(kept, unconnected, [...reached, ...elsewhere]) };
}

/** Whether `id` simply starts the flow now: only it followed the steps that used to. */
function isNewStart(before: FlowEdgeData[], gone: Set<string>, id: string): boolean {
  // Walk back through the deleted steps that led here.
  const above = new Set([id]);
  for (const step of above)
    for (const e of before) if (e.target === step && gone.has(e.source)) above.add(e.source);
  above.delete(id);
  return before.every(
    (e) =>
      !(above.has(e.target) && !gone.has(e.source)) &&
      !(above.has(e.source) && !gone.has(e.target) && e.target !== id),
  );
}
