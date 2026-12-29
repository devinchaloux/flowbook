import { BaseEdge, EdgeLabelRenderer, type Edge, type EdgeProps } from '@xyflow/react';
import { memo } from 'react';
import type { FlowEdgeData } from '../format';
import type { EdgeRoute } from '../layout/edgeRoutes';
import { useEditor } from '../store/editorStore';
import { startEditingEdge } from './commands';
import { dashFor, edgeGeometry } from '../shared/edgeGeometry';
import { LabelEditor } from './LabelEditor';
import { ConnectorToolbar } from './SelectionToolbar';

export type LabeledEdgeData = { edge: FlowEdgeData; way?: EdgeRoute };
export type LabeledFlowEdge = Edge<LabeledEdgeData, 'labeled'>;

export const LabeledEdge = memo(function LabeledEdge(props: EdgeProps<LabeledFlowEdge>) {
  const { id, data, selected, markerStart, markerEnd } = props;
  const editing = useEditor((s) => s.editing?.kind === 'edge' && s.editing.id === id);
  const edge = data?.edge;
  const { path, labelX, labelY } = edgeGeometry(props, edge, data?.way);

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerStart={markerStart}
        markerEnd={markerEnd}
        className={selected ? 'edge-path selected' : 'edge-path'}
        style={{ strokeDasharray: dashFor[edge?.style?.line ?? 'solid'] }}
        interactionWidth={16}
      />
      {selected && edge && <ConnectorToolbar edge={edge} x={labelX} y={labelY} />}
      {(edge?.label || editing) && (
        <EdgeLabelRenderer>
          <div
            className={`edge-label nodrag nopan${selected ? ' selected' : ''}`}
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            data-testid="edge-label"
            onDoubleClick={(e) => {
              e.stopPropagation();
              startEditingEdge(id);
            }}
          >
            {editing ? (
              <LabelEditor kind="edge" id={id} value={edge?.label ?? ''} placeholder="Label" />
            ) : (
              edge?.label
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});
