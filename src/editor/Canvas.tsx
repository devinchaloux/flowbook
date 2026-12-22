import {
  Background,
  ConnectionMode,
  MarkerType,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type EdgeChangeset,
  type NodeChangeset,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { LayoutTemplate, ListTree, Zap } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FlowNodeData, SheetData } from '../format';
import { applyPositions, computeLayout, preloadLayout, type Positions } from '../layout/elkLayout';
import { collapsibleSteps, positionsOf } from '../model/branches';
import { containerRects, isContainer, updateMembership } from '../model/containers';
import { DEFAULT_SIZE, childrenOf, findNode } from '../model/graph';
import type { Guide } from '../model/guides';
import {
  getActiveSheet,
  getShownSheet,
  historyMoveCount,
  useActiveSheet,
  useEditor,
  useShownSheet,
} from '../store/editorStore';
import { showsMinimap, useUi } from '../store/uiStore';
import { setCanvasHandle } from './canvasHandle';
import {
  NEW_NODE_OFFSET,
  addFreeNode,
  alignSelection,
  connectNodes,
  dropInTidy,
  movingBranches,
  reconnect,
  distributeSelection,
  startEditingEdge,
  startEditingNode,
} from './commands';
import { Legend } from '../shared/Legend';
import { LabeledEdge, type LabeledFlowEdge } from './LabeledEdge';
import { ShapeNode, type ShapeFlowNode } from './ShapeNode';
import { ContainerNode, type ContainerFlowNode } from './ContainerNode';
import { resizing } from './resizeState';
import { OutlineDialog } from './OutlineDialog';
import { DeletionNotice } from './DeletionNotice';
import { FindBar } from './FindBar';
import { AlignmentGuides } from './AlignmentGuides';
import { snapDrag } from './snapDrag';
import { StepToolbar } from './SelectionToolbar';
import { TypeMenu } from './TypeMenu';
import { useEditorKeyboard } from './useEditorKeyboard';
import { stepAriaLabel } from '../shared/stepLabel';
import { useCanvasZoom, type CanvasZoom } from '../shared/useCanvasZoom';
import { ZoomControl } from '../shared/ZoomControl';
import { boundsOf, panInto, type Insets } from '../shared/viewport';
import { CanvasContextMenu } from './ContextMenu';

type EditorFlowNode = ShapeFlowNode | ContainerFlowNode;

/** Last render's React Flow step for each step in the file (edits make new step objects). */
const shapeCache = new WeakMap<FlowNodeData, ShapeFlowNode>();

const nodeTypes = { shape: ShapeNode, container: ContainerNode };
const edgeTypes = { labeled: LabeledEdge };
const GRID = 20;
/** Keeps fitted diagrams clear of the toolbar along the top and the zoom bar at the bottom. */
const INSETS: Insets = { top: 72, right: 40, bottom: 64, left: 40 };

/** Keys that add a clicked step to the selection. */
const MULTI_SELECT_KEYS = ['Shift', 'Meta', 'Control'];

export function Canvas() {
  const sheet = useActiveSheet();
  if (!sheet) return null;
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
  const typeMenuOpen = useUi((s) => s.typeMenuOpen);
  const outlineOpen = useUi((s) => s.outlineOpen);
  const findOpen = useUi((s) => s.findOpen);
  const minimap = useUi((s) => s.minimap);
  const showLegend = useUi((s) => s.editorLegend);
  const contextMenu = useUi((s) => s.contextMenu);
  const editing = useEditor((s) => s.editing !== null);
  const flow = useReactFlow<EditorFlowNode, LabeledFlowEdge>();
  const wrapper = useRef<HTMLDivElement>(null);
  const freeform = sheet.layoutMode === 'freeform';
  const down = sheet.layoutDirection === 'down';

  const zoom = useCanvasZoom(INSETS, sheet.layoutDirection);
  // Center of the visible canvas, for adding a node with nothing selected.
  const center = useCallback(() => centerOf(wrapper.current, flow), [flow]);
  useEditorKeyboard(zoom, center);
  // The app bar's menus zoom and add steps through this.
  useEffect(() => {
    setCanvasHandle({ zoom, center });
    return () => setCanvasHandle(null);
  }, [zoom, center]);
  useEffect(preloadLayout, []);
  useAutoLayout(sheet);
  const onMoveStart = useOpenView(sheet, zoom);
  useFitWhenAsked(zoom);
  useKeepSelectionVisible(wrapper, shown.sheet);

  const sheetTitles = useMemo(() => new Map((sheets ?? []).map((s) => [s.id, s.title])), [sheets]);

  const nodes = useMemo((): EditorFlowNode[] => {
    const selected = new Set(selection.nodes);
    const rects = containerRects(shown.sheet, sizes);
    const branches = collapsibleSteps(sheet);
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
          draggable: freeform,
          ariaLabel: stepAriaLabel(node),
        };
      }
      const linkTitle = node.linkToSheetId ? sheetTitles.get(node.linkToSheetId) : undefined;
      const isSelected = selected.has(node.id);
      const measured = sizes[node.id];
      const hidden = shown.hiddenBy.get(node.id) ?? (branches.has(node.id) ? 0 : undefined);
      // Reuse last render's step when nothing about it changed, so only edited steps
      // redraw: on a sheet of hundreds of steps, typing stays quick.
      const last = shapeCache.get(node);
      if (
        last &&
        last.data.linkTitle === linkTitle &&
        last.data.hidden === hidden &&
        last.selected === isSelected &&
        last.measured === measured
      )
        return last;
      const shape: ShapeFlowNode = {
        id: node.id,
        type: 'shape',
        position: node.position,
        data: { node, linkTitle, hidden },
        ariaLabel: stepAriaLabel(node, { linkTitle, hidden }),
        selected: isSelected,
        // Steps drag in both layouts: in Tidy, a drop moves or reorders them (dropInTidy).
        draggable: true,
        // Without its measured size, React Flow hides a node until it re-measures it,
        // which happens on every edit and swallows keystrokes in the label editor.
        measured,
        // A starting size makes a new node visible (and its label editor focusable) at once.
        initialWidth: DEFAULT_SIZE.width,
        initialHeight: DEFAULT_SIZE.height,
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

  const edges = useMemo((): LabeledFlowEdge[] => {
    const selected = new Set(selection.edges);
    return shown.sheet.edges.map((edge) => ({
      id: edge.id,
      type: 'labeled',
      source: edge.source,
      target: edge.target,
      sourceHandle: down ? 'b' : 'r',
      targetHandle: down ? 't' : 'l',
      data: { edge },
      selected: selected.has(edge.id),
      markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18 },
    }));
  }, [shown.sheet.edges, selection.edges, down]);

  const dragSession = useRef(0);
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
      const next = positionsOf(getShownSheet()!.sheet);
      for (const c of moves) next[c.id] = { ...next[c.id], ...c.position! };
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
      className="canvas"
      ref={wrapper}
      // One Tab stop for the canvas: the building keys work while it (or a step) has focus.
      tabIndex={0}
      role="region"
      aria-label="Canvas"
      data-layout={laying ? 'busy' : 'idle'}
      onDoubleClick={(e) => {
        if (!(e.target as HTMLElement).classList.contains('react-flow__pane')) return;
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
        onNodeDragStart={() => void dragSession.current++}
        onNodeDrag={(event, node, dragged) => {
          if (freeform) return;
          showDropTarget(dragged.length === 1 ? dropTargetOf(event, node.id) : null);
        }}
        onNodeDragStop={(event, node, dragged) => {
          setGuides([]);
          const store = useEditor.getState();
          const merge = `drag:${dragSession.current}`;
          // Dropped inside a container: join it. Dropped outside its own: leave it.
          const drawn = getShownSheet()?.sheet;
          store.editSheet(
            (s) =>
              void updateMembership(
                s,
                dragged.map((n) => n.id),
                store.sizes,
                // On Freeform sheets, places on screen are the sheet's own.
                freeform ? s : drawn,
              ),
            { merge },
          );
          if (freeform) return;
          showDropTarget(null);
          if (dragged.length === 1 && node.type === 'shape') {
            dropInTidy(node.id, dropTargetOf(event, node.id), merge);
          } else {
            // Several steps or a group: Tidy puts them back where they belong.
            store.requestLayout(node.id);
          }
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
        // Scrolling moves around; Ctrl/⌘+scroll and pinching zoom. Dragging on empty space
        // selects; Space+drag or the middle button pans.
        panOnScroll
        zoomOnScroll={false}
        zoomOnPinch
        selectionOnDrag
        panOnDrag={[1]}
        // A plain drag already draws a selection box, so Shift is free to add to the
        // selection, like Ctrl/⌘.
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
        {minimapShown && <MiniMap pannable zoomable ariaLabel="Overview" position="bottom-left" />}
        <ZoomControl zoom={zoom} />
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
            <p>
              Press <kbd>Enter</kbd> or double-click to add the first step.
            </p>
            <div className="actions">
              <button onClick={() => addFreeNode(center(), 'hubspot.trigger')}>
                <Zap size={15} aria-hidden />
                Start with a trigger
              </button>
              <button onClick={() => useUi.getState().set({ outlineOpen: true })}>
                <ListTree size={15} aria-hidden />
                Paste a list…
              </button>
              <button onClick={() => useUi.getState().set({ templatesOpen: 'sheet' })}>
                <LayoutTemplate size={15} aria-hidden />
                Use a template…
              </button>
            </div>
          </Panel>
        )}
        {sheet.nodes.length === 1 && !editing && (
          <Panel position="bottom-center" className="build-hint">
            <kbd>Enter</kbd> adds the next step
            <span aria-hidden>·</span>
            <kbd>Tab</kbd> adds a branch
            <span aria-hidden>·</span>
            <kbd>?</kbd> shows every shortcut
          </Panel>
        )}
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

/** The step under the pointer during a drag, other than the one being dragged. */
function dropTargetOf(event: MouseEvent | TouchEvent, dragged: string): string | null {
  const point = 'changedTouches' in event ? event.changedTouches[0]! : event;
  for (const el of document.elementsFromPoint(point.clientX, point.clientY)) {
    const step = el.closest<HTMLElement>('.react-flow__node-shape');
    if (step && step.dataset.id !== dragged) return step.dataset.id ?? null;
  }
  return null;
}

/** Outline the step a dragged step would be dropped onto. */
function showDropTarget(id: string | null) {
  for (const el of document.querySelectorAll('.react-flow__node.drop-target'))
    if (el instanceof HTMLElement && el.dataset.id !== id) el.classList.remove('drop-target');
  if (id)
    document
      .querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"]`)
      ?.classList.add('drop-target');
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

/** Sheets this big wait for a pause in typing before laying out again. */
const LARGE_SHEET = 150;
const TYPING_PAUSE_MS = 400;

/** Runs ELK when the store asks for a layout and every node has been measured. */
function useAutoLayout(sheet: SheetData) {
  const pending = useEditor((s) => s.layoutPending);
  const sizes = useEditor((s) => s.sizes);
  const typing = useEditor((s) => s.editing !== null);
  const running = useRef(false);
  // Bumped after each run, so edits made while ELK was busy get their own pass.
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!pending || running.current) return;
    // Wait for new steps to be measured. Containers take their size from their steps.
    if (!sheet.nodes.every((n) => sizes[n.id] || isContainer(n))) return;
    const run = () => {
      running.current = true;
      const store = useEditor.getState();
      // Keep the step being worked on still: the one asked for, else the one being edited or
      // selected, so a rename or a type change doesn't slide the tree sideways.
      const anchor =
        store.layoutAnchor ??
        (store.editing?.kind === 'node' ? store.editing.id : null) ??
        (store.selection.nodes.length === 1 ? store.selection.nodes[0]! : null);
      store.setLayoutRunning(true);
      store.layoutDone();
      // Lay out the sheet as it is now: the timer may have waited out a few keystrokes.
      const current = getActiveSheet() ?? sheet;
      const shown = getShownSheet()!;
      const tidy = current.layoutMode === 'tidy';
      const draw = (placed: Positions | null) => useEditor.getState().setPlaced(current.id, placed);
      const moves = historyMoveCount();
      Promise.all([
        // Opening or closing a branch doesn't change the sheet's own layout.
        store.layoutViewOnly
          ? positionsOf(current)
          : computeLayout(current, useEditor.getState().sizes, anchor),
        tidy && shown.partial
          ? computeLayout(shown.sheet, useEditor.getState().sizes, anchor)
          : null,
      ])
        .then(async ([own, drawn]): Promise<unknown> => {
          // Undo or redo while ELK worked: the sheet it laid out is gone.
          if (historyMoveCount() !== moves) return;
          if (drawn) {
            if (!store.layoutViewOnly) applyLayout(own);
            return glideTo(drawn, moves, draw);
          }
          const placed = useEditor.getState().branches[current.id]?.placed;
          if (!tidy || !placed) return glideTo(own, moves, applyLayout);
          // Everything is open again: the sheet's own layout takes over, moved to where the
          // anchor is on screen so the view doesn't jump.
          const target = lineUp(own, shown.sheet, anchor);
          const landed = await glideTo(target, moves, draw);
          // Unless another branch or sheet was picked on the way.
          if (!landed || getActiveSheet()?.id !== current.id || getShownSheet()?.partial) return;
          applyLayout(target);
          draw(null);
        })
        .catch((e: unknown) => useEditor.getState().note(`Layout failed: ${String(e)}`, 'error'))
        .finally(() => {
          running.current = false;
          useEditor.getState().setLayoutRunning(false);
          setTick((t) => t + 1);
        });
    };
    // Small sheets reflow with every keystroke; big ones wait until typing pauses.
    if (!typing || sheet.nodes.length < LARGE_SHEET) return run();
    const timer = setTimeout(run, TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [pending, sizes, sheet, tick, typing]);
}

/** How long steps take to glide to their new places after a layout. */
const GLIDE_MS = 180;

/** Move a layout as a whole so the anchor (or else the first step) is where it's drawn now. */
function lineUp(positions: Positions, drawn: SheetData, anchorId: string | null): Positions {
  const anchor =
    drawn.nodes.find((n) => n.id === anchorId) ?? drawn.nodes.find((n) => !isContainer(n));
  const to = anchor && positions[anchor.id];
  if (!to) return positions;
  const dx = anchor.position.x - to.x;
  const dy = anchor.position.y - to.y;
  return Object.fromEntries(
    Object.entries(positions).map(([id, p]) => [id, { ...p, x: p.x + dx, y: p.y + dy }]),
  );
}

const applyLayout = (positions: Positions) =>
  useEditor.getState().editSheet((s) => void applyPositions(s, positions), { history: false });

/**
 * Move the steps to their laid-out places, with `move` putting them there. Steps that shift to make room glide there
 * instead of snapping, so you can follow where they went; connectors follow along. Not
 * while typing a label (layout runs on every keystroke then), on big sheets, or when the
 * computer asks for less motion. Resolves to false if an undo or redo cut it short.
 */
function glideTo(
  positions: Positions,
  moves: number,
  move: (positions: Positions) => void,
): Promise<boolean> {
  const sheet = getShownSheet()?.sheet;
  const still =
    !sheet ||
    sheet.nodes.length >= LARGE_SHEET ||
    useEditor.getState().editing !== null ||
    matchMedia('(prefers-reduced-motion: reduce)').matches;
  const from = new Map(sheet?.nodes.map((n) => [n.id, n.position]));
  const far = Object.entries(positions).some(([id, p]) => {
    const was = from.get(id);
    return was && Math.hypot(p.x - was.x, p.y - was.y) > 2;
  });
  if (still || !far) {
    move(positions);
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const start = performance.now();
    const frame = (now: number) => {
      // Undo or redo mid-glide: that sheet is gone.
      if (historyMoveCount() !== moves) return resolve(false);
      const t = Math.min(1, (now - start) / GLIDE_MS);
      if (t >= 1) {
        move(positions);
        return resolve(true);
      }
      const ease = 1 - (1 - t) ** 3;
      const step: Positions = {};
      for (const [id, p] of Object.entries(positions)) {
        const was = from.get(id);
        // New steps appear in place; containers in the sheet take their final size at the end.
        step[id] = was
          ? { x: was.x + (p.x - was.x) * ease, y: was.y + (p.y - was.y) * ease }
          : { x: p.x, y: p.y };
      }
      move(step);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

/** After opening, how long a late layout (e.g. once web fonts load) may still reset the view. */
const OPEN_SETTLE_MS = 3000;

/**
 * Show the sheet readably once its steps are measured and laid out, when it first opens.
 * Steps can still change size just after (when web fonts arrive) and be laid out again:
 * until the person moves the view, picks a step, collapses a branch
 * or edits, that shows the sheet readably again too.
 * Returns the handler for React Flow's onMoveStart.
 */
function useOpenView(sheet: SheetData, zoom: CanvasZoom) {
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
    // A frame later, so React Flow has the measured sizes too.
    requestAnimationFrame(() => zoom.readable());
  }, [settled, measured, sheet, sizes, zoom]);
  return (event: MouseEvent | TouchEvent | null) => {
    if (event) moved.current = true;
  };
}

/** Show the sheet readably again once a requested layout (Tidy up, a template) has landed. */
function useFitWhenAsked(zoom: CanvasZoom) {
  const ready = useEditor((s) => s.fitPending && !s.layoutPending && !s.layoutRunning);
  useEffect(() => {
    if (!ready) return;
    useEditor.getState().fitDone();
    requestAnimationFrame(() => zoom.readable(200));
  }, [ready, zoom]);
}

/**
 * Pan just enough to bring the selected or edited step on screen, e.g. after Enter adds one
 * below the fold. Waits for layout to land, so it never chases a step's first, rough
 * position, and leaves the view alone while the step is already in sight. A match from Find
 * that is out of sight goes to the middle of the view instead, with its neighbors around it.
 */
function useKeepSelectionVisible(
  wrapper: React.RefObject<HTMLDivElement | null>,
  shown: SheetData,
) {
  const flow = useReactFlow();
  const focusId = useEditor((s) => (s.selection.nodes.length === 1 ? s.selection.nodes[0] : null));
  const sizes = useEditor((s) => s.sizes);
  const settled = useEditor((s) => !s.layoutPending && !s.layoutRunning);
  const at = focusId ? findNode(shown, focusId)?.position : undefined;
  const position = at ? `${at.x},${at.y}` : null;

  useEffect(() => {
    if (!settled || !focusId || !position || !wrapper.current) return;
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
    const { dx, dy } = panInto(
      {
        x: box.x * zoom + x,
        y: box.y * zoom + y,
        width: box.width * zoom,
        height: box.height * zoom,
      },
      area,
    );
    if (!dx && !dy) return;
    const to = useUi.getState().findOpen
      ? {
          x: rect.width / 2 - (step.x + step.width / 2) * zoom,
          y: rect.height / 2 - (step.y + step.height / 2) * zoom,
        }
      : { x: x + dx, y: y + dy };
    void flow.setViewport({ ...to, zoom }, { duration: 200 });
  }, [settled, focusId, position, sizes, shown, flow, wrapper]);
}

const MARGIN = { top: 72, right: 40, bottom: 64, left: 40 };
