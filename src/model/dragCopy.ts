import { newId, type SheetData } from '../format';

/** Which step stands in for which, by id. */
export type StandIns = ReadonlyMap<string, string>;

/** A new id for each of these steps, and for the steps inside any group among them. */
export function standInsFor(sheet: SheetData, ids: string[]): StandIns {
  const chosen = new Set(ids);
  return new Map(
    sheet.nodes
      .filter((n) => chosen.has(n.id) || (n.parentId && chosen.has(n.parentId)))
      .map((n) => [n.id, newId()]),
  );
}

/**
 * Leave a stand-in where each dragged step was, with its connectors and its group. The dragged
 * steps come loose: they keep only the connectors, and the group, that are dragged along too.
 */
export function leaveStandIns(sheet: SheetData, standIns: StandIns): SheetData {
  const stand = (id: string) => standIns.get(id) ?? id;
  const kept = sheet.nodes.map((n) => {
    if (!standIns.has(n.id) && !(n.parentId && standIns.has(n.parentId))) return n;
    return { ...n, id: stand(n.id), ...(n.parentId ? { parentId: stand(n.parentId) } : {}) };
  });
  const lifted = sheet.nodes
    .filter((n) => standIns.has(n.id))
    .map((n) => {
      const copy = structuredClone(n);
      if (copy.parentId && !standIns.has(copy.parentId)) delete copy.parentId;
      return copy;
    });
  const edges = sheet.edges.map((e) =>
    standIns.has(e.source) || standIns.has(e.target)
      ? { ...e, source: stand(e.source), target: stand(e.target) }
      : e,
  );
  const along = sheet.edges
    .filter((e) => standIns.has(e.source) && standIns.has(e.target))
    .map((e) => ({ ...structuredClone(e), id: newId() }));
  return { ...sheet, nodes: [...kept, ...lifted], edges: [...edges, ...along] };
}

/** Once dropped, the original gets its own id back, and the copy takes the stand-in's. */
export function swapStandIns(sheet: SheetData, standIns: StandIns): SheetData {
  const other = new Map([...standIns].flatMap(([a, b]) => [[a, b] as const, [b, a] as const]));
  const swap = (id: string) => other.get(id) ?? id;
  return {
    ...sheet,
    nodes: sheet.nodes.map((n) =>
      other.has(n.id) || (n.parentId && other.has(n.parentId))
        ? { ...n, id: swap(n.id), ...(n.parentId ? { parentId: swap(n.parentId) } : {}) }
        : n,
    ),
    edges: sheet.edges.map((e) =>
      other.has(e.source) || other.has(e.target)
        ? { ...e, source: swap(e.source), target: swap(e.target) }
        : e,
    ),
  };
}
