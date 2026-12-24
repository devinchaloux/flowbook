import type {
  ELK as ElkInstance,
  ElkExtendedEdge,
  ElkPort,
  ElkNode,
} from 'elkjs/lib/elk.bundled.js';
import type { SheetData } from '../format';
import {
  DEFAULT_CONTAINER_SIZE,
  isContainer,
  lanesOf,
  membersByContainer,
  paddingOf,
} from '../model/containers';
import { keepFlows } from './keepFlows';
import { sizeOf, type Placement, type Positions, type Sizes } from '../model/graph';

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

/** Rough size of a connector label, so ELK leaves room for it. */
function labelSize(text: string) {
  return { width: Math.min(220, text.length * 7 + 16), height: 20 };
}

/** Space between steps side by side. */
const NODE_GAP = 40;
/** Closer to the middle than this, in pixels, looks like a mistake rather than a choice. */
const NEARLY = 12;

function layeredOptions(sheet: SheetData): Record<string, string> {
  return {
    'elk.algorithm': 'layered',
    'elk.direction': sheet.layoutDirection === 'right' ? 'RIGHT' : 'DOWN',
    'elk.layered.spacing.nodeNodeBetweenLayers': '64',
    'elk.spacing.nodeNode': String(NODE_GAP),
    'elk.spacing.edgeLabel': '6',
    'elk.layered.spacing.edgeNodeBetweenLayers': '24',
    'elk.spacing.componentComponent': '80',
    'elk.edgeRouting': 'ORTHOGONAL',
    // In a loop, follow the flow from where it starts, so it's the way back that points back.
    'elk.layered.cycleBreaking.strategy': 'DEPTH_FIRST',
    // Branches start level, however long each is, rather than ending level where they meet.
    'elk.layered.layering.strategy': 'LONGEST_PATH_SOURCE',
    'elk.edgeLabels.placement': 'CENTER',
    'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
    // Without this, steps line up with one side of their branches instead of the middle.
    'elk.layered.nodePlacement.bk.fixedAlignment': 'BALANCED',
    'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
    'elk.layered.crossingMinimization.forceNodeModelOrder': 'true',
  };
}

/** Steps of different heights in a row start level, and so do the labels above them. */
const inRow = (sheet: SheetData) => ({
  'elk.alignment': sheet.layoutDirection === 'right' ? 'LEFT' : 'TOP',
});

/**
 * Connectors for ELK. It gives labels a row of their own, so a branch without one gets a blank
 * of the same height when another from its step has one: without it, that branch would sit
 * higher than the rest.
 */
function elkEdges(edges: SheetData['edges']): ElkExtendedEdge[] {
  const labeled = new Set(edges.filter((e) => e.label).map((e) => e.source));
  return edges.map((e) => ({
    id: e.id,
    sources: [e.source],
    targets: [e.target],
    labels: e.label
      ? [{ text: e.label, ...labelSize(e.label) }]
      : labeled.has(e.source)
        ? [{ text: ' ', width: 1, height: labelSize('').height }]
        : [],
  }));
}

/**
 * The connectors with each way back ("send it back for changes") turned round, following the
 * flow in the order of the sheet: whatever order ELK gets the steps in, the first stays first.
 */
function forward(sheet: SheetData): SheetData['edges'] {
  const out = new Map<string, SheetData['edges']>();
  for (const e of sheet.edges) out.set(e.source, [...(out.get(e.source) ?? []), e]);
  const entered = new Set(sheet.edges.map((e) => e.target));
  const starts = [...sheet.nodes].sort(
    (a, b) => Number(entered.has(a.id)) - Number(entered.has(b.id)),
  );
  const back = new Set<string>();
  const open = new Set<string>();
  const done = new Set<string>();
  for (const { id: start } of starts) {
    if (done.has(start)) continue;
    const path = [{ id: start, next: 0 }];
    open.add(start);
    for (let at = path.at(-1); at; at = path.at(-1)) {
      const edge = out.get(at.id)?.[at.next++];
      if (!edge) {
        open.delete(at.id);
        done.add(at.id);
        path.pop();
      } else if (open.has(edge.target)) back.add(edge.id);
      else if (!done.has(edge.target)) {
        open.add(edge.target);
        path.push({ id: edge.target, next: 0 });
      }
    }
  }
  return sheet.edges.map((e) =>
    back.has(e.id) && e.source !== e.target ? { ...e, source: e.target, target: e.source } : e,
  );
}

const round = (n: number | undefined) => Math.round(n ?? 0);

export async function computeLayout(
  sheet: SheetData,
  sizes: Sizes,
  anchorId?: string | null,
  /** Leave separate flows and loose steps where they are, instead of putting them in a row. */
  { keep = false }: { keep?: boolean } = {},
): Promise<Positions> {
  if (sheet.nodes.length === 0) return {};
  const lanes = lanesOf(sheet).length > 0;
  const positions = lanes ? await laneLayout(sheet, sizes) : await groupLayout(sheet, sizes);
  if (keep && !lanes) return keepFlows(sheet, positions, sizes, anchorId);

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

/**
 * ELK centers most steps over their branches, but not where one branch is much wider than
 * another. Finish the job from the last row up, so a chain above a branching step moves with
 * it. A step never gets closer to its neighbors than the usual gap, and steps in groups stay
 * where ELK put them. Changes `result` in place.
 */
function centerOverBranches(result: ElkNode, sheet: SheetData) {
  const right = sheet.layoutDirection === 'right';
  const box = (n: ElkNode, offset = 0) => {
    const [x, y, w, h] = [n.x ?? 0, n.y ?? 0, n.width ?? 0, n.height ?? 0];
    return right
      ? { start: y + offset, size: h, from: x, to: x + w }
      : { start: x + offset, size: w, from: y, to: y + h };
  };
  const placed = result.children ?? [];
  const centers = new Map<string, number>();
  for (const n of placed) {
    const { start, size } = box(n);
    centers.set(n.id, start + size / 2);
    for (const inner of n.children ?? []) {
      const b = box(inner, start);
      centers.set(inner.id, b.start + b.size / 2);
    }
  }

  const parents = new Map<string, Set<string>>();
  const children = new Map<string, Set<string>>();
  const add = (map: Map<string, Set<string>>, key: string, value: string) =>
    map.set(key, (map.get(key) ?? new Set()).add(value));
  for (const e of sheet.edges) {
    add(parents, e.target, e.source);
    add(children, e.source, e.target);
  }

  const steps = placed.filter((n) => !n.children?.length);
  for (const node of steps.sort((a, b) => box(b).from - box(a).from)) {
    const me = box(node);
    const next = [...(children.get(node.id) ?? [])];
    // Where branches merge, or lead back up, no single step has the say.
    if (!next.length || next.some((id) => parents.get(id)!.size > 1 || !centers.has(id))) continue;
    const at = next.map((id) => centers.get(id)!);
    const middle = (Math.min(...at) + Math.max(...at)) / 2;
    // Straight above a branch that is all but in the middle, so its connector has no kink.
    const straight = at.find((c) => Math.abs(c - middle) < NEARLY);
    let start = (straight ?? middle) - me.size / 2;
    let min = -Infinity;
    let max = Infinity;
    for (const other of placed) {
      const b = box(other);
      if (other === node || b.to <= me.from || b.from >= me.to) continue;
      if (b.start < me.start) min = Math.max(min, b.start + b.size + NODE_GAP);
      else max = Math.min(max, b.start - NODE_GAP - me.size);
    }
    if (min > max) continue;
    start = Math.min(max, Math.max(min, start));
    if (right) node.y = start;
    else node.x = start;
    centers.set(node.id, start + me.size / 2);
  }
}

/** Space between separate flows on one sheet. */
const FLOW_GAP = 100;

/**
 * Put separate flows side by side, in the order of the file, each starting level with the
 * others: ELK packs them to fill a page, so adding a step could move one under another. Steps
 * on their own go in short rows, and a goal goes ahead of the flow it was added to. Changes
 * `result` in place.
 */
function placeFlows(result: ElkNode, sheet: SheetData, groupOf: Map<string, string>) {
  const boxes = result.children ?? [];
  const flow = new Map(boxes.map((b) => [b.id, b.id]));
  const flowOf = (id: string): string => (flow.get(id) === id ? id : flowOf(flow.get(id)!));
  for (const e of sheet.edges) {
    const [a, b] = [groupOf.get(e.source) ?? e.source, groupOf.get(e.target) ?? e.target];
    if (flow.has(a) && flow.has(b)) flow.set(flowOf(b), flowOf(a));
  }
  const flows = new Map<string, ElkNode[]>();
  for (const box of boxes) flows.set(flowOf(box.id), [...(flows.get(flowOf(box.id)) ?? []), box]);
  if (flows.size < 2) return;

  const types = new Map(sheet.nodes.map((n) => [n.id, n.type]));
  const isGoal = (f: ElkNode[]) => f.length === 1 && types.get(f[0]!.id) === 'hubspot.goal';
  // A sheet that opens with a goal lists each one before its flow already.
  const goalsFirst = isGoal([...flows.values()][0]!);
  const ordered: ElkNode[][] = [];
  for (const f of flows.values()) {
    if (isGoal(f) && ordered.length && !goalsFirst) ordered.splice(-1, 0, f);
    else ordered.push(f);
  }

  const right = sheet.layoutDirection === 'right';
  const [across, along] = right ? (['y', 'x'] as const) : (['x', 'y'] as const);
  const [breadth, length] = right ? (['height', 'width'] as const) : (['width', 'height'] as const);
  /** Move a flow so it starts at a place, and say how much room it takes. */
  const put = (f: ElkNode[], atAcross: number, atAlong: number) => {
    const min = (axis: 'x' | 'y') => Math.min(...f.map((n) => n[axis] ?? 0));
    const [fromAcross, fromAlong] = [min(across), min(along)];
    const size = {
      across: Math.max(...f.map((n) => (n[across] ?? 0) + (n[breadth] ?? 0))) - fromAcross,
      along: Math.max(...f.map((n) => (n[along] ?? 0) + (n[length] ?? 0))) - fromAlong,
    };
    for (const n of f) {
      n[across] = (n[across] ?? 0) - fromAcross + atAcross;
      n[along] = (n[along] ?? 0) - fromAlong + atAlong;
    }
    return size;
  };

  const groups = new Set(groupOf.values());
  const alone = (f: ElkNode[] | undefined) => f?.length === 1 && !groups.has(f[0]!.id);
  let start = 0;
  for (let i = 0; i < ordered.length;) {
    // Steps on their own, one after another: many of them fold into rows.
    let end = i;
    while (alone(ordered[end])) end++;
    const loose = ordered.slice(i, Math.max(end, i + 1));
    const perRow = loose.length > 4 ? Math.ceil(Math.sqrt(loose.length)) : loose.length;
    let level = 0;
    let widest = 0;
    for (let at = 0; at < loose.length; at += perRow) {
      let next = start;
      let tallest = 0;
      for (const f of loose.slice(at, at + perRow)) {
        const size = put(f, next, level);
        next += size.across + FLOW_GAP;
        tallest = Math.max(tallest, size.along);
      }
      widest = Math.max(widest, next - start);
      level += tallest + NODE_GAP;
    }
    start += widest;
    i += loose.length;
  }
}

/** Put what isn't connected inside a group side by side too, and fit the group around it. */
function sideBySide(inner: ElkNode, sheet: SheetData, pad: ReturnType<typeof paddingOf>) {
  placeFlows(inner, sheet, new Map());
  const steps = inner.children ?? [];
  const left = Math.min(...steps.map((n) => n.x ?? 0));
  const top = Math.min(...steps.map((n) => n.y ?? 0));
  for (const n of steps) {
    n.x = (n.x ?? 0) - left + pad.left;
    n.y = (n.y ?? 0) - top + pad.top;
  }
  inner.width = Math.max(...steps.map((n) => n.x! + (n.width ?? 0))) + pad.right;
  inner.height = Math.max(...steps.map((n) => n.y! + (n.height ?? 0))) + pad.bottom;
}

/**
 * Steps, with each group's steps laid out inside it. Each group is laid out on its own first,
 * then takes part in the sheet as one box: ELK only keeps branches in order in a graph of its
 * own, not in one nested in another.
 */
async function groupLayout(sheet: SheetData, sizes: Sizes): Promise<Positions> {
  const elk = await getElk();
  const right = sheet.layoutDirection === 'right';
  const byId = new Map(sheet.nodes.map((n) => [n.id, n]));
  const filled = new Map([...membersByContainer(sheet)].filter(([, ids]) => ids.length));
  const groupOf = new Map([...filled].flatMap(([id, ids]) => ids.map((m) => [m, id] as const)));
  const leaf = (id: string): ElkNode => ({
    id,
    ...sizeOf(sizes, id),
    layoutOptions: inRow(sheet),
  });
  // Connectors to a container itself don't take part in the layout.
  const edges = sheet.edges.filter(
    (e) => !isContainer(byId.get(e.source)) && !isContainer(byId.get(e.target)),
  );
  const between = edges.filter(
    (e) => !groupOf.has(e.source) || groupOf.get(e.source) !== groupOf.get(e.target),
  );
  const layoutOf = async (children: ElkNode[], within: ElkExtendedEdge[], padding = {}) => {
    const layoutOptions = { ...layeredOptions(sheet), ...padding };
    const graph: ElkNode = { id: 'root', layoutOptions, children, edges: within };
    return elk.layout(graph);
  };

  const boxes = new Map<string, ElkNode>();
  for (const [id, ids] of filled) {
    const pad = paddingOf(byId.get(id)!.containerStyle, sheet.layoutDirection);
    const inner = await layoutOf(
      ids.map(leaf),
      elkEdges(edges.filter((e) => groupOf.get(e.source) === id && groupOf.get(e.target) === id)),
      {
        'elk.padding': `[top=${pad.top},left=${pad.left},bottom=${pad.bottom},right=${pad.right}]`,
      },
    );
    centerOverBranches(inner, sheet);
    sideBySide(inner, sheet, pad);
    boxes.set(id, { id, width: inner.width, height: inner.height, children: inner.children });
  }

  /** Where a connector meets a group: level with the step inside, so it runs straight to it. */
  const ports = new Map<string, ElkPort[]>();
  const portFor = (edge: string, step: string, end: 'in' | 'out') => {
    const group = groupOf.get(step);
    if (!group) return step;
    const box = boxes.get(group)!;
    const at = box.children!.find((c) => c.id === step)!;
    const id = `${edge}:${end}`;
    const port = right
      ? { x: end === 'in' ? 0 : box.width, y: at.y! + at.height! / 2 }
      : { x: at.x! + at.width! / 2, y: end === 'in' ? 0 : box.height };
    const side = right ? (end === 'in' ? 'WEST' : 'EAST') : end === 'in' ? 'NORTH' : 'SOUTH';
    ports.set(group, [
      ...(ports.get(group) ?? []),
      { id, width: 0, height: 0, ...port, layoutOptions: { 'elk.port.side': side } },
    ]);
    return id;
  };
  const outer = elkEdges(between).map((edge, i) => ({
    ...edge,
    sources: [portFor(edge.id, between[i]!.source, 'out')],
    targets: [portFor(edge.id, between[i]!.target, 'in')],
  }));

  // ELK keeps what is side by side in the order given here. Groups come first in the sheet, to
  // be drawn behind steps, so each takes the place of its first step instead.
  const placed = new Set<string>();
  const children: ElkNode[] = [];
  for (const node of sheet.nodes) {
    if (filled.has(node.id)) continue;
    const group = groupOf.get(node.id);
    if (group && !placed.has(group)) {
      placed.add(group);
      const { width, height } = boxes.get(group)!;
      children.push({
        id: group,
        width,
        height,
        ports: ports.get(group) ?? [],
        layoutOptions: { 'elk.portConstraints': 'FIXED_POS', ...inRow(sheet) },
      });
    } else if (!group)
      children.push(
        isContainer(node)
          ? { id: node.id, ...(node.size ?? DEFAULT_CONTAINER_SIZE) }
          : leaf(node.id),
      );
  }

  const result = await layoutOf(children, outer);
  for (const child of result.children ?? []) child.children = boxes.get(child.id)?.children;
  centerOverBranches(result, sheet);
  placeFlows(result, sheet, groupOf);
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
    children: steps.map((n) => ({
      id: n.id,
      ...sizeOf(sizes, n.id),
      layoutOptions: inRow(sheet),
    })),
    edges: elkEdges(forward(sheet).filter((e) => stepIds.has(e.source) && stepIds.has(e.target))),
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
