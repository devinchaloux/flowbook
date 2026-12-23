import { z } from 'zod';
import {
  FlowEdge,
  FlowNode,
  newId,
  type FlowEdgeData,
  type FlowNodeData,
  type SheetData,
} from '../format';
import { DEFAULT_SIZE, dropMissingSheetLinks, sizeOf, type Sizes } from './graph';

/**
 * Copied nodes travel through the system clipboard as JSON text, so copy and paste works
 * between sheets, tabs and files.
 */
const MARKER = 'flowbook-fragment';

const Fragment = z.object({
  kind: z.literal(MARKER),
  version: z.literal(1),
  nodes: z.array(FlowNode),
  edges: z.array(FlowEdge),
});
export type Fragment = z.infer<typeof Fragment>;

/** The selected nodes plus every connector between two of them. */
export function copyFragment(sheet: SheetData, nodeIds: string[]): Fragment | null {
  const nodes = new Set(nodeIds);
  // A copied container brings its steps.
  for (const n of sheet.nodes) if (n.parentId && nodes.has(n.parentId)) nodes.add(n.id);
  if (nodes.size === 0) return null;
  return {
    kind: MARKER,
    version: 1,
    nodes: structuredClone(sheet.nodes.filter((n) => nodes.has(n.id))),
    edges: structuredClone(sheet.edges.filter((e) => nodes.has(e.source) && nodes.has(e.target))),
  };
}

export function serializeFragment(fragment: Fragment): string {
  return JSON.stringify(fragment);
}

export function parseFragment(text: string): Fragment | null {
  try {
    const result = Fragment.safeParse(JSON.parse(text));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

/** Space between a pasted workflow and what is already on the sheet. */
const PASTE_GAP = 80;

/**
 * How far to shift a paste. One step lands just off the original; several land beside what is
 * on the sheet (below it, on a sheet that flows to the right), so they never cover it.
 */
export function pasteOffset(
  sheet: SheetData,
  fragment: Fragment,
  sizes: Sizes,
): { x: number; y: number } {
  if (fragment.nodes.length < 2) return { x: 40, y: 40 };
  const boxes = (nodes: FlowNodeData[]) =>
    nodes.map((n) => {
      const size = n.size ?? sizes[n.id] ?? sizeOf({}, n.id);
      return {
        left: n.position.x,
        top: n.position.y,
        right: n.position.x + Math.max(size.width, DEFAULT_SIZE.width),
        bottom: n.position.y + size.height,
      };
    });
  const there = boxes(sheet.nodes);
  const copy = boxes(fragment.nodes);
  const covers = copy.some((c) =>
    there.some((t) => c.left < t.right && t.left < c.right && c.top < t.bottom && t.top < c.bottom),
  );
  if (!covers) return { x: 0, y: 0 };
  return sheet.layoutDirection === 'right'
    ? {
        x: 0,
        y:
          Math.max(...there.map((b) => b.bottom)) + PASTE_GAP - Math.min(...copy.map((b) => b.top)),
      }
    : {
        x:
          Math.max(...there.map((b) => b.right)) + PASTE_GAP - Math.min(...copy.map((b) => b.left)),
        y: 0,
      };
}

/**
 * Add a copy of the fragment to the sheet with fresh ids, shifted by `offset`.
 * Returns the ids of the new nodes.
 */
export function pasteFragment(
  sheet: SheetData,
  fragment: Fragment,
  offset: { x: number; y: number },
  validSheetIds: Set<string>,
): string[] {
  const idMap = new Map<string, string>();
  for (const n of fragment.nodes) idMap.set(n.id, newId());

  const nodes: FlowNodeData[] = fragment.nodes.map((n) => {
    const copy: FlowNodeData = {
      ...structuredClone(n),
      id: idMap.get(n.id)!,
      position: { x: n.position.x + offset.x, y: n.position.y + offset.y },
    };
    if (copy.parentId) {
      const parent = idMap.get(copy.parentId);
      if (parent) copy.parentId = parent;
      else delete copy.parentId;
    }
    return copy;
  });
  const edges: FlowEdgeData[] = fragment.edges
    .filter((e) => idMap.has(e.source) && idMap.has(e.target))
    .map((e) => ({
      ...structuredClone(e),
      id: newId(),
      source: idMap.get(e.source)!,
      target: idMap.get(e.target)!,
    }));

  sheet.nodes.push(...nodes);
  sheet.edges.push(...edges);
  dropMissingSheetLinks(sheet, validSheetIds);
  return nodes.map((n) => n.id);
}
