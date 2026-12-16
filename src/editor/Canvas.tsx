import {
  Background,
  ConnectionMode,
  Controls,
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
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FlowNodeData, SheetData } from '../format';
import { applyPositions, computeLayout, preloadLayout } from '../layout/elkLayout';
import { containerRects, isContainer, updateMembership } from '../model/containers';
import { DEFAULT_SIZE, findNode } from '../model/graph';
import { getActiveSheet, useActiveSheet, useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import {
  NEW_NODE_OFFSET,
  addChildOfSelection,
  addFreeNode,
  alignSelection,
  connectNodes,
  distributeSelection,
  groupSelection,
  startEditingEdge,
  startEditingNode,
  tidyUp,
} from './commands';
import { Legend } from '../shared/Legend';
import { LabeledEdge, type LabeledFlowEdge } from './LabeledEdge';
import { ShapeNode, type ShapeFlowNode } from './ShapeNode';
import { ContainerNode, type ContainerFlowNode } from './ContainerNode';
import { resizing } from './resizeState';
import { OutlineDialog } from './OutlineDialog';
import { TypeMenu } from './TypeMenu';
import { useEditorKeyboard } from './useEditorKeyboard';
import { stepAriaLabel } from '../shared/stepLabel';

type EditorFlowNode = ShapeFlowNode | ContainerFlowNode;

/** Last render's React Flow step for each step in the file (edits make new step objects). */
const shapeCache = new WeakMap<FlowNodeData, ShapeFlowNode>();

const nodeTypes = { shape: ShapeNode, container: ContainerNode };
const edgeTypes = { labeled: LabeledEdge };
const GRID = 20;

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
  const selection = useEditor((s) => s.selection);
  const sizes = useEditor((s) => s.sizes);
  const sheets = useEditor((s) => s.doc?.file.sheets);
  const typeMenuOpen = useUi((s) => s.typeMenuOpen);
  const outlineOpen = useUi((s) => s.outlineOpen);
  const flow = useReactFlow<EditorFlowNode, LabeledFlowEdge>();
  const wrapper = useRef<HTMLDivElement>(null);
  const freeform = sheet.layoutMode === 'freeform';
  const down = sheet.layoutDirection === 'down';

  useEditorKeyboard(() => {
    // Center of the visible canvas, for adding a node with nothing selected.
    const rect = wrapper.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const p = flow.screenToFlowPosition({
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 3,
    });
    return { x: p.x - NEW_NODE_OFFSET.x, y: p.y - NEW_NODE_OFFSET.y };
  });
  useEffect(preloadLayout, []);
  useAutoLayout(sheet);
  useFitWhenAsked();
  useKeepSelectionVisible(wrapper);

  const sheetTitles = useMemo(() => new Map((sheets ?? []).map((s) => [s.id, s.title])), [sheets]);

  const nodes = useMemo((): EditorFlowNode[] => {
    const selected = new Set(selection.nodes);
    const rects = containerRects(sheet, sizes);
    return sheet.nodes.map((node): EditorFlowNode => {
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
      // Reuse last render's step when nothing about it changed, so only edited steps
      // redraw: on a sheet of hundreds of steps, typing stays quick.
      const last = shapeCache.get(node);
      if (
        last &&
        last.data.linkTitle === linkTitle &&
        last.selected === isSelected &&
        last.draggable === freeform &&
        last.measured === measured
      )
        return last;
      const shape: ShapeFlowNode = {
        id: node.id,
        type: 'shape',
        position: node.position,
        data: { node, linkTitle },
        ariaLabel: stepAriaLabel(node, { linkTitle }),
        selected: isSelected,
        draggable: freeform,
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
  }, [sheet, selection.nodes, freeform, sheetTitles, sizes]);

  const edges = useMemo((): LabeledFlowEdge[] => {
    const selected = new Set(selection.edges);
    return sheet.edges.map((edge) => ({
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
  }, [sheet.edges, selection.edges, down]);

  const dragSession = useRef(0);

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
    if (moves.length && current && !resizing.current) {
      const rects = containerRects(current, store.sizes);
      const moved = new Set(moves.map((c) => c.id));
      store.editSheet(
        (s) => {
          for (const c of moves) {
            const node = findNode(s, c.id);
            if (!node || !c.position) continue;
            const p = { x: Math.round(c.position.x), y: Math.round(c.position.y) };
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
        },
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

  return (
    <div
      className="canvas"
      ref={wrapper}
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
        onNodeDragStart={() => void dragSession.current++}
        onNodeDragStop={(_, __, dragged) => {
          const store = useEditor.getState();
          // Dropped inside a container: join it. Dropped outside its own: leave it.
          store.editSheet(
            (s) =>
              void updateMembership(
                s,
                dragged.map((n) => n.id),
                store.sizes,
              ),
            { merge: `drag:${dragSession.current}` },
          );
        }}
        onConnect={(c) => connectNodes(c.source, c.target)}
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
        connectionMode={ConnectionMode.Loose}
        // Selected groups would otherwise jump in front of their steps.
        elevateNodesOnSelect={false}
        deleteKeyCode={null}
        disableKeyboardA11y
        zoomOnDoubleClick={false}
        snapToGrid={freeform}
        snapGrid={[GRID, GRID]}
        fitView
        fitViewOptions={{ maxZoom: 1, padding: 0.2 }}
        minZoom={0.1}
        maxZoom={2.5}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={GRID} size={1} />
        <MiniMap pannable zoomable ariaLabel="Overview" />
        <Controls showInteractive={false} />
        <Panel position="top-left" className="canvas-toolbar">
          <button
            onClick={() =>
              useEditor.getState().selection.nodes.length === 1
                ? addChildOfSelection()
                : addFreeNode(centerOf(wrapper.current, flow))
            }
            title="Add a step (Tab adds a child of the selected step)"
          >
            + Step
          </button>
          <button
            onClick={() =>
              useEditor.getState().selection.nodes.length === 1
                ? addChildOfSelection('decision')
                : addFreeNode(centerOf(wrapper.current, flow), 'decision')
            }
          >
            + Decision
          </button>
          <span className="divider" />
          <button
            onClick={() => useUi.getState().set({ typeMenuOpen: true })}
            disabled={selection.nodes.length === 0}
            title="Change type (/)"
          >
            Type…
          </button>
          <button
            onClick={() => groupSelection()}
            disabled={selection.nodes.length === 0}
            title="Put the selected steps in a group (Ctrl/⌘+G)"
          >
            Group
          </button>
          <button
            onClick={() => groupSelection('lane')}
            disabled={selection.nodes.length === 0}
            title="Put the selected steps in a swimlane"
          >
            Lane
          </button>
          <span className="divider" />
          <button
            onClick={() => useUi.getState().set({ outlineOpen: true })}
            title="Type or paste an indented list to add steps"
          >
            Outline…
          </button>
          <button onClick={tidyUp} title="Lay out the whole sheet now">
            Tidy up
          </button>
        </Panel>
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
        <Panel position="top-right">
          <Legend sheet={sheet} />
        </Panel>
        {sheet.nodes.length === 0 && (
          <Panel position="top-center" className="empty-hint">
            Press <kbd>Enter</kbd> or double-click to add the first step.
          </Panel>
        )}
        {typeMenuOpen && (
          <Panel position="top-center">
            <TypeMenu />
          </Panel>
        )}
      </ReactFlow>
      {outlineOpen && <OutlineDialog origin={() => centerOf(wrapper.current, flow)} />}
    </div>
  );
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
      const anchor = store.layoutAnchor;
      store.setLayoutRunning(true);
      store.layoutDone();
      // Lay out the sheet as it is now: the timer may have waited out a few keystrokes.
      const current = getActiveSheet() ?? sheet;
      computeLayout(current, useEditor.getState().sizes, anchor)
        .then((positions) => {
          useEditor
            .getState()
            .editSheet((s) => void applyPositions(s, positions), { history: false });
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

/** Fit the sheet in view once a requested layout has landed. */
function useFitWhenAsked() {
  const flow = useReactFlow();
  const ready = useEditor((s) => s.fitPending && !s.layoutPending && !s.layoutRunning);
  useEffect(() => {
    if (!ready) return;
    useEditor.getState().fitDone();
    requestAnimationFrame(() => void flow.fitView({ maxZoom: 1, padding: 0.2, duration: 200 }));
  }, [ready, flow]);
}

/** Pan so the selected or edited node is on screen, e.g. after Tab adds one below the fold. */
function useKeepSelectionVisible(wrapper: React.RefObject<HTMLDivElement | null>) {
  const flow = useReactFlow();
  const focusId = useEditor((s) => (s.selection.nodes.length === 1 ? s.selection.nodes[0] : null));
  const sizes = useEditor((s) => s.sizes);

  useEffect(() => {
    if (!focusId || !wrapper.current) return;
    const node = flow.getInternalNode(focusId);
    const size = sizes[focusId];
    if (!node || !size) return;
    const { x, y, zoom } = flow.getViewport();
    const rect = wrapper.current.getBoundingClientRect();
    const p = node.internals.positionAbsolute;
    const left = p.x * zoom + x;
    const top = p.y * zoom + y;
    const margin = 64; // leaves room for the toolbar in the top-left corner
    const visible =
      left >= margin &&
      top >= margin &&
      left + size.width * zoom <= rect.width - margin &&
      top + size.height * zoom <= rect.height - margin;
    if (!visible) {
      void flow.setCenter(p.x + size.width / 2, p.y + size.height / 2, { zoom, duration: 200 });
    }
  }, [focusId, sizes, flow, wrapper]);
}
