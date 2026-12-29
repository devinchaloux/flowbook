import {
  Background,
  ConnectionMode,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useKeyPress,
  useReactFlow,
  useReactFlowStoreApi,
  useViewportStore,
  type EdgeChangeset,
  type NodeChangeset,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { GitFork, LayoutTemplate, ListTree, Workflow, Zap } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { FlowEdgeData, FlowNodeData, SheetData, StepKind } from '../format';
import { groupBoxes, routeEdges, sameRoute } from '../layout/edgeRoutes';
import { preloadLayout } from '../layout/elkLayout';
import { collapsibleSteps, positionsOf } from '../model/branches';
import { containerRects, isContainer, lanesOf, updateMembership } from '../model/containers';
import { DEFAULT_SIZE, childrenOf, descendantsOf, findNode, sizeOf } from '../model/graph';
import type { DropSpot } from '../model/moveStep';
import { stepNumbers } from '../model/stepNumbers';
import type { Guide } from '../model/guides';
import {
  getActiveSheet,
  getShownSheet,
  useActiveSheet,
  useEditor,
  useShownSheet,
} from '../store/editorStore';
import { lastView, rememberSheet, rememberView } from '../store/places';
import { showsMinimap, useUi } from '../store/uiStore';
import { byPointer, focusCanvas, setCanvasHandle } from './canvasHandle';
import {
  NEW_NODE_OFFSET,
  addFreeNode,
  alignSelection,
  connectNodes,
  canDrop,
  dropInTidy,
  dropSeveralInTidy,
  movingBranches,
  reconnect,
  distributeSelection,
  startDragCopy,
  startEditingEdge,
  startEditingNode,
  startSheetAs,
} from './commands';
import { fontStackOf } from '../shared/brand';
import { sidesOf, markersOf } from '../shared/edgeGeometry';
import { Legend } from '../shared/Legend';
import { useTypefaceReady } from '../shared/typefaceFiles';
import { typefaceOf } from '../shared/typefaces';
import { LabeledEdge, type LabeledFlowEdge } from './LabeledEdge';
import { ShapeNode, type ShapeFlowNode } from './ShapeNode';
import { ContainerNode, type ContainerFlowNode } from './ContainerNode';
import { resizing } from './resizeState';
import { OutlineDialog } from './OutlineDialog';
import { DragChoice } from './DragChoice';
import { DeletionNotice } from './DeletionNotice';
import { FindBar } from './FindBar';
import { AlignmentGuides } from './AlignmentGuides';
import { snapDrag } from './snapDrag';
import { STEP_DRAG, dropNewStep, type NewStepSpot } from './insertStep';
import { QuickKeys } from './QuickKeys';
import { ShowMenus } from './ShowMenus';
import { StepToolbar } from './SelectionToolbar';
import { TypeMenu } from './TypeMenu';
import { useAutoLayout } from './useAutoLayout';
import { useEditorKeyboard } from './useEditorKeyboard';
import { stepAriaLabel } from '../shared/stepLabel';
import { useCanvasZoom, type CanvasZoom } from '../shared/useCanvasZoom';
import { ZoomControl } from '../shared/ZoomControl';
import { boundsOf, panInto, type Insets } from '../shared/viewport';
import { CanvasContextMenu } from './ContextMenu';

type EditorFlowNode = ShapeFlowNode | ContainerFlowNode;

/** Last render's React Flow step for each step in the file (edits make new step objects). */
const shapeCache = new WeakMap<FlowNodeData, ShapeFlowNode>();
/** The same for connectors. */
const edgeCache = new WeakMap<FlowEdgeData, LabeledFlowEdge>();

const nodeTypes = { shape: ShapeNode, container: ContainerNode };
const edgeTypes = { labeled: LabeledEdge };
const GRID = 20;
/** How close to the canvas's edge a dragged step scrolls it, in pixels, with room to spare. */
const EDGE_ZONE = 80;
/** Keeps fitted diagrams clear of the toolbar along the top and the zoom bar at the bottom. */
const INSETS: Insets = { top: 72, right: 40, bottom: 72, left: 40 };

/** What an empty sheet can become. */
const startKinds = [
  {
    kind: 'flowchart',
    title: 'A process',
    about: 'Who does what, in what order',
    Icon: Workflow,
  },
  {
    kind: 'hubspotWorkflow',
    title: 'A HubSpot workflow',
    about: 'A trigger, then actions and delays',
    Icon: Zap,
  },
  {
    kind: 'decisionTree',
    title: 'A decision tree',
    about: 'Questions that lead to an answer',
    Icon: GitFork,
  },
] as const;

/** The mouse buttons that move the view: the middle one always, the left one unless selecting. */
const PANNING = [0, 1];
const BOXING = [1];
/** Less than this far between pressing and letting go, in pixels, is a click. */
const WOBBLE = 5;
/** A step dragged this far, in pixels, was meant to go somewhere. */
const MEANT_TO_MOVE = 40;

/** Keys that add a clicked step to the selection. */
const MULTI_SELECT_KEYS = ['Shift', 'Meta', 'Control'];

export function Canvas() {
  const sheet = useActiveSheet();
  const workbook = useEditor((s) => s.doc?.file.workbook);
  const ready = useTypefaceReady(typefaceOf(workbook?.theme), workbook?.id ?? '');
  if (!sheet || !ready) return null;
  return (
    <ReactFlowProvider key={sheet.id}>
      <SheetCanvas sheet={sheet} />
    </ReactFlowProvider>
  );
}

function SheetCanvas({ sheet }: { sheet: SheetData }) {
  // What's on screen: the sheet without the steps in collapsed branches.
  const shown = useShownSheet(sheet);
  const selection = useEditor((s) => s.selection);
  const sizes = useEditor((s) => s.sizes);
  const sheets = useEditor((s) => s.doc?.file.sheets);
  const font = useEditor((s) => fontStackOf(s.doc?.file.workbook.theme));
  const typeMenuOpen = useUi((s) => s.typeMenuOpen);
  const outlineOpen = useUi((s) => s.outlineOpen);
  const findOpen = useUi((s) => s.findOpen);
  const minimap = useUi((s) => s.minimap);
  const barsHidden = useUi((s) => s.barsHidden);
  const showLegend = useUi((s) => s.editorLegend);
  const contextMenu = useUi((s) => s.contextMenu);
  // Dragging on empty canvas moves the view, or draws a selection box: while "Select" is
  // chosen, or Shift is held.
  const shift = useKeyPress('Shift');
  const boxing = useUi((s) => s.dragSelects) || shift;
  const flow = useReactFlow<EditorFlowNode, LabeledFlowEdge>();
  const wrapper = useRef<HTMLDivElement>(null);
  const dragSession = useRef(0);
  const dragging = useRef(false);
  const dragFrom = useRef({ x: 0, y: 0 });
  /** The order of the swimlanes when the drag began. */
  const lanesBefore = useRef<string[]>([]);
  /** Ends an Alt+drag, which leaves the original and drags a copy. */
  const endCopy = useRef<ReturnType<typeof startDragCopy> | null>(null);
  /** Where the mouse went down on empty canvas. */
  const pressed = useRef<{ x: number; y: number } | null>(null);
  // The step being dragged over a Tidy sheet: connectors don't make way for it, or the one it
  // is about to land on would slip out from under it.
  const [lifted, setLifted] = useState<string | null>(null);
  // Dragging a step to an edge scrolls the canvas, but not a step that was already there.
  const [scrollsAtEdge, setScrollsAtEdge] = useState(true);
  const freeform = sheet.layoutMode === 'freeform';
  const down = sheet.layoutDirection === 'down';

  const zoom = useCanvasZoom(INSETS, sheet.layoutDirection);
  // Center of the visible canvas, for adding a node with nothing selected.
  const center = useCallback(() => centerOf(wrapper.current, flow), [flow]);
  useEditorKeyboard(zoom, center);
  // The app bar's menus zoom and add steps through this.
  useEffect(() => {
    const moveBy = (dx: number, dy: number) => {
      const { x, y, zoom } = flow.getViewport();
      void flow.setViewport({ x: x + dx, y: y + dy, zoom });
    };
    setCanvasHandle({ zoom, center, moveBy });
    return () => setCanvasHandle(null);
  }, [zoom, center, flow]);
  useEffect(preloadLayout, []);
  useAutoLayout(sheet);
  const onMoveStart = useOpenView(sheet, zoom, wrapper);
  useFitWhenAsked(zoom);
  useShowWhenAsked(wrapper, zoom);
  // The keyboard goes with the selection: the ring around a step that was let go, or copied,
  // would look like it is still selected.
  useEffect(() => {
    const at = document.activeElement?.closest<HTMLElement>('.react-flow__node');
    if (at && at === document.activeElement && !selection.nodes.includes(at.dataset.id ?? ''))
      focusCanvas();
  }, [selection.nodes]);
  useKeepSelectionVisible(wrapper, shown.sheet, dragging);

  const sheetTitles = useMemo(() => new Map((sheets ?? []).map((s) => [s.id, s.title])), [sheets]);

  const nodes = useMemo((): EditorFlowNode[] => {
    const selected = new Set(selection.nodes);
    const rects = containerRects(shown.sheet, sizes);
    const branches = collapsibleSteps(sheet);
    const follows = new Set(sheet.edges.map((e) => e.target));
    const numbers = stepNumbers(sheet);
    const drawn = shown.sheet.nodes.map((node): EditorFlowNode => {
      const rect = rects.get(node.id);
      if (rect) {
        // A container is drawn at its box, which always holds its steps.
        return {
          id: node.id,
          type: 'container',
          position: { x: rect.x, y: rect.y },
          width: rect.width,
          height: rect.height,
          measured: { width: rect.width, height: rect.height },
          data: { node, direction: sheet.layoutDirection, resizable: freeform },
          selected: selected.has(node.id),
          // By its title. Its steps come along, and on Tidy sheets so does the rest of its flow.
          draggable: true,
          ariaLabel: stepAriaLabel(node),
        };
      }
      const linkTitle = node.linkToSheetId ? sheetTitles.get(node.linkToSheetId) : undefined;
      const isSelected = selected.has(node.id);
      const first = !follows.has(node.id);
      const measured = sizes[node.id];
      const number = numbers.get(node.id);
      const hidden = shown.hiddenBy.get(node.id) ?? (branches.has(node.id) ? 0 : undefined);
      // Reuse last render's step when nothing about it changed, so only edited steps
      // redraw: on a sheet of hundreds of steps, typing stays quick.
      const last = shapeCache.get(node);
      if (
        last &&
        last.data.linkTitle === linkTitle &&
        last.data.number === number &&
        last.data.hidden === hidden &&
        last.data.first === first &&
        last.selected === isSelected &&
        last.measured === measured
      )
        return last;
      const shape: ShapeFlowNode = {
        id: node.id,
        type: 'shape',
        position: node.position,
        data: { node, number, linkTitle, hidden, first },
        ariaLabel: stepAriaLabel(node, { number, linkTitle, hidden }),
        selected: isSelected,
        // Steps drag in both layouts: in Tidy, a drop moves or reorders them (dropInTidy).
        draggable: true,
        // Without its measured size, React Flow hides a node until it re-measures it,
        // which happens on every edit and swallows keystrokes in the label editor.
        measured,
        // A starting size makes a new node visible (and its label editor focusable) at once.
        initialWidth: measured?.width ?? DEFAULT_SIZE.width,
        initialHeight: measured?.height ?? DEFAULT_SIZE.height,
      };
      shapeCache.set(node, shape);
      return shape;
    });
    if (!shown.partial) return drawn;
    // The file's own layout needs every step's size. React Flow keeps a step without one
    // invisible while it measures it; after that, a hidden step isn't drawn at all.
    const visible = new Set(drawn.map((n) => n.id));
    const measuring = sheet.nodes
      .filter((n) => !visible.has(n.id) && !isContainer(n) && !sizes[n.id])
      .map((node): ShapeFlowNode => {
        const linkTitle = node.linkToSheetId ? sheetTitles.get(node.linkToSheetId) : undefined;
        return { id: node.id, type: 'shape', position: node.position, data: { node, linkTitle } };
      });
    return measuring.length ? [...drawn, ...measuring] : drawn;
  }, [sheet, shown, selection.nodes, freeform, sheetTitles, sizes]);

  const ways = useMemo(() => {
    const steps = shown.sheet.nodes
      .filter((n) => !isContainer(n) && n.id !== lifted)
      .map((n) => [n.id, { ...n.position, ...sizeOf(sizes, n.id) }] as const);
    const groups = groupBoxes(shown.sheet.nodes, containerRects(shown.sheet, sizes));
    return routeEdges(shown.sheet.edges, new Map(steps), sheet.layoutDirection, groups, freeform);
  }, [shown.sheet, sizes, sheet.layoutDirection, lifted, freeform]);

  const edges = useMemo((): LabeledFlowEdge[] => {
    const selected = new Set(selection.edges);
    const draw = (edge: FlowEdgeData, [from, to] = sidesOf(ways.get(edge.id), down)) => ({
      id: edge.id,
      type: 'labeled' as const,
      source: edge.source,
      target: edge.target,
      sourceHandle: from,
      targetHandle: to,
      data: { edge, way: ways.get(edge.id) },
      selected: selected.has(edge.id),
      ...markersOf(edge),
    });
    return shown.sheet.edges.map((edge) => {
      // As with steps, a connector that looks the same isn't redrawn.
      const next = draw(edge);
      const last = edgeCache.get(edge);
      if (
        last &&
        last.selected === next.selected &&
        last.sourceHandle === next.sourceHandle &&
        sameRoute(last.data?.way, next.data?.way)
      )
        return last;
      edgeCache.set(edge, next);
      return next;
    });
  }, [shown.sheet.edges, selection.edges, down, ways]);

  const reconnecting = useRef(false);
  // The lines that show what a dragged step lines up with (Freeform only).
  const [guides, setGuides] = useState<Guide[]>([]);

  function onNodesChange(changes: NodeChangeset<EditorFlowNode>) {
    const store = useEditor.getState();
    const current = getActiveSheet();
    const sizes: Record<string, { width: number; height: number }> = {};
    for (const c of changes.getByType('dimensions')) {
      // A container's size is its box, not something measured.
      if (c.dimensions && !isContainer(current && findNode(current, c.id)))
        sizes[c.id] = c.dimensions;
    }
    if (Object.keys(sizes).length) store.setSizes(sizes);

    const moves = changes.getByType('position').filter((c) => c.position);
    const placed = !freeform && current && store.branches[current.id]?.placed;
    if (moves.length && current && placed) {
      // Collapsed branches: steps are drawn in places of their own, so move them there.
      const drawn = getShownSheet()!.sheet;
      const next = positionsOf(drawn);
      const rects = containerRects(drawn, store.sizes);
      const moved = new Set(moves.map((c) => c.id));
      for (const c of moves) {
        const rect = rects.get(c.id);
        next[c.id] = { ...next[c.id], ...c.position! };
        if (!rect) continue;
        // A group's steps come along.
        next[c.id] = { ...rect, ...c.position! };
        for (const n of drawn.nodes) {
          if (n.parentId !== c.id || moved.has(n.id)) continue;
          next[n.id] = {
            ...next[n.id],
            x: n.position.x + c.position!.x - rect.x,
            y: n.position.y + c.position!.y - rect.y,
          };
        }
      }
      store.setPlaced(current.id, next);
    } else if (moves.length && current && !resizing.current) {
      const rects = containerRects(current, store.sizes);
      const moved = new Set(moves.map((c) => c.id));
      let snap = { dx: 0, dy: 0 };
      if (freeform) {
        const found = snapDrag(
          // Hidden steps don't pull on what's being dragged.
          getShownSheet()?.sheet ?? current,
          store.sizes,
          moves.map((c) => ({ id: c.id, ...c.position! })),
          { grid: GRID, zoom: flow.getZoom(), view: visibleArea(wrapper.current, flow) },
        );
        snap = found;
        setGuides(moves.some((c) => c.dragging) ? found.guides : []);
      }
      store.editSheet(
        (s) =>
          movingBranches(s, [...moved], () => {
            for (const c of moves) {
              const node = findNode(s, c.id);
              if (!node || !c.position) continue;
              const p = {
                x: Math.round(c.position.x + snap.dx),
                y: Math.round(c.position.y + snap.dy),
              };
              const rect = rects.get(node.id);
              if (!rect) {
                node.position = p;
                continue;
              }
              // Dragging a container carries its steps along.
              const dx = p.x - Math.round(rect.x);
              const dy = p.y - Math.round(rect.y);
              for (const n of s.nodes) {
                if (n.id === node.id || (n.parentId === node.id && !moved.has(n.id))) {
                  n.position = { x: n.position.x + dx, y: n.position.y + dy };
                }
              }
            }
          }),
        // Boxes stay put while dragging, so a step can be dragged out of one.
        { merge: `drag:${dragSession.current}`, grow: false },
      );
    }

    const selects = changes.getByType('select');
    if (selects.length) {
      const next = new Set(store.selection.nodes);
      for (const c of selects) {
        if (c.selected) next.add(c.id);
        else next.delete(c.id);
      }
      store.select({ nodes: [...next] });
    }
  }

  function onEdgesChange(changes: EdgeChangeset<LabeledFlowEdge>) {
    const selects = changes.getByType('select');
    if (!selects.length) return;
    const store = useEditor.getState();
    const next = new Set(store.selection.edges);
    for (const c of selects) {
      if (c.selected) next.add(c.id);
      else next.delete(c.id);
    }
    store.select({ edges: [...next] });
  }

  const arriving = useEditor((s) => s.arriving);
  const multi = selection.nodes.length >= 2;
  // Marked while a layout is waiting or running, so tests can wait for steps to settle.
  const laying = useEditor((s) => s.layoutPending || s.layoutRunning);
  const minimapShown = showsMinimap(minimap, sheet.nodes.length);

  /** Right-click: select what was clicked (unless it is already selected) and show its menu. */
  function openMenu(e: React.MouseEvent | MouseEvent, target: { node?: string; edge?: string }) {
    e.preventDefault();
    const store = useEditor.getState();
    if (target.node && !store.selection.nodes.includes(target.node))
      store.select({ nodes: [target.node], edges: [] });
    if (target.edge && !store.selection.edges.includes(target.edge))
      store.select({ nodes: [], edges: [target.edge] });
    if (!target.node && !target.edge) store.select({ nodes: [], edges: [] });
    const p = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    useUi.getState().set({
      contextMenu: {
        x: e.clientX,
        y: e.clientY,
        kind: target.node ? 'node' : target.edge ? 'edge' : 'pane',
        at: { x: p.x - NEW_NODE_OFFSET.x, y: p.y - NEW_NODE_OFFSET.y },
      },
    });
  }

  return (
    <div
      className={`canvas${multi ? ' multi' : ''}${arriving ? ' arriving' : ''}`}
      ref={wrapper}
      style={{ '--brand-font': font } as CSSProperties}
      // One Tab stop for the canvas: the building keys work while it (or a step) has focus.
      tabIndex={0}
      role="region"
      aria-label="Canvas"
      data-layout={laying ? 'busy' : 'idle'}
      // A step type dragged from the step bar.
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(STEP_DRAG)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        showDropTarget(newStepSpotOf({ x: e.clientX, y: e.clientY }));
      }}
      onDragLeave={() => showDropTarget(null)}
      onDrop={(e) => {
        const type = e.dataTransfer.getData(STEP_DRAG) as StepKind;
        showDropTarget(null);
        if (!type) return;
        e.preventDefault();
        const at = { x: e.clientX, y: e.clientY };
        dropNewStep(type, newStepSpotOf(at), flow.screenToFlowPosition(at));
      }}
      onPointerDownCapture={(e) => {
        pressed.current = isPane(e.target) ? pointOf(e.nativeEvent) : null;
        const area = e.currentTarget.getBoundingClientRect();
        setScrollsAtEdge(
          Math.min(
            e.clientX - area.left,
            area.right - e.clientX,
            e.clientY - area.top,
            area.bottom - e.clientY,
          ) > EDGE_ZONE,
        );
      }}
      onPointerUpCapture={(e) => {
        // A click on empty canvas that wobbles moves the view a hair, so React Flow doesn't call
        // it a click. It still clears the selection.
        const from = pressed.current;
        pressed.current = null;
        if (!from || e.button !== 0 || boxing) return;
        const to = pointOf(e.nativeEvent);
        const away = Math.hypot(to.x - from.x, to.y - from.y);
        if (away > 0 && away < WOBBLE) useEditor.getState().select({ nodes: [], edges: [] });
      }}
      // The second half of a double-click never means the "+" that is under the pointer by
      // then: the view or the steps moved, or the "+" itself was clicked twice.
      onMouseDownCapture={ignoreSecondClickOnPlus}
      onClickCapture={ignoreSecondClickOnPlus}
      onDoubleClickCapture={ignoreSecondClickOnPlus}
      onDoubleClick={(e) => {
        if (!isPane(e.target)) return;
        const p = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
        addFreeNode({ x: p.x - NEW_NODE_OFFSET.x, y: p.y - NEW_NODE_OFFSET.y });
      }}
    >
      <ReactFlow<EditorFlowNode, LabeledFlowEdge>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodeDragThreshold={4}
        autoPanOnNodeDrag={scrollsAtEdge}
        onNodeDragStart={(event, _node, dragged) => {
          dragFrom.current = pointOf(event);
          dragSession.current++;
          dragging.current = true;
          lanesBefore.current = lanesOf(sheet).map((n) => n.id);
          endCopy.current = event.altKey
            ? startDragCopy(
                dragged.map((n) => n.id),
                `drag:${dragSession.current}`,
              )
            : null;
        }}
        onNodeDrag={(event, node, dragged) => {
          if (freeform) return;
          if (dragged.length !== 1 || node.type !== 'shape') return showDropTarget(null);
          if (lifted !== node.id) setLifted(node.id);
          showDropTarget(dropSpotOf(event, node.id, down));
        }}
        onNodeDragStop={(event, node, dragged) => {
          dragging.current = false;
          // Found before anything moves: connectors go round the step again once it is let go.
          let spot =
            !freeform && dragged.length === 1 && node.type === 'shape'
              ? dropSpotOf(event, node.id, down)
              : null;
          // After Alt+drag, the original has its id back and the copy has its own.
          const copies = endCopy.current?.();
          endCopy.current = null;
          const ids = dragged.map((n) => copies?.get(n.id) ?? n.id);
          for (const [id, copy] of copies ?? []) if (spot?.id === copy) spot = { ...spot, id };
          setLifted(null);
          setGuides([]);
          const store = useEditor.getState();
          const merge = `drag:${dragSession.current}`;
          // Dropped inside a container: join it. Dropped outside its own: leave it.
          const drawn = getShownSheet()?.sheet;
          store.editSheet(
            (s) =>
              void updateMembership(
                s,
                ids,
                store.sizes,
                // On Freeform sheets, places on screen are the sheet's own.
                freeform ? s : drawn,
              ),
            { merge },
          );
          if (freeform) return;
          showDropTarget(null);
          const moved =
            dragged.length === 1 && node.type === 'shape'
              ? dropInTidy(ids[0]!, spot, merge)
              : dropSeveralInTidy(ids, lanesBefore.current);
          const to = pointOf(event);
          const joined = drawn?.nodes.some(
            (n) => n.parentId !== getActiveSheet()?.nodes.find((x) => x.id === n.id)?.parentId,
          );
          if (
            !moved &&
            !copies &&
            !joined &&
            Math.hypot(to.x - dragFrom.current.x, to.y - dragFrom.current.y) > MEANT_TO_MOVE
          )
            useUi
              .getState()
              .notify('Auto-arrange put it back. Turn it off, at the top, to place steps freely.');
        }}
        onConnect={(c) => connectNodes(c.source, c.target)}
        onConnectEnd={(event, state) => {
          // A "+" (or connector end) let go somewhere other than a handle.
          if (state.isValid || !state.fromNode || reconnecting.current) return;
          const { point, under, onto } = dropTarget(event);
          if (onto) {
            // Anywhere on a step connects to it, not only its edge.
            if (onto !== state.fromNode.id) connectNodes(state.fromNode.id, onto);
            return;
          }
          if (!under?.closest('.react-flow__pane')) return;
          // Empty canvas: pick what kind of step goes there.
          const p = flow.screenToFlowPosition({ x: point.clientX, y: point.clientY });
          useUi.getState().set({
            contextMenu: {
              kind: 'add',
              from: state.fromNode.id,
              x: point.clientX,
              y: point.clientY,
              at: { x: p.x - NEW_NODE_OFFSET.x, y: p.y - NEW_NODE_OFFSET.y },
            },
          });
        }}
        onReconnect={(edge, c) => reconnect(edge.id, c.source, c.target)}
        onReconnectStart={() => void (reconnecting.current = true)}
        onReconnectEnd={(event, edge, _type, state) => {
          reconnecting.current = false;
          // Let go on a step but away from its edge: still attach there.
          if (state.isValid || !state.fromNode) return;
          const { onto } = dropTarget(event);
          if (!onto) return;
          // The connector is drawn from the end that stays put.
          if (state.fromNode.id === edge.source) reconnect(edge.id, edge.source, onto);
          else reconnect(edge.id, onto, edge.target);
        }}
        connectionRadius={30}
        edgesReconnectable
        reconnectRadius={14}
        connectOnClick={false}
        connectionDragThreshold={4}
        onNodeClick={(e, node) => {
          // A plain click on one of several selected steps selects just that one.
          if (e.ctrlKey || e.metaKey || e.shiftKey) return;
          const { selection, select } = useEditor.getState();
          if (selection.nodes.length > 1 || selection.edges.length)
            select({ nodes: [node.id], edges: [] });
        }}
        onNodeDoubleClick={(_, node) => startEditingNode(node.id)}
        onEdgeDoubleClick={(_, edge) => startEditingEdge(edge.id)}
        onPaneClick={() => useEditor.getState().select({ nodes: [], edges: [] })}
        onMoveStart={onMoveStart}
        onNodeContextMenu={(e, node) => openMenu(e, { node: node.id })}
        onEdgeContextMenu={(e, edge) => openMenu(e, { edge: edge.id })}
        onPaneContextMenu={(e) => openMenu(e, {})}
        onSelectionContextMenu={(e, nodes) => openMenu(e, { node: nodes[0]?.id })}
        // Scrolling, or dragging on empty space, moves around; Ctrl/⌘+scroll and pinching zoom.
        // Shift+drag draws a selection box, as a plain drag does while "Select" is chosen; then
        // Space+drag or the middle button moves around.
        panOnScroll
        zoomOnScroll={false}
        zoomOnPinch
        selectionOnDrag={boxing}
        panOnDrag={boxing ? BOXING : PANNING}
        // Not React Flow's own selection key, which would keep Shift+click from adding a step
        // to the selection, like Ctrl/⌘.
        selectionKeyCode={null}
        multiSelectionKeyCode={MULTI_SELECT_KEYS}
        connectionMode={ConnectionMode.Loose}
        // Selected groups would otherwise jump in front of their steps.
        elevateNodesOnSelect={false}
        deleteKeyCode={null}
        disableKeyboardA11y
        zoomOnDoubleClick={false}
        minZoom={0.1}
        maxZoom={2.5}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={GRID} size={1} />
        <AlignmentGuides guides={guides} />
        {minimapShown && <MiniMap pannable zoomable ariaLabel="Overview" position="bottom-right" />}
        <ZoomLevel canvas={wrapper} />
        <ZoomControl zoom={zoom} onClick={(e) => byPointer(e) && focusCanvas()} />
        {barsHidden ? <ShowMenus /> : <DragChoice />}
        <DeletionNotice />
        {freeform && multi && (
          <Panel position="top-center" className="canvas-toolbar align-toolbar" aria-label="Align">
            <button onClick={() => alignSelection('left')}>Align left</button>
            <button onClick={() => alignSelection('center')}>Center</button>
            <button onClick={() => alignSelection('right')}>Right</button>
            <button onClick={() => alignSelection('top')}>Top</button>
            <button onClick={() => alignSelection('middle')}>Middle</button>
            <button onClick={() => alignSelection('bottom')}>Bottom</button>
            {selection.nodes.length >= 3 && (
              <>
                <button onClick={() => distributeSelection('horizontal')}>Space across</button>
                <button onClick={() => distributeSelection('vertical')}>Space down</button>
              </>
            )}
          </Panel>
        )}
        {showLegend && (
          <Panel position="top-right">
            <Legend sheet={sheet} />
          </Panel>
        )}
        {sheet.nodes.length === 0 && (
          <Panel position="top-center" className="empty-hint">
            <h2>What are you mapping?</h2>
            <div className="start-kinds">
              {startKinds.map(({ kind, title, about, Icon }) => (
                <button key={kind} onClick={() => startSheetAs(kind, center())}>
                  <Icon size={18} aria-hidden />
                  <strong>{title}</strong>
                  <span className="muted">{about}</span>
                </button>
              ))}
            </div>
            <div className="actions">
              <button onClick={() => useUi.getState().set({ outlineOpen: true })}>
                <ListTree size={15} aria-hidden />
                Paste a list…
              </button>
              <button onClick={() => useUi.getState().set({ templatesOpen: 'sheet' })}>
                <LayoutTemplate size={15} aria-hidden />
                Use a template…
              </button>
            </div>
            <p>
              Or press <kbd>Enter</kbd> or double-click to add the first step.
            </p>
          </Panel>
        )}
        {!barsHidden && <QuickKeys sheet={sheet} />}
        <StepToolbar />
        {findOpen && (
          <Panel position="top-center" className="find-panel">
            <FindBar />
          </Panel>
        )}
        {typeMenuOpen && (
          <Panel position="top-center">
            <TypeMenu />
          </Panel>
        )}
      </ReactFlow>
      {outlineOpen && <OutlineDialog origin={() => centerOf(wrapper.current, flow)} />}
      {contextMenu && <CanvasContextMenu menu={contextMenu} zoom={zoom} />}
    </div>
  );
}

function ignoreSecondClickOnPlus(e: React.MouseEvent) {
  if (e.detail < 2 || !(e.target as HTMLElement).closest('.quick-add')) return;
  e.preventDefault();
  e.stopPropagation();
}

/** Tells the stylesheet the zoom level, for what keeps its size at any zoom. */
function ZoomLevel({ canvas }: { canvas: React.RefObject<HTMLDivElement | null> }) {
  const level = useViewportStore((s) => s.transform[2]);
  useEffect(() => canvas.current?.style.setProperty('--zoom', String(level)), [canvas, level]);
  return null;
}

/** How near a connector the pointer has to be for a dragged step to land on it, in pixels. */
const NEAR_EDGE = 30;
/** How far past the first or last step of a run still counts as its start or end. */
const PAST_END = 90;

const isPane = (target: EventTarget) =>
  (target as HTMLElement).classList.contains('react-flow__pane');

/** Where the pointer is, on screen. */
function pointOf(event: MouseEvent | TouchEvent): { x: number; y: number } {
  const { clientX, clientY } = 'changedTouches' in event ? event.changedTouches[0]! : event;
  return { x: clientX, y: clientY };
}

/** What a dragged step would land on if it were let go here, if that does anything. */
function dropSpotOf(
  event: MouseEvent | TouchEvent,
  dragged: string,
  down: boolean,
): DropSpot | null {
  const at = pointOf(event);
  for (const el of document.elementsFromPoint(at.x, at.y)) {
    const id = el.closest<HTMLElement>('.react-flow__node-shape')?.dataset.id;
    if (!id || id === dragged) continue;
    const spot: DropSpot = { kind: 'onto', id };
    return canDrop(dragged, spot) ? spot : null;
  }

  const edge = nearestEdge(at, (id) => canDrop(dragged, { kind: 'edge', id }));
  if (edge) return { kind: 'edge', id: edge };

  // Just past the end of its run, or just before the start.
  for (const el of document.querySelectorAll<HTMLElement>('.react-flow__node-shape')) {
    const id = el.dataset.id;
    if (!id || id === dragged) continue;
    const box = el.getBoundingClientRect();
    const beside = down ? at.x < box.left || at.x > box.right : at.y < box.top || at.y > box.bottom;
    if (beside) continue;
    const after = down ? at.y - box.bottom : at.x - box.right;
    const before = down ? box.top - at.y : box.left - at.x;
    const kind = after >= 0 && after < PAST_END ? 'onto' : 'before';
    if (kind === 'before' && !(before >= 0 && before < PAST_END)) continue;
    // Past the end of another run isn't on it: only its own run goes on into the space there.
    const sheet = getActiveSheet();
    if (kind === 'onto' && !(sheet && descendantsOf(sheet, dragged).has(id))) continue;
    if (kind === 'onto' && childrenOf(sheet!, id).length) continue;
    if (canDrop(dragged, { kind, id })) return { kind, id };
  }
  return null;
}

/** The closest connector a step let go here would land on, if one is near enough. */
function nearestEdge(at: { x: number; y: number }, takes: (id: string) => boolean): string | null {
  let best: string | null = null;
  let nearest = NEAR_EDGE;
  for (const el of document.querySelectorAll<SVGElement>('.react-flow__edge')) {
    const id = el.dataset.id ?? '';
    const path = el.querySelector<SVGPathElement>('.edge-path');
    const away = path ? distanceTo(path, at, nearest) : Infinity;
    if (away >= nearest || !takes(id)) continue;
    best = id;
    nearest = away;
  }
  return best;
}

/** What a new step dragged from the step bar would land on if it were let go here. */
function newStepSpotOf(at: { x: number; y: number }): NewStepSpot {
  const onto = document
    .elementFromPoint(at.x, at.y)
    ?.closest<HTMLElement>('.react-flow__node-shape')?.dataset.id;
  if (onto) return { kind: 'onto', id: onto };
  const edge = nearestEdge(at, () => true);
  return edge ? { kind: 'edge', id: edge } : null;
}

/** How far a point on screen is from a connector as drawn. Infinity when it isn't `within`. */
function distanceTo(path: SVGPathElement, at: { x: number; y: number }, within: number): number {
  const box = path.getBoundingClientRect();
  if (at.x < box.left - within || at.x > box.right + within) return Infinity;
  if (at.y < box.top - within || at.y > box.bottom + within) return Infinity;
  const matrix = path.getScreenCTM();
  if (!matrix) return Infinity;
  const length = path.getTotalLength();
  const step = Math.max(6, length / 100);
  let least = Infinity;
  for (let along = 0; along <= length; along += step) {
    const p = path.getPointAtLength(along).matrixTransform(matrix);
    least = Math.min(least, Math.hypot(p.x - at.x, p.y - at.y));
  }
  return least;
}

/**
 * Mark the step or connector a dragged step would land on. An attribute rather than a class:
 * React Flow writes a connector's classes again when the pointer reaches it.
 */
function showDropTarget(spot: DropSpot | NewStepSpot) {
  const target = spot
    ? document.querySelector(
        `.react-flow__${spot.kind === 'edge' ? 'edge' : 'node'}[data-id="${CSS.escape(spot.id)}"]`,
      )
    : null;
  for (const el of document.querySelectorAll('[data-drop-target]'))
    if (el !== target) el.removeAttribute('data-drop-target');
  target?.setAttribute('data-drop-target', '');
}

/** Where a dragged "+" or connector end was let go, and the step there, if any. */
function dropTarget(event: MouseEvent | TouchEvent) {
  const point = 'changedTouches' in event ? event.changedTouches[0]! : event;
  const under = document.elementFromPoint(point.clientX, point.clientY);
  // Steps only: groups and lanes don't take connectors.
  const onto = under?.closest<HTMLElement>('.react-flow__node-shape')?.dataset.id;
  return { point, under, onto };
}

/** The part of the sheet on screen, in its own coordinates. */
function visibleArea(
  el: HTMLElement | null,
  flow: { screenToFlowPosition: (p: { x: number; y: number }) => { x: number; y: number } },
) {
  const rect = el?.getBoundingClientRect();
  if (!rect) return undefined;
  const a = flow.screenToFlowPosition({ x: rect.left, y: rect.top });
  const b = flow.screenToFlowPosition({ x: rect.right, y: rect.bottom });
  return { x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y };
}

function centerOf(
  el: HTMLElement | null,
  flow: { screenToFlowPosition: (p: { x: number; y: number }) => { x: number; y: number } },
) {
  const rect = el?.getBoundingClientRect();
  if (!rect) return { x: 0, y: 0 };
  const p = flow.screenToFlowPosition({
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 3,
  });
  return { x: p.x - NEW_NODE_OFFSET.x, y: p.y - NEW_NODE_OFFSET.y };
}

/** After opening, how long a late layout (e.g. once web fonts load) may still reset the view. */
const OPEN_SETTLE_MS = 3000;

/** How long the view rests before it is remembered. */
const REMEMBER_AFTER_MS = 300;

/**
 * Show the sheet as it was left, once its steps are measured and laid out; or readably, when
 * it first opens or what was on screen then is gone.
 * Steps can still change size just after (when web fonts arrive) and be laid out again:
 * until the person moves the view, picks a step, collapses a branch
 * or edits, that shows the sheet readably again too.
 * Returns the handler for React Flow's onMoveStart.
 */
function useOpenView(
  sheet: SheetData,
  zoom: CanvasZoom,
  wrapper: React.RefObject<HTMLDivElement | null>,
) {
  const flow = useReactFlow();
  const workbookId = useEditor((s) => s.doc?.file.workbook.id ?? '');
  /** Set once the sheet is on show: from then on, a change of view is the person's. */
  const showing = useRef(false);

  const opened = useRef<{
    at: number;
    history: number;
    selection: unknown;
    branches: unknown;
  } | null>(null);
  const moved = useRef(false);
  const settled = useEditor((s) => !s.layoutPending && !s.layoutRunning);
  const sizes = useEditor((s) => s.sizes);
  const measured = sheet.nodes.every((n) => sizes[n.id] || isContainer(n));
  useEffect(() => {
    if (!settled || !measured || moved.current) return;
    const { past, selection, editing, branches: allBranches } = useEditor.getState();
    const history = past.length;
    const branches = allBranches[sheet.id]?.collapsed;
    if (!opened.current) {
      opened.current = { at: performance.now(), history, selection, branches };
      // An empty sheet stays where it is, so adding the first steps doesn't move the view.
      if (sheet.nodes.length === 0) moved.current = true;
    } else if (
      history !== opened.current.history ||
      branches !== opened.current.branches ||
      selection !== opened.current.selection ||
      editing !== null ||
      performance.now() - opened.current.at > OPEN_SETTLE_MS
    ) {
      moved.current = true;
    }
    if (moved.current) return;
    const { arriving, fitPending } = useEditor.getState();
    const left = arriving || fitPending ? undefined : lastView(workbookId, sheet.id);
    // A frame later, so React Flow has the measured sizes too.
    requestAnimationFrame(() => {
      showing.current = false;
      if (left && wrapper.current && returnTo(left, wrapper.current, flow)) moved.current = true;
      else zoom.readable();
      showing.current = true;
    });
  }, [settled, measured, sheet, sizes, zoom, workbookId, wrapper, flow]);
  useRememberPlace(workbookId, sheet, showing);
  return (event: MouseEvent | TouchEvent | null) => {
    if (event) moved.current = true;
  };
}

/**
 * Show what the canvas showed when the sheet was left. A step picked on the way here (by Find,
 * or a link) goes to the middle if it would be out of sight. False if no step would be in sight.
 */
function returnTo(
  left: { x: number; y: number; zoom: number },
  canvas: HTMLElement,
  flow: ReturnType<typeof useReactFlow>,
): boolean {
  const { width, height } = canvas.getBoundingClientRect();
  const { nodes: picked } = useEditor.getState().selection;
  const rects = flow
    .getNodes()
    .filter((n) => n.type === 'shape' && !n.hidden)
    .map((n) => ({ id: n.id, ...flow.getNodesBounds([n.id]) }));
  const inSight = (r: { x: number; y: number; width: number; height: number }) =>
    Math.abs(r.x + r.width / 2 - left.x) < width / 2 / left.zoom &&
    Math.abs(r.y + r.height / 2 - left.y) < height / 2 / left.zoom;
  const step = picked.length === 1 ? rects.find((r) => r.id === picked[0]) : undefined;
  const at =
    step && !inSight(step)
      ? { x: step.x + step.width / 2, y: step.y + step.height / 2 }
      : rects.some(inSight)
        ? left
        : null;
  if (!at) return false;
  void flow.setViewport({
    x: width / 2 - at.x * left.zoom,
    y: height / 2 - at.y * left.zoom,
    zoom: left.zoom,
  });
  return true;
}

/** Remember which sheet is open and what it shows, for the next time. */
function useRememberPlace(workbookId: string, sheet: SheetData, showing: React.RefObject<boolean>) {
  const api = useReactFlowStoreApi();
  const { id } = sheet;
  useEffect(() => rememberSheet(workbookId, id), [workbookId, id]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const keep = () => {
      if (timer === undefined) return;
      clearTimeout(timer);
      timer = undefined;
      const { transform, width, height } = api.viewportStore.getState();
      const [x, y, zoom] = transform;
      if (width && height)
        rememberView(workbookId, id, {
          x: Math.round((width / 2 - x) / zoom),
          y: Math.round((height / 2 - y) / zoom),
          zoom,
        });
    };
    const stop = api.viewportStore.subscribe((state, before) => {
      if (state.transform === before.transform || !showing.current) return;
      clearTimeout(timer);
      timer = setTimeout(keep, REMEMBER_AFTER_MS);
    });
    window.addEventListener('pagehide', keep);
    return () => {
      stop();
      window.removeEventListener('pagehide', keep);
      keep();
    };
  }, [api, workbookId, id, showing]);
}

/** Show the sheet readably again once a requested layout (Tidy up, a template) has landed. */
function useFitWhenAsked(zoom: CanvasZoom) {
  const ready = useEditor((s) => s.fitPending && !s.layoutPending && !s.layoutRunning);
  useEffect(() => {
    if (!ready) return;
    const { arriving, fitDone } = useEditor.getState();
    if (!arriving) fitDone();
    requestAnimationFrame(() => {
      zoom.readable(arriving ? 0 : 200);
      // In place now, so it can be seen.
      if (arriving) fitDone();
    });
  }, [ready, zoom]);
}

/**
 * Bring steps that were just pasted into view, once they have been measured and laid out.
 * The view moves only if some are out of sight, and zooms out only if they don't fit in it.
 */
function useShowWhenAsked(wrapper: React.RefObject<HTMLDivElement | null>, zoom: CanvasZoom) {
  const flow = useReactFlow();
  const ids = useEditor((s) => s.showPending);
  const ready = useEditor(
    (s) =>
      !s.layoutPending && !s.layoutRunning && !!s.showPending?.every((id) => s.sizes[id] ?? null),
  );
  useEffect(() => {
    if (!ids || !ready) return;
    useEditor.getState().showSteps(null);
    requestAnimationFrame(() => {
      if (!wrapper.current) return;
      const box = flow.getNodesBounds([...ids]);
      const view = flow.getViewport();
      const { width, height } = wrapper.current.getBoundingClientRect();
      const area = {
        x: MARGIN.left,
        y: MARGIN.top,
        width: width - MARGIN.left - MARGIN.right,
        height: height - MARGIN.top - MARGIN.bottom,
      };
      const onScreen = {
        x: box.x * view.zoom + view.x,
        y: box.y * view.zoom + view.y,
        width: box.width * view.zoom,
        height: box.height * view.zoom,
      };
      if (onScreen.width > area.width || onScreen.height > area.height) {
        zoom.fitSteps([...ids]);
        return;
      }
      const { dx, dy } = panInto(onScreen, area);
      if (dx || dy)
        void flow.setViewport(
          { x: view.x + dx, y: view.y + dy, zoom: view.zoom },
          { duration: 200 },
        );
    });
  }, [ids, ready, flow, wrapper, zoom]);
}

/**
 * Pan just enough to bring the selected or edited step on screen, e.g. after Enter adds one
 * below the fold. Waits for layout to land, so it never chases a step's first, rough
 * position, and leaves the view alone while the step is already in sight. A match from Find
 * that is out of sight goes to the middle of the view instead, with its neighbors around it.
 * A step being dragged, or clicked where it can be seen, stays under the pointer.
 */
function useKeepSelectionVisible(
  wrapper: React.RefObject<HTMLDivElement | null>,
  shown: SheetData,
  dragging: React.RefObject<boolean>,
) {
  const pointed = useRef(false);
  useEffect(() => {
    const onPointer = () => void (pointed.current = true);
    const onKey = () => void (pointed.current = false);
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, []);

  const flow = useReactFlow();
  const focusId = useEditor((s) => (s.selection.nodes.length === 1 ? s.selection.nodes[0] : null));
  const sizes = useEditor((s) => s.sizes);
  const settled = useEditor((s) => !s.layoutPending && !s.layoutRunning);
  const at = focusId ? findNode(shown, focusId)?.position : undefined;
  const position = at ? `${at.x},${at.y}` : null;

  useEffect(() => {
    if (!settled || !focusId || !position || !wrapper.current) return;
    // A diagram that is just arriving is shown from its start instead.
    if (dragging.current || useEditor.getState().arriving) return;
    const rectOf = (id: string) => {
      const p = flow.getInternalNode(id)?.internals.positionAbsolute;
      const size = sizes[id];
      return p && size ? { ...p, ...size } : null;
    };
    const step = rectOf(focusId);
    if (!step) return;
    const { x, y, zoom } = flow.getViewport();
    const rect = wrapper.current.getBoundingClientRect();
    // Clear of the toolbar at the top and the zoom bar at the bottom.
    const area = {
      x: MARGIN.left,
      y: MARGIN.top,
      width: rect.width - MARGIN.left - MARGIN.right,
      height: rect.height - MARGIN.top - MARGIN.bottom,
    };
    // Branches a question just got come along, so there is something to see and fill in.
    const blank = childrenOf(shown, focusId).filter((id) => !findNode(shown, id)?.label.trim());
    const box = boundsOf([step, ...blank.map(rectOf).filter((r) => r !== null)])!;
    const onScreen = {
      x: box.x * zoom + x,
      y: box.y * zoom + y,
      width: box.width * zoom,
      height: box.height * zoom,
    };
    const { dx, dy } = panInto(onScreen, area);
    if (!dx && !dy) return;
    const inSight =
      onScreen.x >= 0 &&
      onScreen.y >= 0 &&
      onScreen.x + onScreen.width <= rect.width &&
      onScreen.y + onScreen.height <= rect.height - MARGIN.bottom;
    if (pointed.current && inSight && !useEditor.getState().editing?.isNew) return;
    const to = useUi.getState().findOpen
      ? {
          x: rect.width / 2 - (step.x + step.width / 2) * zoom,
          y: rect.height / 2 - (step.y + step.height / 2) * zoom,
        }
      : { x: x + dx, y: y + dy };
    void flow.setViewport({ ...to, zoom }, { duration: 200 });
  }, [settled, focusId, position, sizes, shown, flow, wrapper, dragging]);
}

/** At the bottom, room for a step's "+" above the quick keys as well. */
const MARGIN = { top: 72, right: 40, bottom: 96, left: 40 };
