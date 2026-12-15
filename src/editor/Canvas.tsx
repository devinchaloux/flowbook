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
import type { SheetData } from '../format';
import { applyPositions, computeLayout } from '../layout/elkLayout';
import { DEFAULT_SIZE, findNode } from '../model/graph';
import { useActiveSheet, useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import {
  NEW_NODE_OFFSET,
  addChildOfSelection,
  addFreeNode,
  alignSelection,
  connectNodes,
  distributeSelection,
  startEditingEdge,
  startEditingNode,
  tidyUp,
} from './commands';
import { LabeledEdge, type LabeledFlowEdge } from './LabeledEdge';
import { ShapeNode, type ShapeFlowNode } from './ShapeNode';
import { TypeMenu } from './TypeMenu';
import { useEditorKeyboard } from './useEditorKeyboard';

const nodeTypes = { shape: ShapeNode };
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
  const flow = useReactFlow<ShapeFlowNode, LabeledFlowEdge>();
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
  useAutoLayout(sheet);
  useKeepSelectionVisible(wrapper);

  const sheetTitles = useMemo(() => new Map((sheets ?? []).map((s) => [s.id, s.title])), [sheets]);

  const nodes = useMemo((): ShapeFlowNode[] => {
    const selected = new Set(selection.nodes);
    return sheet.nodes.map((node) => ({
      id: node.id,
      type: 'shape',
      position: node.position,
      data: {
        node,
        linkTitle: node.linkToSheetId ? sheetTitles.get(node.linkToSheetId) : undefined,
      },
      selected: selected.has(node.id),
      draggable: freeform,
      // Without its measured size, React Flow hides a node until it re-measures it,
      // which happens on every edit and swallows keystrokes in the label editor.
      measured: sizes[node.id],
      // A starting size makes a new node visible (and its label editor focusable) at once.
      initialWidth: DEFAULT_SIZE.width,
      initialHeight: DEFAULT_SIZE.height,
    }));
  }, [sheet.nodes, selection.nodes, freeform, sheetTitles, sizes]);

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

  function onNodesChange(changes: NodeChangeset<ShapeFlowNode>) {
    const store = useEditor.getState();
    const sizes: Record<string, { width: number; height: number }> = {};
    for (const c of changes.getByType('dimensions')) {
      if (c.dimensions) sizes[c.id] = c.dimensions;
    }
    if (Object.keys(sizes).length) store.setSizes(sizes);

    const moves = changes.getByType('position').filter((c) => c.position);
    if (moves.length) {
      store.editSheet(
        (s) => {
          for (const c of moves) {
            const node = findNode(s, c.id);
            if (node && c.position)
              node.position = { x: Math.round(c.position.x), y: Math.round(c.position.y) };
          }
        },
        { merge: `drag:${dragSession.current}` },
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

  return (
    <div
      className="canvas"
      ref={wrapper}
      onDoubleClick={(e) => {
        if (!(e.target as HTMLElement).classList.contains('react-flow__pane')) return;
        const p = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
        addFreeNode({ x: p.x - NEW_NODE_OFFSET.x, y: p.y - NEW_NODE_OFFSET.y });
      }}
    >
      <ReactFlow<ShapeFlowNode, LabeledFlowEdge>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeDragStart={() => void dragSession.current++}
        onConnect={(c) => connectNodes(c.source, c.target)}
        onNodeDoubleClick={(_, node) => startEditingNode(node.id)}
        onEdgeDoubleClick={(_, edge) => startEditingEdge(edge.id)}
        onPaneClick={() => useEditor.getState().select({ nodes: [], edges: [] })}
        connectionMode={ConnectionMode.Loose}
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

/** Runs ELK when the store asks for a layout and every node has been measured. */
function useAutoLayout(sheet: SheetData) {
  const pending = useEditor((s) => s.layoutPending);
  const sizes = useEditor((s) => s.sizes);
  const running = useRef(false);
  // Bumped after each run, so edits made while ELK was busy get their own pass.
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!pending || running.current) return;
    if (!sheet.nodes.every((n) => sizes[n.id])) return; // wait for new nodes to be measured
    running.current = true;
    const store = useEditor.getState();
    const anchor = store.layoutAnchor;
    store.setLayoutRunning(true);
    store.layoutDone();
    computeLayout(sheet, sizes, anchor)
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
  }, [pending, sizes, sheet, tick]);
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
