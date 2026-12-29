import {
  BaseEdge,
  EdgeLabelRenderer,
  Handle,
  MiniMap,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type InternalNode,
  type Node,
  type NodeChangeset,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { FlowEdgeData, FlowNodeData, LayoutDirection, SheetData } from '../format';
import { groupBoxes, routeEdges, type EdgeRoute } from '../layout/edgeRoutes';
import { computeLayout } from '../layout/elkLayout';
import {
  childrenOf,
  DEFAULT_SIZE,
  stepsOverlap,
  type Placement,
  type Positions,
  type Sizes,
} from '../model/graph';
import { containerRects, isContainer } from '../model/containers';
import {
  hasChildren,
  readerView,
  routeTo,
  searchSheet,
  type ReaderView,
} from '../model/visibility';
import { BranchToggle } from '../shared/BranchToggle';
import { ContainerView } from '../shared/ContainerView';
import { dashFor, edgeGeometry, sidesOf, markersOf } from '../shared/edgeGeometry';
import { Legend } from '../shared/Legend';
import { ShapeView } from '../shared/ShapeView';
import { stepAriaLabel } from '../shared/stepLabel';
import { ZoomControl } from '../shared/ZoomControl';
import { runZoomKey, useCanvasZoom, zoomKeyOf, type CanvasZoom } from '../shared/useCanvasZoom';
import { boundsOf, panInto, type Insets, type Rect } from '../shared/viewport';
import { stepNumbers } from '../model/stepNumbers';
import { nearestInDirection, type Direction } from './keyboardNav';
import { useCollapsed, useLegendOpen, useViewer } from './viewerStore';

type ViewNodeData = {
  node: FlowNodeData;
  linkTitle?: string;
  number?: number;
  /** Steps hidden under this one, or null if it has nothing under it. */
  hidden: number | null;
  collapsed: boolean;
  dim: boolean;
  match: boolean;
};
type ViewFlowNode = Node<ViewNodeData, 'view'>;
type ViewEdgeData = {
  edge: FlowEdgeData;
  dim: boolean;
  route: boolean;
  /** Its way round other steps, if it needs one. */
  way?: EdgeRoute;
};
type ViewFlowEdge = Edge<ViewEdgeData, 'view'>;

const sideHandles = [
  ['t', Position.Top],
  ['l', Position.Left],
  ['b', Position.Bottom],
  ['r', Position.Right],
] as const;

/** Where connectors meet a step: any side can be either end. */
const SideHandles = () =>
  sideHandles.flatMap(([id, at]) =>
    (['target', 'source'] as const).map((type) => (
      <Handle key={`${type}-${id}`} type={type} position={at} id={id} isConnectable={false} />
    )),
  );

const ViewNode = memo(function ViewNode({ data, selected }: NodeProps<ViewFlowNode>) {
  const { node, collapsed, hidden } = data;
  const toggle = useViewer((s) => s.toggle);
  const classes = [
    selected && 'selected',
    data.dim && 'dim',
    data.match && 'match',
    collapsed && 'collapsed',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <ShapeView
      node={node}
      number={data.number}
      linkTitle={data.linkTitle}
      onOpenLink={() => useViewer.getState().followLink(node.id)}
      className={classes}
    >
      <SideHandles />
      {hidden !== null && (
        <BranchToggle
          label={node.label}
          hidden={hidden}
          collapsed={collapsed}
          onToggle={() => toggle(node.id)}
        />
      )}
    </ShapeView>
  );
});

const ViewEdge = memo(function ViewEdge(props: EdgeProps<ViewFlowEdge>) {
  const { id, data, markerStart, markerEnd } = props;
  const edge = data?.edge;
  const { path, labelX, labelY } = edgeGeometry(props, edge, data?.way);
  const state = data?.route ? ' route' : data?.dim ? ' dim' : '';
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerStart={markerStart}
        markerEnd={markerEnd}
        className={`edge-path${state}`}
        style={{ strokeDasharray: dashFor[edge?.style?.line ?? 'solid'] }}
      />
      {edge?.label && (
        <EdgeLabelRenderer>
          <div
            className={`edge-label${state}`}
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            data-testid="edge-label"
          >
            {edge.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});

type ViewContainerData = {
  node: FlowNodeData;
  direction: LayoutDirection;
  /** Steps inside, when closed; null when open. */
  closed: number | null;
  dim: boolean;
};
type ViewContainerNode = Node<ViewContainerData, 'container'>;

const ViewContainer = memo(function ViewContainer({
  data,
  selected,
}: NodeProps<ViewContainerNode>) {
  const { node, direction, closed } = data;
  const toggle = useViewer((s) => s.toggle);
  const name = node.label || (node.containerStyle === 'lane' ? 'this lane' : 'this group');
  const button = (
    <button
      className={`nodrag ${closed !== null ? 'branch-toggle closed' : 'group-toggle'}`}
      aria-expanded={closed === null}
      aria-label={
        closed !== null
          ? `Open ${name} (${closed} step${closed === 1 ? '' : 's'})`
          : `Close ${name} into one step`
      }
      title={closed !== null ? 'Show the steps inside' : 'Close into one step'}
      onClick={(e) => {
        e.stopPropagation();
        toggle(node.id);
      }}
    >
      {closed !== null ? (
        <>
          Open
          <ChevronDown size={13} strokeWidth={2.5} aria-hidden />
        </>
      ) : (
        <ChevronUp size={14} strokeWidth={2.5} aria-hidden />
      )}
    </button>
  );
  return (
    <ContainerView
      node={node}
      direction={direction}
      closed={closed !== null ? { count: closed } : undefined}
      toggle={button}
      className={[selected && 'selected', data.dim && 'dim'].filter(Boolean).join(' ')}
    >
      <SideHandles />
    </ContainerView>
  );
});

const nodeTypes = { view: ViewNode, container: ViewContainer };

const INSETS: Insets = { top: 32, right: 32, bottom: 48, left: 32 };
/** Sheets with at least this many steps get an overview map. */
const MINIMAP_AT = 60;
/** Where a reader starts: a step, or a closed group standing in for its steps. */
const isStep = (n: InternalNode) =>
  n.type === 'view' || (n.data as Partial<ViewContainerData>).closed != null;

const arrows: Record<string, Direction | undefined> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
};

const ariaLabels = {
  'node.a11yDescription.default':
    'Arrow keys move to the next step in that direction. Enter shows the step’s details. ' +
    'Space opens or closes what comes after it.',
};

function focusStep(from: HTMLElement, id: string) {
  const pane = from.closest('.react-flow');
  pane?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(id)}"]`)?.focus();
}
const edgeTypes = { view: ViewEdge };

export function ViewerCanvas({
  sheet,
  sheetTitles,
}: {
  sheet: SheetData;
  sheetTitles: Map<string, string>;
}) {
  return (
    <ReactFlowProvider key={sheet.id}>
      <SheetView sheet={sheet} sheetTitles={sheetTitles} />
    </ReactFlowProvider>
  );
}

function SheetView({ sheet, sheetTitles }: { sheet: SheetData; sheetTitles: Map<string, string> }) {
  const collapsed = useCollapsed(sheet);
  const selected = useViewer((s) => s.selected);
  const query = useViewer((s) => s.query);
  const select = useViewer((s) => s.select);
  const legendOpen = useLegendOpen(sheet);
  const hinted = useViewer((s) => s.hinted);
  const wrapper = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState<Sizes>({});
  const down = sheet.layoutDirection === 'down';

  // Closed containers stand in for their steps; closed steps hide their branches.
  const view = useMemo(() => readerView(sheet, collapsed), [sheet, collapsed]);
  const { visible, hiddenBy, closed } = view;
  const openContainer = (id: string) =>
    !closed.has(id) && isContainer(view.sheet.nodes.find((n) => n.id === id));
  const [positions, settled] = useLayoutPositions(view, sizes, visible.size === sheet.nodes.length);
  // Fit once real sizes are known; before that, steps have a placeholder size.
  const ready = positions !== null && [...visible].every((id) => sizes[id] || openContainer(id));
  const zoom = useCanvasZoom(INSETS, sheet.layoutDirection, isStep);
  const onMoveStart = useFitOnOpen(ready, sizes, zoom);
  useFitWhenAsked(ready && settled, zoom);
  useZoomKeys(zoom);
  useFocusSelected(ready, wrapper);
  useKeepInView(ready && settled, view.sheet, visible, wrapper);

  const route = useMemo(
    () => (selected ? routeTo(view.sheet, selected) : null),
    [view.sheet, selected],
  );
  const matches = useMemo(() => new Set(searchSheet(sheet, query)), [sheet, query]);

  const nodes = useMemo((): (ViewFlowNode | ViewContainerNode)[] => {
    const shown = view.sheet.nodes
      .filter((n) => visible.has(n.id))
      .map((n) => {
        const p = positions?.[n.id];
        if (!p) return n;
        const placed = { ...n, position: { x: p.x, y: p.y } };
        if (p.width !== undefined && p.height !== undefined)
          placed.size = { width: p.width, height: p.height };
        return placed;
      });
    const rects = containerRects({ ...view.sheet, nodes: shown }, sizes);
    // Counted on the whole sheet: closing a branch doesn't change what comes after it.
    const numbers = stepNumbers(sheet);
    return shown.map((node): ViewFlowNode | ViewContainerNode => {
      const dim = !!route && !route.nodes.has(node.id);
      const count = closed.get(node.id);
      if (isContainer(node)) {
        const rect = count === undefined ? rects.get(node.id) : undefined;
        return {
          id: node.id,
          type: 'container',
          position: rect ? { x: rect.x, y: rect.y } : node.position,
          ...(rect
            ? {
                width: rect.width,
                height: rect.height,
                measured: { width: rect.width, height: rect.height },
              }
            : {
                measured: sizes[node.id],
                initialWidth: DEFAULT_SIZE.width,
                initialHeight: DEFAULT_SIZE.height,
              }),
          ariaLabel: stepAriaLabel(node, { inside: count }),
          data: {
            node,
            direction: sheet.layoutDirection,
            closed: count ?? null,
            // Open containers stay clear; only a closed one on another route dims.
            dim: count !== undefined && dim,
          },
          selected: node.id === selected,
        };
      }
      const linkTitle = node.linkToSheetId ? sheetTitles.get(node.linkToSheetId) : undefined;
      const hidden = hasChildren(view.sheet, node.id) ? (hiddenBy.get(node.id) ?? 0) : null;
      const isCollapsed = collapsed.has(node.id);
      return {
        id: node.id,
        type: 'view',
        position: node.position,
        ariaLabel: stepAriaLabel(node, {
          number: numbers.get(node.id),
          linkTitle,
          hidden: isCollapsed ? (hidden ?? 0) : 0,
        }),
        data: {
          node,
          number: numbers.get(node.id),
          linkTitle,
          hidden,
          collapsed: isCollapsed,
          dim,
          match: matches.has(node.id),
        },
        selected: node.id === selected,
        measured: sizes[node.id],
        initialWidth: DEFAULT_SIZE.width,
        initialHeight: DEFAULT_SIZE.height,
      };
    });
  }, [
    sheet,
    view,
    visible,
    positions,
    sizes,
    sheetTitles,
    hiddenBy,
    closed,
    collapsed,
    route,
    matches,
    selected,
  ]);

  const shownEdges = useMemo(
    () =>
      view.sheet.edges.filter(
        (e) =>
          visible.has(e.source) &&
          visible.has(e.target) &&
          (!collapsed.has(e.source) || closed.has(e.source)),
      ),
    [view.sheet.edges, visible, collapsed, closed],
  );
  const ways = useMemo(() => {
    const steps = nodes
      .filter((n) => n.type === 'view' || (n.type === 'container' && n.data.closed !== null))
      .map((n) => [n.id, { ...n.position, ...(sizes[n.id] ?? DEFAULT_SIZE) }] as const);
    const open = nodes.flatMap(({ id, position, width, height }) =>
      width && height ? [[id, { ...position, width, height }] as const] : [],
    );
    const groups = groupBoxes(
      nodes.map((n) => n.data.node),
      new Map(open),
    );
    const freeform = sheet.layoutMode === 'freeform';
    return routeEdges(shownEdges, new Map(steps), sheet.layoutDirection, groups, freeform);
  }, [nodes, sizes, shownEdges, sheet.layoutDirection, sheet.layoutMode]);

  const edges = useMemo(
    (): ViewFlowEdge[] =>
      shownEdges.map((edge) => {
        const [from, to] = sidesOf(ways.get(edge.id), down);
        return {
          id: edge.id,
          type: 'view',
          source: edge.source,
          target: edge.target,
          sourceHandle: from,
          targetHandle: to,
          data: {
            edge,
            way: ways.get(edge.id),
            route: !!route?.edges.has(edge.id),
            dim: !!route && !route.edges.has(edge.id),
          },
          ...markersOf(edge),
          focusable: false,
        };
      }),
    [shownEdges, ways, down, route],
  );

  function onNodesChange(changes: NodeChangeset<ViewFlowNode | ViewContainerNode>) {
    const next: Sizes = {};
    for (const c of changes.getByType('dimensions')) {
      // An open container's size is its box; only steps (and closed containers) are measured.
      if (c.dimensions && !openContainer(c.id)) next[c.id] = c.dimensions;
    }
    // Steps shown again usually measure the same: then nothing needs laying out again.
    const same = (s: Sizes, id: string) =>
      s[id]?.width === next[id]!.width && s[id]?.height === next[id]!.height;
    setSizes((s) => (Object.keys(next).every((id) => same(s, id)) ? s : { ...s, ...next }));
  }

  const flow = useReactFlow<ViewFlowNode | ViewContainerNode>();
  /** Keys on a focused step: arrows move between steps, Enter shows details, Space opens. */
  function onKeyDown(e: React.KeyboardEvent) {
    const target = e.target as HTMLElement;
    // Only the step itself: its buttons keep their own keys.
    if (!target.classList.contains('react-flow__node') || e.altKey || e.ctrlKey || e.metaKey)
      return;
    const id = target.dataset.id;
    const node = nodes.find((n) => n.id === id);
    if (!id || !node) return;
    const direction = arrows[e.key];
    if (direction) {
      e.preventDefault();
      const rects = flow
        .getNodes()
        // An open group surrounds its steps; arrows move between steps.
        .filter((n) => n.type === 'view' || n.data.closed !== null)
        .map((n) => ({
          id: n.id,
          x: n.position.x,
          y: n.position.y,
          width: n.measured?.width ?? 0,
          height: n.measured?.height ?? 0,
        }));
      const next = nearestInDirection(rects, id, direction);
      if (next) focusStep(target, next);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      select(id === selected ? null : id);
    } else if (e.key === ' ') {
      e.preventDefault();
      // Groups always open or close; a step only when something comes after it.
      const toggles = node.type === 'container' || node.data.hidden !== null;
      if (toggles) useViewer.getState().toggle(id);
      else select(id);
    }
  }

  return (
    <div
      ref={wrapper}
      className={`viewer-canvas${positions ? '' : ' laying-out'}`}
      onKeyDown={onKeyDown}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onNodeClick={(_, node) => select(node.id === selected ? null : node.id)}
        onPaneClick={() => select(null)}
        onMoveStart={(event) => {
          onMoveStart(event);
          if (event && !hinted) useViewer.setState({ hinted: true });
        }}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        edgesFocusable={false}
        elevateNodesOnSelect={false}
        deleteKeyCode={null}
        selectionKeyCode={null}
        multiSelectionKeyCode={null}
        zoomOnDoubleClick={false}
        // Scrolling moves around; Ctrl/⌘+scroll and pinching zoom; dragging pans.
        panOnScroll
        zoomOnScroll={false}
        zoomOnPinch
        minZoom={0.1}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
        aria-label={`Diagram: ${sheet.title}`}
        ariaLabelConfig={ariaLabels}
      >
        {sheet.nodes.length >= MINIMAP_AT && (
          <MiniMap pannable zoomable ariaLabel="Overview" position="bottom-left" />
        )}
        <ZoomControl zoom={zoom} />
        {legendOpen && (
          <Panel position="top-right">
            <Legend sheet={sheet} />
          </Panel>
        )}
        {!hinted && sheet.nodes.length > 0 && (
          <Panel
            position={sheet.nodes.length >= MINIMAP_AT ? 'bottom-center' : 'bottom-left'}
            className="reader-hint"
          >
            <span className="for-mouse">Click a step for its details. Scroll to move around.</span>
            <span className="for-touch">Tap a step for its details. Drag to move around.</span>
          </Panel>
        )}
      </ReactFlow>
      {sheet.nodes.length === 0 && <p className="empty-hint">This sheet has no steps yet.</p>}
    </div>
  );
}

/** The author's positions, moved together so that `anchor` stays where the reader sees it. */
function savedPositions(
  sheet: SheetData,
  closed: ReaderView['closed'],
  anchor?: string | null,
  shown?: Positions,
): Positions {
  const node = sheet.nodes.find((n) => n.id === anchor && shown?.[n.id]);
  const at = node && shown![node.id];
  const dx = at ? at.x - node.position.x : 0;
  const dy = at ? at.y - node.position.y : 0;
  return Object.fromEntries(
    sheet.nodes.map((n): [string, Placement] => [
      n.id,
      {
        x: n.position.x + dx,
        y: n.position.y + dy,
        ...(n.size && !closed.has(n.id) ? n.size : {}),
      },
    ]),
  );
}

/**
 * Where steps go. With everything open, a sheet appears as its author left it. Once a Tidy
 * sheet has branches or containers closed, ELK lays out what's left so there are no gaps.
 * Either way the step that was just opened or closed stays in place. Null while the first
 * layout runs.
 */
function useLayoutPositions(
  view: ReaderView,
  sizes: Sizes,
  everything: boolean,
): [positions: Positions | null, settled: boolean] {
  const { sheet, visible, closed } = view;
  const toggled = useViewer((s) => s.toggled);
  const [laidOut, setLaidOut] = useState<{ key: string; positions: Positions } | null>(null);
  const tidy = sheet.layoutMode === 'tidy';
  // Before anything was re-laid-out, everything-open uses the saved positions.
  const useSaved = !tidy || (everything && !laidOut);
  const key = [...visible].sort().join(',');
  const measured = [...visible].every(
    (id) => sizes[id] || (!closed.has(id) && isContainer(sheet.nodes.find((n) => n.id === id))),
  );

  useEffect(() => {
    if (useSaved || !measured || laidOut?.key === key) return;
    let cancelled = false;
    // The author's layout is this one: working it out again would freeze a big offline copy.
    // Unless steps have outgrown it, as when a newer Flowbook draws them larger.
    if (everything && !stepsOverlap(sheet, sizes)) {
      const positions = savedPositions(sheet, closed, toggled, laidOut?.positions);
      void Promise.resolve().then(() => cancelled || setLaidOut({ key, positions }));
      return () => {
        cancelled = true;
      };
    }
    const nodes = sheet.nodes
      .filter((n) => visible.has(n.id))
      .map((n) => {
        const p = laidOut?.positions[n.id];
        const placed = p ? { ...n, position: { x: p.x, y: p.y } } : n;
        // A closed container is laid out like any other step.
        if (!closed.has(n.id)) return placed;
        const { containerStyle: _style, ...rest } = placed;
        void _style;
        return { ...rest, type: 'process' as const };
      });
    const edges = sheet.edges.filter((e) => visible.has(e.source) && visible.has(e.target));
    void computeLayout({ ...sheet, nodes, edges }, sizes, toggled, { keep: true }).then(
      (positions) => {
        if (!cancelled) setLaidOut({ key, positions });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [useSaved, everything, measured, key, laidOut, sheet, visible, closed, sizes, toggled]);

  if (useSaved) {
    return [savedPositions(sheet, closed), true];
  }
  if (laidOut?.key === key) return [laidOut.positions, true];
  if (laidOut) {
    // Newly shown steps appear next to the step that revealed them until the layout lands.
    const at = (toggled && laidOut.positions[toggled]) || undefined;
    const interim = Object.fromEntries(
      sheet.nodes.map((n) => [n.id, laidOut.positions[n.id] ?? at ?? n.position]),
    );
    return [interim, false];
  }
  return [null, false];
}

/** After opening, how long late size changes (web fonts arriving) may still reset the view. */
const OPEN_SETTLE_MS = 3000;

/**
 * Open readably: the whole sheet if it fits at a readable size, else 100% at the start.
 * Steps can still grow a little when web fonts arrive; until the reader moves the view, that
 * shows the sheet again. Returns the handler for React Flow's onMoveStart.
 */
function useFitOnOpen(ready: boolean, sizes: Sizes, zoom: CanvasZoom) {
  const openedAt = useRef<number | null>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (!ready || moved.current) return;
    if (openedAt.current === null) openedAt.current = performance.now();
    else {
      // Once the reader opens, closes or picks something, leave the view to them.
      const { toggled, selected } = useViewer.getState();
      if (toggled || selected || performance.now() - openedAt.current > OPEN_SETTLE_MS) {
        moved.current = true;
        return;
      }
    }
    requestAnimationFrame(() => zoom.readable());
  }, [ready, sizes, zoom]);
  return (event: MouseEvent | TouchEvent | null) => {
    if (event) moved.current = true;
  };
}

/** Show the sheet again after Expand all or Collapse all, once the new layout has landed. */
function useFitWhenAsked(settled: boolean, zoom: CanvasZoom) {
  const tick = useViewer((s) => s.fitTick);
  const last = useRef(tick);
  useEffect(() => {
    if (!settled || tick === last.current) return;
    last.current = tick;
    // A frame later, so React Flow has the new positions and sizes.
    requestAnimationFrame(() => zoom.readable(250));
  }, [settled, tick, zoom]);
}

/** Ctrl/⌘+= and −, Ctrl/⌘+0, Shift+1 (fit) and Shift+2 (the selected step). */
function useZoomKeys(zoom: CanvasZoom) {
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null;
      if (e.defaultPrevented || (el && ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)))
        return;
      const key = zoomKeyOf(e);
      if (!key) return;
      e.preventDefault();
      const selected = useViewer.getState().selected;
      runZoomKey(key, zoom, selected ? [selected] : []);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zoom]);
}

/** Room to leave around a step brought into view; more at the bottom, for the zoom bar. */
const KEEP: Insets = { top: 24, right: 24, bottom: 64, left: 24 };

/** The part of the canvas not covered by step details, which slide over it on phones. */
function openArea(canvas: HTMLElement): Rect {
  const rect = canvas.getBoundingClientRect();
  const details = canvas.closest('.viewer')?.querySelector('.viewer-details');
  const over = details && getComputedStyle(details).position === 'fixed';
  const bottom = over ? details.getBoundingClientRect().top - rect.top : rect.height;
  return {
    x: KEEP.left,
    y: KEEP.top,
    width: rect.width - KEEP.left - KEEP.right,
    // The details cover the zoom bar too, so there is no need to stay clear of it.
    height: Math.max(0, bottom - KEEP.top - (over ? KEEP.top : KEEP.bottom)),
  };
}

function rectOf(node: InternalNode | undefined): Rect | null {
  if (!node?.measured.width) return null; // not placed yet
  const { x, y } = node.internals.positionAbsolute;
  return { x, y, width: node.measured.width, height: node.measured.height ?? 0 };
}

/** Center on the selected step when search or a link asks for it. */
function useFocusSelected(ready: boolean, wrapper: React.RefObject<HTMLDivElement | null>) {
  const flow = useReactFlow();
  const tick = useViewer((s) => s.focusTick);
  const selected = useViewer((s) => s.selected);
  const last = useRef(tick);
  useEffect(() => {
    if (!ready || tick === last.current || !selected || !wrapper.current) return;
    const step = rectOf(flow.getInternalNode(selected));
    if (!step) return; // try again on the next render
    last.current = tick;
    const area = openArea(wrapper.current);
    const zoom = Math.max(flow.getZoom(), 0.8);
    void flow.setViewport(
      {
        x: area.x + area.width / 2 - (step.x + step.width / 2) * zoom,
        y: area.y + area.height / 2 - (step.y + step.height / 2) * zoom,
        zoom,
      },
      { duration: 300 },
    );
  });
}

/**
 * Pan just enough to keep what the reader is working with in sight: the step they picked, when
 * its details would cover it, and the first steps of a branch they opened.
 */
function useKeepInView(
  settled: boolean,
  sheet: SheetData,
  visible: ReadonlySet<string>,
  wrapper: React.RefObject<HTMLDivElement | null>,
) {
  const flow = useReactFlow();
  const selected = useViewer((s) => s.selected);
  const toggled = useViewer((s) => s.toggled);
  const focusTick = useViewer((s) => s.focusTick);
  const fitTick = useViewer((s) => s.fitTick);
  const last = useRef({ selected, visible, focusTick, fitTick });
  useEffect(() => {
    const was = last.current;
    if (!settled || !wrapper.current) return;
    last.current = { selected, visible, focusTick, fitTick };
    // Search, links and Expand all bring their own steps into view.
    if (focusTick !== was.focusTick || fitTick !== was.fitTick) return;
    const opened = toggled !== null && visible.size > was.visible.size;
    const picked = selected !== null && selected !== was.selected;
    if (!opened && !picked) return;
    const ids = opened
      ? [toggled, ...childrenOf(sheet, toggled).filter((id) => visible.has(id))]
      : [selected!];
    const canvas = wrapper.current;
    // A frame later, so React Flow has the new positions and sizes.
    requestAnimationFrame(() => {
      const box = boundsOf(ids.map((id) => rectOf(flow.getInternalNode(id))).filter((r) => !!r));
      if (!box) return;
      const { x, y, zoom } = flow.getViewport();
      const { dx, dy } = panInto(
        {
          x: box.x * zoom + x,
          y: box.y * zoom + y,
          width: box.width * zoom,
          height: box.height * zoom,
        },
        openArea(canvas),
      );
      if (dx || dy) void flow.setViewport({ x: x + dx, y: y + dy, zoom }, { duration: 250 });
    });
  }, [settled, sheet, visible, selected, toggled, focusTick, fitTick, flow, wrapper]);
}
