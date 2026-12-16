import type { ELK as ElkInstance, ElkExtendedEdge, ElkNode } from 'elkjs/lib/elk.bundled.js';
import type { SheetData } from '../format';
import {
  DEFAULT_CONTAINER_SIZE,
  isContainer,
  lanesOf,
  membersByContainer,
  paddingOf,
} from '../model/containers';
import { sizeOf, type Sizes } from '../model/graph';

/**
 * Automatic "Tidy" layout using ELK's layered algorithm: rows (or columns) of steps with
 * connectors flowing one way, siblings kept in the order they were created.
 *
 * Groups are laid out with their steps inside them. On a sheet with swimlanes, steps are laid
 * out as one flow and then each lane's steps are gathered into a band of its own.
 */

// ELK is large, so it loads the first time a layout runs rather than with the app. It runs in
// a background worker, so laying out a big sheet never freezes the page. Where a worker can't
// start (the offline HTML export allows no extra files), it runs on the page instead.
let elk: Promise<ElkInstance> | null = null;
function getElk(): Promise<ElkInstance> {
  elk ??= inWorker().catch(() =>
    import('elkjs/lib/elk.bundled.js').then(({ default: ELK }) => new ELK()),
  );
  return elk;
}

/** Start the layout engine early (when a workbook opens), so the first layout is quick. */
export function preloadLayout(): void {
  void getElk().catch(() => undefined);
}

const WORKER_START_TIMEOUT = 5000;

async function inWorker(): Promise<ElkInstance> {
  if (typeof Worker === 'undefined') throw new Error('No workers here');
  const [{ default: ELK }, { default: workerUrl }] = await Promise.all([
    import('elkjs/lib/elk-api.js'),
    import('elkjs/lib/elk-worker.min.js?url'),
  ]);
  let worker: Worker | undefined;
  const instance = new ELK({
    workerFactory: (url) => (worker = new Worker(url!)),
    workerUrl,
  });
  // A worker that can't load never answers: check it does before relying on it.
  const failed = new Promise<never>((_, reject) => {
    worker?.addEventListener('error', () => reject(new Error('Layout worker failed')));
    setTimeout(() => reject(new Error('Layout worker timed out')), WORKER_START_TIMEOUT);
  });
  await Promise.race([instance.layout({ id: 'check', children: [] }), failed]);
  return instance;
}

/** Where a step goes; containers also get a size. */
export interface Placement {
  x: number;
  y: number;
  width?: number;
  height?: number;
}
export type Positions = Record<string, Placement>;

/** Rough size of a connector label, so ELK leaves room for it. */
function labelSize(text: string) {
  return { width: Math.min(220, text.length * 7 + 16), height: 20 };
}

function layeredOptions(sheet: SheetData): Record<string, string> {
  return {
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
  };
}

function elkEdge(e: SheetData['edges'][number]): ElkExtendedEdge {
  return {
    id: e.id,
    sources: [e.source],
    targets: [e.target],
    labels: e.label ? [{ text: e.label, ...labelSize(e.label) }] : [],
  };
}

const round = (n: number | undefined) => Math.round(n ?? 0);

export async function computeLayout(
  sheet: SheetData,
  sizes: Sizes,
  anchorId?: string | null,
): Promise<Positions> {
  if (sheet.nodes.length === 0) return {};
  const positions = lanesOf(sheet).length
    ? await laneLayout(sheet, sizes)
    : await groupLayout(sheet, sizes);

  // Keep one step where it was (the one being worked on, or the first), so the diagram grows
  // around it instead of jumping.
  const anchor =
    sheet.nodes.find((n) => n.id === anchorId && positions[n.id]) ??
    sheet.nodes.find((n) => !isContainer(n) && positions[n.id]) ??
    sheet.nodes[0]!;
  const placed = positions[anchor.id];
  if (placed) {
    const dx = anchor.position.x - placed.x;
    const dy = anchor.position.y - placed.y;
    for (const p of Object.values(positions)) {
      p.x += dx;
      p.y += dy;
    }
  }
  return positions;
}

/** Steps, with each group's steps laid out inside it. */
async function groupLayout(sheet: SheetData, sizes: Sizes): Promise<Positions> {
  const members = membersByContainer(sheet);
  const inGroup = new Set([...members.values()].flat());
  const filled = new Set([...members].filter(([, ids]) => ids.length).map(([id]) => id));
  const byId = new Map(sheet.nodes.map((n) => [n.id, n]));
  const leaf = (id: string): ElkNode => ({ id, ...sizeOf(sizes, id) });

  const children: ElkNode[] = [];
  for (const node of sheet.nodes) {
    if (inGroup.has(node.id)) continue;
    if (filled.has(node.id)) {
      const pad = paddingOf(node.containerStyle, sheet.layoutDirection);
      children.push({
        id: node.id,
        // Nested graphs take their settings from the root; ELK refuses ordering options here.
        layoutOptions: {
          'elk.padding': `[top=${pad.top},left=${pad.left},bottom=${pad.bottom},right=${pad.right}]`,
        },
        children: members.get(node.id)!.map(leaf),
      });
    } else if (isContainer(node)) {
      children.push({ id: node.id, ...(node.size ?? DEFAULT_CONTAINER_SIZE) });
    } else children.push(leaf(node.id));
  }

  const graph: ElkNode = {
    id: 'root',
    layoutOptions: {
      ...layeredOptions(sheet),
      ...(filled.size ? { 'elk.hierarchyHandling': 'INCLUDE_CHILDREN' } : {}),
    },
    children,
    // Connectors to a container itself don't take part in the layout.
    edges: sheet.edges
      .filter((e) => !isContainer(byId.get(e.source)) && !isContainer(byId.get(e.target)))
      .map(elkEdge),
  };

  const result = await (await getElk()).layout(graph);
  const positions: Positions = {};
  for (const child of result.children ?? []) {
    const x = round(child.x);
    const y = round(child.y);
    positions[child.id] = filled.has(child.id)
      ? { x, y, width: round(child.width), height: round(child.height) }
      : { x, y };
    for (const inner of child.children ?? []) {
      positions[inner.id] = { x: x + round(inner.x), y: y + round(inner.y) };
    }
  }
  return positions;
}

/**
 * Swimlanes: lay the steps out as one flow, then gather each lane's steps into a band. Bands
 * sit side by side across the flow and all run its full length.
 */
async function laneLayout(sheet: SheetData, sizes: Sizes): Promise<Positions> {
  const lanes = lanesOf(sheet);
  const laneIndex = new Map(lanes.map((l, i) => [l.id, i]));
  const bandOf = (n: SheetData['nodes'][number]) =>
    n.parentId !== undefined && laneIndex.has(n.parentId) ? laneIndex.get(n.parentId)! : -1;
  // Steps listed lane by lane, so ELK tends to keep each lane's steps together.
  const steps = sheet.nodes
    .filter((n) => !isContainer(n))
    .map((n, i) => ({ n, i }))
    .sort((a, b) => bandOf(a.n) - bandOf(b.n) || a.i - b.i)
    .map(({ n }) => n);
  const stepIds = new Set(steps.map((n) => n.id));

  const result = await (
    await getElk()
  ).layout({
    id: 'root',
    layoutOptions: layeredOptions(sheet),
    children: steps.map((n) => ({ id: n.id, ...sizeOf(sizes, n.id) })),
    edges: sheet.edges.filter((e) => stepIds.has(e.source) && stepIds.has(e.target)).map(elkEdge),
  });

  const flat = new Map(
    (result.children ?? []).map((c) => [c.id, { x: round(c.x), y: round(c.y) }]),
  );
  const right = sheet.layoutDirection === 'right';
  // "along" is the direction of flow; lanes stack "across" it.
  const along = right ? 'x' : 'y';
  const across = right ? 'y' : 'x';
  const alongSize = right ? 'width' : 'height';
  const acrossSize = right ? 'height' : 'width';
  const pad = paddingOf('lane', sheet.layoutDirection);
  const padBefore = right ? pad.top : pad.left;
  const padAfter = right ? pad.bottom : pad.right;
  const padStart = right ? pad.left : pad.top;
  const padEnd = right ? pad.right : pad.bottom;

  let alongMin = Infinity;
  let alongMax = -Infinity;
  for (const n of steps) {
    const p = flat.get(n.id)!;
    alongMin = Math.min(alongMin, p[along]);
    alongMax = Math.max(alongMax, p[along] + sizeOf(sizes, n.id)[alongSize]);
  }
  if (!Number.isFinite(alongMin)) {
    alongMin = 0;
    alongMax = DEFAULT_CONTAINER_SIZE[alongSize];
  }

  const positions: Positions = {};
  let offset = 0;
  for (let band = -1; band < lanes.length; band++) {
    const inBand = steps.filter((n) => bandOf(n) === band);
    if (band === -1 && inBand.length === 0) continue;
    let min = Infinity;
    let max = -Infinity;
    for (const n of inBand) {
      const p = flat.get(n.id)!;
      min = Math.min(min, p[across]);
      max = Math.max(max, p[across] + sizeOf(sizes, n.id)[acrossSize]);
    }
    const content = inBand.length ? max - min : 60;
    const start = band === -1 ? offset : offset + padBefore;
    for (const n of inBand) {
      const p = flat.get(n.id)!;
      positions[n.id] = {
        [along]: p[along],
        [across]: start + (p[across] - min),
      } as unknown as Placement;
    }
    if (band === -1) {
      offset += content + 48; // steps outside any lane sit before the lanes
      continue;
    }
    const lane = lanes[band]!;
    const breadth = content + padBefore + padAfter;
    positions[lane.id] = {
      [along]: alongMin - padStart,
      [across]: offset,
      [alongSize]: alongMax - alongMin + padStart + padEnd,
      [acrossSize]: breadth,
    } as unknown as Placement;
    offset += breadth;
  }
  return positions;
}

/** Apply computed positions (and container sizes); returns true if anything moved. */
export function applyPositions(sheet: SheetData, positions: Positions): boolean {
  let moved = false;
  for (const node of sheet.nodes) {
    const p = positions[node.id];
    if (!p) continue;
    if (Math.abs(node.position.x - p.x) > 1 || Math.abs(node.position.y - p.y) > 1) {
      node.position = { x: p.x, y: p.y };
      moved = true;
    }
    if (p.width !== undefined && p.height !== undefined) {
      const size = node.size;
      if (!size || size.width !== p.width || size.height !== p.height) {
        node.size = { width: p.width, height: p.height };
        moved = true;
      }
    }
  }
  return moved;
}
