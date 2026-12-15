import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  getSmoothStepPath,
  getStraightPath,
  Position,
  type Edge,
  type EdgeProps,
} from '@xyflow/react';
import { memo } from 'react';
import type { FlowEdgeData } from '../format';
import { useEditor } from '../store/editorStore';
import { startEditingEdge } from './commands';
import { LabelEditor } from './LabelEditor';

export type LabeledEdgeData = { edge: FlowEdgeData };
export type LabeledFlowEdge = Edge<LabeledEdgeData, 'labeled'>;

const dash = { solid: undefined, dashed: '8 6', dotted: '2 5' } as const;

export const LabeledEdge = memo(function LabeledEdge(props: EdgeProps<LabeledFlowEdge>) {
  const { id, data, selected, markerEnd } = props;
  const editing = useEditor((s) => s.editing?.kind === 'edge' && s.editing.id === id);
  const edge = data?.edge;
  const shape = edge?.style?.shape ?? 'orthogonal';
  const params = {
    sourceX: props.sourceX,
    sourceY: props.sourceY,
    targetX: props.targetX,
    targetY: props.targetY,
    sourcePosition: props.sourcePosition,
    targetPosition: props.targetPosition,
  };
  const [path, midX, midY] =
    shape === 'straight'
      ? getStraightPath(params)
      : shape === 'curved'
        ? getBezierPath(params)
        : getSmoothStepPath({ ...params, borderRadius: 8, offset: 16 });
  // On right-angle connectors, branches share their first segment, so labels at the midpoint
  // pile up. Put them on the last segment, just before the step they lead to.
  const nearTarget = shape === 'orthogonal';
  const vertical = props.targetPosition === Position.Top;
  const labelX = nearTarget ? (vertical ? props.targetX : props.targetX - 44) : midX;
  const labelY = nearTarget ? (vertical ? props.targetY - 26 : props.targetY) : midY;

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        className={selected ? 'edge-path selected' : 'edge-path'}
        style={{ strokeDasharray: dash[edge?.style?.line ?? 'solid'] }}
        interactionWidth={16}
      />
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
