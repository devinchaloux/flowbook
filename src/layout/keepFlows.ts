import type { SheetData } from '../format';
import { isContainer } from '../model/containers';
import { sizeOf, type Positions, type Sizes } from '../model/graph';

/** Room between a flow that had to make way and what it made way for. */
const CLEAR = 24;

/** Which flow each step belongs to: steps joined by connectors, or by sharing a group. */
export function flowsOf(sheet: SheetData): Map<string, string[]> {
  const lead = new Map(sheet.nodes.map((n) => [n.id, n.id]));
  const root = (id: string): string => {
    let at = id;
    while (lead.get(at) !== at) at = lead.get(at)!;
    lead.set(id, at);
    return at;
  };
  const join = (a: string, b: string) => {
    if (lead.has(a) && lead.has(b)) lead.set(root(b), root(a));
  };
  for (const n of sheet.nodes) if (n.parentId) join(n.parentId, n.id);
  for (const e of sheet.edges) join(e.source, e.target);
  const members = new Map<string, string[]>();
  for (const { id } of sheet.nodes) {
    const at = root(id);
    const list = members.get(at);
    if (list) list.push(id);
    else members.set(at, [id]);
  }
  return new Map([...members.values()].flatMap((ids) => ids.map((id) => [id, ids] as const)));
}

/** The step that a flow is arranged around: the anchor, or else its first. */
const heldStep = (
  ids: string[],
  nodes: ReadonlyMap<string, SheetData['nodes'][number]>,
  anchorId?: string | null,
): string =>
  anchorId && ids.includes(anchorId)
    ? anchorId
    : (ids.find((id) => !isContainer(nodes.get(id))) ?? ids[0]!);

/**
 * A layout worked out for `before`, with each flow moved by as much as it has moved since: a step
 * being named stays centered as it changes size.
 */
export function withMovesSince(
  laid: Positions,
  before: SheetData,
  now: SheetData,
  anchorId?: string | null,
): Positions {
  const was = new Map(before.nodes.map((n) => [n.id, n]));
  const is = new Map(now.nodes.map((n) => [n.id, n.position]));
  const flows = flowsOf(before);
  return Object.fromEntries(
    Object.entries(laid).map(([id, p]) => {
      const held = heldStep(flows.get(id) ?? [id], was, anchorId);
      const [from, to] = [was.get(held)?.position, is.get(held)];
      return [id, from && to ? { ...p, x: p.x + to.x - from.x, y: p.y + to.y - from.y } : p];
    }),
  );
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Arrange each flow, but leave it where it is: a note or a separate flow stays where it was put.
 * The flow with the anchor in it comes first, and loose steps last. The others only move aside,
 * across the direction of the flow, when they would cover something.
 */
export function keepFlows(
  sheet: SheetData,
  laid: Positions,
  sizes: Sizes,
  anchorId?: string | null,
): Positions {
  const byId = new Map(sheet.nodes.map((n) => [n.id, n]));
  const flowOf = flowsOf(sheet);
  const anchored = anchorId ? flowOf.get(anchorId) : undefined;
  // Whole flows before loose steps, so a note dropped on a flow is what moves aside.
  const flows = [...new Set([...(anchored ? [anchored] : []), ...flowOf.values()])].sort(
    (p, q) => Number(p.length === 1) - Number(q.length === 1),
  );
  const axis = sheet.layoutDirection === 'right' ? 'y' : 'x';
  // Loose steps from the middle out, so those that make way keep their order.
  const first = flows[0] && byId.get(heldStep(flows[0], byId, anchorId))!.position[axis];
  const away = ([id]: string[]) => Math.abs(byId.get(id!)!.position[axis] - (first ?? 0));
  flows.sort((p, q) => (p.length === 1 && q.length === 1 ? away(p) - away(q) : 0));
  const side = axis === 'x' ? 'width' : 'height';
  const other = axis === 'x' ? 'y' : 'x';
  const otherSide = axis === 'x' ? 'height' : 'width';

  const result: Positions = {};
  const placed: Box[] = [];
  let middle: number | null = null;
  for (const ids of flows) {
    const still = heldStep(ids, byId, anchorId);
    const at = laid[still];
    if (!at) continue;
    const from = byId.get(still)!.position;
    const move = { x: from.x - at.x, y: from.y - at.y };
    // A group stands for the steps in it.
    const boxes = ids
      .filter((id) => laid[id] && !byId.get(id)!.parentId)
      .map((id): Box => {
        const p = laid[id]!;
        const { width, height } = sizeOf(sizes, id);
        return {
          x: p.x + move.x,
          y: p.y + move.y,
          width: p.width ?? width,
          height: p.height ?? height,
        };
      });
    const low = Math.min(...boxes.map((b) => b[axis]));
    const high = Math.max(...boxes.map((b) => b[axis] + b[side]));
    const back = middle !== null && (low + high) / 2 < middle;
    middle ??= (low + high) / 2;
    let by = 0;
    // Each pass clears what is in the way so far; moving on can meet the next thing.
    for (let pass = 0; pass <= placed.length; pass++) {
      let more = 0;
      for (const b of boxes) {
        for (const p of placed) {
          if (b[other] >= p[other] + p[otherSide] || p[other] >= b[other] + b[otherSide]) continue;
          const start = b[axis] + by;
          if (start >= p[axis] + p[side] || p[axis] >= start + b[side]) continue;
          more = back
            ? Math.min(more, p[axis] - CLEAR - (start + b[side]))
            : Math.max(more, p[axis] + p[side] + CLEAR - start);
        }
      }
      if (!more) break;
      by += more;
    }
    for (const b of boxes) placed.push({ ...b, [axis]: b[axis] + by });
    move[axis] += by;
    for (const id of ids) {
      const p = laid[id];
      if (p) result[id] = { ...p, x: p.x + move.x, y: p.y + move.y };
    }
  }
  return result;
}
