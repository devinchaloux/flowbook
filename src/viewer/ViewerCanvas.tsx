import {
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeChangeset,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { FlowEdgeData, FlowNodeData, SheetData } from '../format';
import { computeLayout, type Positions } from '../layout/elkLayout';
import { DEFAULT_SIZE, type Sizes } from '../model/graph';
import { computeVisibility, hasChildren, routeTo, searchSheet } from '../model/visibility';
import { dashFor, edgeGeometry } from '../shared/edgeGeometry';
import { ShapeView } from '../shared/ShapeView';
import { useCollapsed, useViewer } from './viewerStore';

type ViewNodeData = {
  node: FlowNodeData;
  linkTitle?: string;
  /** Steps hidden under this one, or null if it has nothing under it. */
  hidden: number | null;
  collapsed: boolean;
  dim: boolean;
  match: boolean;
};
type ViewFlowNode = Node<ViewNodeData, 'view'>;
type ViewEdgeData = { edge: FlowEdgeData; dim: boolean; route: boolean };
type ViewFlowEdge = Edge<ViewEdgeData, 'view'>;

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
    <ShapeView node={node} linkTitle={data.linkTitle} className={classes}>
      <Handle type="target" position={Position.Top} id="t" isConnectable={false} />
      <Handle type="target" position={Position.Left} id="l" isConnectable={false} />
      <Handle type="source" position={Position.Bottom} id="b" isConnectable={false} />
      <Handle type="source" position={Position.Right} id="r" isConnectable={false} />
      {hidden !== null && (
        <button
          className={`branch-toggle nodrag${collapsed ? ' closed' : ''}`}
          aria-expanded={!collapsed}
          aria-label={
            collapsed
              ? `Show ${hidden} more step${hidden === 1 ? '' : 's'} under ${node.label}`
              : `Hide the steps under ${node.label}`
          }
          title={collapsed ? 'Show what comes next' : 'Hide what comes next'}
          onClick={(e) => {
            e.stopPropagation();
            toggle(node.id);
          }}
        >
          {collapsed ? `+${hidden}` : '−'}
        </button>
      )}
    </ShapeView>
  );
});

const ViewEdge = memo(function ViewEdge(props: EdgeProps<ViewFlowEdge>) {
  const { id, data, markerEnd } = props;
  const edge = data?.edge;
  const { path, labelX, labelY } = edgeGeometry(props, edge);
  const state = data?.route ? ' route' : data?.dim ? ' dim' : '';
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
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

const nodeTypes = { view: ViewNode };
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
  const [sizes, setSizes] = useState<Sizes>({});
  const down = sheet.layoutDirection === 'down';

  const { visible, hiddenBy } = useMemo(
    () => computeVisibility(sheet, collapsed),
    [sheet, collapsed],
  );
  const positions = useLayoutPositions(sheet, visible, sizes);
  // Fit once real sizes are known; before that, steps have a placeholder size.
  const ready = positions !== null && [...visible].every((id) => sizes[id]);
  useFitOnOpen(ready);
  useFocusSelected(ready);

  const route = useMemo(() => (selected ? routeTo(sheet, selected) : null), [sheet, selected]);
  const matches = useMemo(() => new Set(searchSheet(sheet, query)), [sheet, query]);

  const nodes = useMemo(
    (): ViewFlowNode[] =>
      sheet.nodes
        .filter((n) => visible.has(n.id))
        .map((node) => ({
          id: node.id,
          type: 'view',
          position: positions?.[node.id] ?? node.position,
          data: {
            node,
            linkTitle: node.linkToSheetId ? sheetTitles.get(node.linkToSheetId) : undefined,
            hidden: hasChildren(sheet, node.id) ? (hiddenBy.get(node.id) ?? 0) : null,
            collapsed: collapsed.has(node.id),
            dim: !!route && !route.nodes.has(node.id),
            match: matches.has(node.id),
          },
          selected: node.id === selected,
          measured: sizes[node.id],
          initialWidth: DEFAULT_SIZE.width,
          initialHeight: DEFAULT_SIZE.height,
        })),
    [sheet, visible, positions, sheetTitles, hiddenBy, collapsed, route, matches, selected, sizes],
  );

  const edges = useMemo(
    (): ViewFlowEdge[] =>
      sheet.edges
        .filter((e) => visible.has(e.source) && visible.has(e.target) && !collapsed.has(e.source))
        .map((edge) => ({
          id: edge.id,
          type: 'view',
          source: edge.source,
          target: edge.target,
          sourceHandle: down ? 'b' : 'r',
          targetHandle: down ? 't' : 'l',
          data: {
            edge,
            route: !!route?.edges.has(edge.id),
            dim: !!route && !route.edges.has(edge.id),
          },
          markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18 },
          focusable: false,
        })),
    [sheet.edges, visible, collapsed, down, route],
  );

  function onNodesChange(changes: NodeChangeset<ViewFlowNode>) {
    const next: Sizes = {};
    for (const c of changes.getByType('dimensions')) if (c.dimensions) next[c.id] = c.dimensions;
    if (Object.keys(next).length) setSizes((s) => ({ ...s, ...next }));
  }

  return (
    <div className={`viewer-canvas${positions ? '' : ' laying-out'}`}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onNodeClick={(_, node) => select(node.id === selected ? null : node.id)}
        onPaneClick={() => select(null)}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        edgesFocusable={false}
        deleteKeyCode={null}
        selectionKeyCode={null}
        multiSelectionKeyCode={null}
        zoomOnDoubleClick={false}
        minZoom={0.1}
        maxZoom={2}
        onlyRenderVisibleElements={sheet.nodes.length > 300}
        proOptions={{ hideAttribution: true }}
        aria-label={`Diagram: ${sheet.title}`}
      >
        <MiniMap pannable zoomable ariaLabel="Overview" />
        <Controls showInteractive={false} />
      </ReactFlow>
      {sheet.nodes.length === 0 && <p className="empty-hint">This sheet has no steps yet.</p>}
    </div>
  );
}

/**
 * Where steps go. With everything open, a sheet appears exactly as its author left it. Once
 * a Tidy sheet has branches closed, ELK lays out what's left so there are no gaps, keeping
 * the step that was just opened or closed in place. Null while the first layout runs.
 */
function useLayoutPositions(
  sheet: SheetData,
  visible: Set<string>,
  sizes: Sizes,
): Positions | null {
  const toggled = useViewer((s) => s.toggled);
  const [laidOut, setLaidOut] = useState<{ key: string; positions: Positions } | null>(null);
  const tidy = sheet.layoutMode === 'tidy';
  const everything = visible.size === sheet.nodes.length;
  // Before anything was re-laid-out, everything-open uses the saved positions.
  const useSaved = !tidy || (everything && !laidOut);
  const key = [...visible].sort().join(',');
  const measured = [...visible].every((id) => sizes[id]);

  useEffect(() => {
    if (useSaved || !measured || laidOut?.key === key) return;
    let cancelled = false;
    const nodes = sheet.nodes
      .filter((n) => visible.has(n.id))
      .map((n) => ({ ...n, position: laidOut?.positions[n.id] ?? n.position }));
    const edges = sheet.edges.filter((e) => visible.has(e.source) && visible.has(e.target));
    void computeLayout({ ...sheet, nodes, edges }, sizes, toggled).then((positions) => {
      if (!cancelled) setLaidOut({ key, positions });
    });
    return () => {
      cancelled = true;
    };
  }, [useSaved, measured, key, laidOut, sheet, visible, sizes, toggled]);

  let positions: Positions | null;
  if (useSaved) positions = Object.fromEntries(sheet.nodes.map((n) => [n.id, n.position]));
  else if (laidOut?.key === key) positions = laidOut.positions;
  else if (laidOut) {
    // Newly shown steps appear next to the step that revealed them until the layout lands.
    const at = (toggled && laidOut.positions[toggled]) || undefined;
    positions = Object.fromEntries(
      sheet.nodes.map((n) => [n.id, laidOut.positions[n.id] ?? at ?? n.position]),
    );
  } else positions = null;
  return positions;
}

function useFitOnOpen(ready: boolean) {
  const flow = useReactFlow();
  const done = useRef(false);
  useEffect(() => {
    if (!ready || done.current) return;
    done.current = true;
    requestAnimationFrame(() => void flow.fitView({ padding: 0.15, maxZoom: 1 }));
  }, [ready, flow]);
}

/** Center on the selected step when search or a link asks for it. */
function useFocusSelected(ready: boolean) {
  const flow = useReactFlow();
  const tick = useViewer((s) => s.focusTick);
  const selected = useViewer((s) => s.selected);
  const last = useRef(tick);
  useEffect(() => {
    if (!ready || tick === last.current || !selected) return;
    const node = flow.getInternalNode(selected);
    if (!node?.measured.width) return; // not placed yet: try again on the next render
    last.current = tick;
    const { x, y } = node.internals.positionAbsolute;
    void flow.setCenter(x + node.measured.width / 2, y + (node.measured.height ?? 0) / 2, {
      zoom: Math.max(flow.getZoom(), 0.8),
      duration: 300,
    });
  });
}
