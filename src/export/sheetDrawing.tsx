import type { CSSProperties } from 'react';
import { symbolOf, type FlowNodeData, type SheetData } from '../format';
import { groupBoxes, routeEdges } from '../layout/edgeRoutes';
import { computeLayout } from '../layout/elkLayout';
import { containerRects, isContainer, type Rect } from '../model/containers';
import { DEFAULT_SIZE, type Positions, type Sizes } from '../model/graph';
import type { Side } from '../model/place';
import { stepNumbers } from '../model/stepNumbers';
import { defaultCollapsed, hasChildren, readerView } from '../model/visibility';
import { ContainerView } from '../shared/ContainerView';
import { arrowsOf, dashFor, edgeGeometry, sidePosition, sidesOf } from '../shared/edgeGeometry';
import { Legend } from '../shared/Legend';
import { showsLegend } from '../shared/legendEntries';
import { ShapeView } from '../shared/ShapeView';
import { SYMBOL_OVERHANG } from '../shared/symbolShapes';
import { captureAll, type Captured, type CaptureRequest } from './capture';
import { pathArea, translate, type Drawing, type Item } from './drawing';

/** Which steps an export shows. */
export type ExportState =
  /** Every branch and group open. */
  | { kind: 'open' }
  /** As clients first see it: what the author set to start closed is closed. */
  | { kind: 'clients' }
  /** Exactly these steps and groups closed (the viewer's current view). */
  | { kind: 'collapsed'; collapsed: ReadonlySet<string> };

export interface SheetDrawingOptions {
  state: ExportState;
  /** Font and brand colors for the shapes, as CSS on the element they're rendered in. */
  style: CSSProperties;
  /** Titles of the other sheets, for steps that link to them. */
  sheetTitles: ReadonlyMap<string, string>;
  /** Draw the color key beside the diagram. */
  legend?: boolean;
  /** Space around everything. */
  margin?: number;
}

const EDGE_COLOR = '#7a8599';
const MARGIN = 24;
const LEGEND_GAP = 32;

export function collapsedFor(sheet: SheetData, state: ExportState): ReadonlySet<string> {
  if (state.kind === 'open') return new Set();
  if (state.kind === 'clients') return defaultCollapsed(sheet);
  return state.collapsed;
}

/**
 * A sheet as vector shapes, laid out as readers see it. Tidy sheets are laid out again with
 * the export's own sizes (fonts differ slightly between screen and PDF); Freeform sheets keep
 * the author's positions.
 */
export interface SheetDrawing extends Drawing {
  /** The steps drawn, in reading order: row by row (column by column, for left-to-right). */
  order: string[];
  /** Where each step is drawn. */
  steps: ReadonlyMap<string, Rect>;
  /** Where each step and connector label is drawn, slanted sides included, in the drawing's coordinates. */
  boxes: Rect[];
}

export async function drawSheet(
  sheet: SheetData,
  options: SheetDrawingOptions,
): Promise<SheetDrawing> {
  const collapsed = collapsedFor(sheet, options.state);
  const view = readerView(sheet, collapsed);
  const { closed, hiddenBy } = view;
  const shown = view.sheet.nodes.filter((n) => view.visible.has(n.id));
  const openContainer = (n: FlowNodeData) => isContainer(n) && !closed.has(n.id);
  const edges = view.sheet.edges.filter(
    (e) => view.visible.has(e.source) && view.visible.has(e.target),
  );

  // 1. Steps (and closed groups) at their natural size, plus connector labels.
  const requests: CaptureRequest[] = [];
  const numbers = stepNumbers(sheet);
  for (const node of shown) {
    if (openContainer(node)) continue;
    const count = closed.get(node.id);
    const hidden = collapsed.has(node.id) && hasChildren(view.sheet, node.id);
    const badge = hidden ? hiddenBy.get(node.id) : undefined;
    requests.push({
      key: node.id,
      element:
        count !== undefined ? (
          <ContainerView node={node} direction={sheet.layoutDirection} closed={{ count }} />
        ) : (
          <ShapeView
            node={node}
            number={numbers.get(node.id)}
            linkTitle={node.linkToSheetId ? options.sheetTitles.get(node.linkToSheetId) : undefined}
          >
            {badge ? (
              <span className="export-badge" title="Steps not shown">
                +{badge} more
              </span>
            ) : null}
          </ShapeView>
        ),
    });
  }
  for (const edge of edges) {
    if (!edge.label) continue;
    requests.push({
      key: `label:${edge.id}`,
      element: <div className="edge-label">{edge.label}</div>,
    });
  }
  const legend = options.legend && showsLegend(sheet);
  if (legend) requests.push({ key: 'legend', element: <Legend sheet={sheet} /> });
  const captured = captureAll(requests, options.style);

  const sizes: Sizes = {};
  for (const node of shown) {
    const c = captured.get(node.id);
    if (c) sizes[node.id] = { width: c.width, height: c.height };
  }

  // 2. Where everything goes.
  let positions: Positions;
  if (sheet.layoutMode === 'tidy') {
    const nodes = shown.map((n) => {
      if (!closed.has(n.id)) return n;
      // A closed group is laid out like any other step.
      const { containerStyle: _style, ...rest } = n;
      void _style;
      return { ...rest, type: 'process' as const };
    });
    positions = await computeLayout({ ...view.sheet, nodes, edges }, sizes, null, {
      keep: true,
    });
  } else {
    positions = Object.fromEntries(
      shown.map((n) => [
        n.id,
        { x: n.position.x, y: n.position.y, ...(n.size && !closed.has(n.id) ? n.size : {}) },
      ]),
    );
  }
  const placed = shown.map((n) => {
    const p = positions[n.id];
    if (!p) return n;
    const node = { ...n, position: { x: p.x, y: p.y } };
    if (p.width !== undefined && p.height !== undefined)
      node.size = { width: p.width, height: p.height };
    return node;
  });
  const placedSheet = { ...view.sheet, nodes: placed, edges };
  const groupRects = containerRects(placedSheet, sizes);

  // 3. Open groups, drawn at their final size.
  const groups = placed.filter(openContainer);
  const groupShapes = captureAll(
    groups.flatMap((node) => {
      const rect = groupRects.get(node.id);
      return rect
        ? [
            {
              key: node.id,
              element: <ContainerView node={node} direction={sheet.layoutDirection} />,
              size: { width: rect.width, height: rect.height },
            },
          ]
        : [];
    }),
    options.style,
  );

  // 4. Put it together: groups at the back, then connectors, labels and steps.
  const rects = new Map<string, Rect>();
  for (const node of placed) {
    const group = groupRects.get(node.id);
    if (group && openContainer(node)) rects.set(node.id, group);
    else {
      const size = sizes[node.id] ?? DEFAULT_SIZE;
      rects.set(node.id, { x: node.position.x, y: node.position.y, ...size });
    }
  }

  const items: Item[] = [];
  const bounds = new Bounds();
  const boxes: Rect[] = [];
  const place = (shape: Captured | undefined, x: number, y: number, box = true, past = 0) => {
    if (!shape) return;
    const owner = box ? boxes.length : undefined;
    const moved = translate({ width: 0, height: 0, items: shape.items }, x, y).items;
    const rect = {
      x: x - past,
      y: y - past,
      width: shape.width + 2 * past,
      height: shape.height + 2 * past,
    };
    const belongs = owner === undefined ? { area: rect } : { owner };
    items.push(...moved.map((item) => ({ ...item, ...belongs })));
    bounds.add(rect);
    if (box) boxes.push(rect);
  };

  for (const node of groups) {
    const rect = rects.get(node.id)!;
    place(groupShapes.get(node.id), rect.x, rect.y, false);
  }

  const down = sheet.layoutDirection !== 'right';
  const labels: { shape: Captured | undefined; x: number; y: number }[] = [];
  const steps = new Map([...rects].filter(([id]) => !groups.some((g) => g.id === id)));
  const ways = routeEdges(
    edges,
    steps,
    sheet.layoutDirection,
    groupBoxes(placed, new Map(groups.map((g) => [g.id, rects.get(g.id)!]))),
    sheet.layoutMode === 'freeform',
  );
  for (const edge of edges) {
    const s = rects.get(edge.source);
    const t = rects.get(edge.target);
    if (!s || !t) continue;
    const [from, to] = sidesOf(ways.get(edge.id), down);
    const [source, target] = [sidePoint(s, from), sidePoint(t, to)];
    const ends = {
      sourceX: source.x,
      sourceY: source.y,
      targetX: target.x,
      targetY: target.y,
      sourcePosition: sidePosition[from],
      targetPosition: sidePosition[to],
    };
    const { path, labelX, labelY } = edgeGeometry(ends, edge, ways.get(edge.id));
    const dash = dashFor[edge.style?.line ?? 'solid'];
    const area = pathArea(path);
    items.push({
      area,
      kind: 'path',
      d: path,
      stroke: { color: EDGE_COLOR, width: 1.5, ...(dash ? { dash } : {}) },
    });
    const arrows = arrowsOf(edge);
    if (arrows !== 'none') items.push({ ...arrowhead(ends.targetX, ends.targetY, to), area });
    if (arrows === 'both') items.push({ ...arrowhead(ends.sourceX, ends.sourceY, from), area });
    bounds.add(area);
    if (edge.label) {
      const shape = captured.get(`label:${edge.id}`);
      if (shape) labels.push({ shape, x: labelX - shape.width / 2, y: labelY - shape.height / 2 });
    }
  }
  for (const label of labels) place(label.shape, label.x, label.y);

  for (const node of placed) {
    if (openContainer(node)) continue;
    const rect = rects.get(node.id)!;
    place(captured.get(node.id), rect.x, rect.y, true, symbolOf(node) ? SYMBOL_OVERHANG : 0);
  }

  if (bounds.empty)
    bounds.add({ x: 0, y: 0, width: DEFAULT_SIZE.width, height: DEFAULT_SIZE.height });
  if (legend) {
    const shape = captured.get('legend');
    if (shape) place(shape, bounds.right + LEGEND_GAP, bounds.top);
  }

  const margin = options.margin ?? MARGIN;
  const drawing = translate(
    { width: 0, height: 0, items },
    margin - bounds.left,
    margin - bounds.top,
  );
  const across = (r: Rect) => (down ? r.x : r.y);
  const along = (r: Rect) => (down ? r.y : r.x);
  const order = placed
    .filter((n) => !openContainer(n))
    .map((n) => ({ id: n.id, rect: rects.get(n.id)! }))
    .sort(
      (a, b) =>
        Math.round(along(a.rect) / 24) - Math.round(along(b.rect) / 24) ||
        across(a.rect) - across(b.rect),
    )
    .map((n) => n.id);
  const drawnAt = (b: Rect): Rect => ({
    ...b,
    x: b.x + margin - bounds.left,
    y: b.y + margin - bounds.top,
  });
  return {
    ...drawing,
    order,
    steps: new Map(order.map((id) => [id, drawnAt(rects.get(id)!)])),
    boxes: boxes.map(drawnAt),
    width: Math.ceil(bounds.right - bounds.left + 2 * margin),
    height: Math.ceil(bounds.bottom - bounds.top + 2 * margin),
  };
}

/** The middle of one side of a step, where a connector meets it. */
const sidePoint = (r: Rect, side: Side) => ({
  x: side === 'l' ? r.x : side === 'r' ? r.x + r.width : r.x + r.width / 2,
  y: side === 't' ? r.y : side === 'b' ? r.y + r.height : r.y + r.height / 2,
});

/** The closed arrow at one end of a connector, pointing into the step. */
function arrowhead(x: number, y: number, into: Side): Item {
  const length = into === 't' || into === 'l' ? -7 : 7;
  const half = 4.5;
  const points: [number, number][] =
    into === 't' || into === 'b'
      ? [
          [x, y],
          [x - half, y + length],
          [x + half, y + length],
        ]
      : [
          [x, y],
          [x + length, y - half],
          [x + length, y + half],
        ];
  return { kind: 'polygon', points, fill: EDGE_COLOR };
}

class Bounds {
  left = Infinity;
  top = Infinity;
  right = -Infinity;
  bottom = -Infinity;
  get empty() {
    return this.left === Infinity;
  }
  add(r: Rect) {
    this.left = Math.min(this.left, r.x);
    this.top = Math.min(this.top, r.y);
    this.right = Math.max(this.right, r.x + r.width);
    this.bottom = Math.max(this.bottom, r.y + r.height);
  }
}

/** How large each step will be on screen, for laying out a sheet that isn't open. */
export async function measureSteps(sheet: SheetData): Promise<Sizes> {
  await document.fonts.ready;
  const steps = sheet.nodes.filter((n) => !isContainer(n));
  const captured = captureAll(
    steps.map((node) => ({ key: node.id, element: <ShapeView node={node} /> })),
    {},
  );
  return Object.fromEntries(
    [...captured].map(([id, { width, height }]) => [id, { width, height }] as const),
  );
}
