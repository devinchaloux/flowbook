import type { ELK as ElkInstance, ElkExtendedEdge, ElkNode } from 'elkjs/lib/elk.bundled.js';
import type { SheetData } from '../format';
import { sizeOf, type Sizes } from '../model/graph';

/**
 * Automatic "Tidy" layout using ELK's layered algorithm: rows (or columns) of steps with
 * connectors flowing one way, siblings kept in the order they were created.
 */

// ELK is large, so it loads the first time a layout runs rather than with the app.
let elk: Promise<ElkInstance> | null = null;
function getElk(): Promise<ElkInstance> {
  elk ??= import('elkjs/lib/elk.bundled.js').then(({ default: ELK }) => new ELK());
  return elk;
}

export type Positions = Record<string, { x: number; y: number }>;

/** Rough size of a connector label, so ELK leaves room for it. */
function labelSize(text: string) {
  return { width: Math.min(220, text.length * 7 + 16), height: 20 };
}

export async function computeLayout(
  sheet: SheetData,
  sizes: Sizes,
  anchorId?: string | null,
): Promise<Positions> {
  if (sheet.nodes.length === 0) return {};
  const graph: ElkNode = {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': sheet.layoutDirection === 'right' ? 'RIGHT' : 'DOWN',
      'elk.layered.spacing.nodeNodeBetweenLayers': '64',
      'elk.spacing.nodeNode': '40',
      'elk.spacing.edgeLabel': '6',
      'elk.layered.spacing.edgeNodeBetweenLayers': '24',
      'elk.spacing.componentComponent': '80',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.edgeLabels.placement': 'CENTER',
      'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      'elk.layered.crossingMinimization.forceNodeModelOrder': 'true',
    },
    children: sheet.nodes.map((n) => ({ id: n.id, ...sizeOf(sizes, n.id) })),
    edges: sheet.edges.map((e): ElkExtendedEdge => ({
      id: e.id,
      sources: [e.source],
      targets: [e.target],
      labels: e.label ? [{ text: e.label, ...labelSize(e.label) }] : [],
    })),
  };

  const result = await (await getElk()).layout(graph);
  const positions: Positions = {};
  for (const child of result.children ?? []) {
    positions[child.id] = { x: Math.round(child.x ?? 0), y: Math.round(child.y ?? 0) };
  }

  // Keep one node where it was (the one being worked on, or the first), so the
  // diagram grows around it instead of jumping.
  const anchor = sheet.nodes.find((n) => n.id === anchorId) ?? sheet.nodes[0]!;
  const placed = positions[anchor.id];
  if (placed) {
    const dx = anchor.position.x - placed.x;
    const dy = anchor.position.y - placed.y;
    for (const id of Object.keys(positions)) {
      positions[id] = { x: positions[id]!.x + dx, y: positions[id]!.y + dy };
    }
  }
  return positions;
}

/** Apply computed positions; returns true if anything moved by more than a pixel. */
export function applyPositions(sheet: SheetData, positions: Positions): boolean {
  let moved = false;
  for (const node of sheet.nodes) {
    const p = positions[node.id];
    if (!p) continue;
    if (Math.abs(node.position.x - p.x) > 1 || Math.abs(node.position.y - p.y) > 1) {
      node.position.x = p.x;
      node.position.y = p.y;
      moved = true;
    }
  }
  return moved;
}
