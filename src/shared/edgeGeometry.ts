import {
  getBezierPath,
  getSmoothStepPath,
  getStraightPath,
  Position,
  type EdgeProps,
} from '@xyflow/react';
import type { FlowEdgeData } from '../format';

export const dashFor = { solid: undefined, dashed: '8 6', dotted: '2 5' } as const;

/** Steps this close to lined up (in pixels) get a straight connector, not one with a kink. */
const ALIGNED = 4;

/** The connector's path and where its label sits, shared by the editor and the viewer. */
export function edgeGeometry(
  props: Pick<
    EdgeProps,
    'sourceX' | 'sourceY' | 'targetX' | 'targetY' | 'sourcePosition' | 'targetPosition'
  >,
  edge: FlowEdgeData | undefined,
): { path: string; labelX: number; labelY: number } {
  const shape = edge?.style?.shape ?? 'orthogonal';
  // Centers can be a hair apart: positions are rounded, and an action's thick left edge
  // pushes its connection points over.
  const down = props.targetPosition === Position.Top;
  const snapX = down && Math.abs(props.sourceX - props.targetX) <= ALIGNED;
  const snapY = !down && Math.abs(props.sourceY - props.targetY) <= ALIGNED;
  const params = {
    sourceX: snapX ? props.targetX : props.sourceX,
    sourceY: snapY ? props.targetY : props.sourceY,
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
  if (shape !== 'orthogonal') return { path, labelX: midX, labelY: midY };
  // On right-angle connectors, branches share their first segment, so labels at the midpoint
  // pile up. Put them on the last segment, just before the step they lead to.
  return {
    path,
    labelX: down ? props.targetX : props.targetX - 44,
    labelY: down ? props.targetY - 26 : props.targetY,
  };
}
