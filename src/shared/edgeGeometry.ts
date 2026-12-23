import {
  getBezierPath,
  getSmoothStepPath,
  getStraightPath,
  Position,
  type EdgeProps,
} from '@xyflow/react';
import type { FlowEdgeData } from '../format';
import {
  LABEL_BEFORE_DOWN,
  LABEL_BEFORE_RIGHT,
  type Bends,
  type EdgeRoute,
} from '../layout/edgeRoutes';

export const dashFor = { solid: undefined, dashed: '8 6', dotted: '2 5' } as const;

/** Steps this close to lined up (in pixels) get a straight connector, not one with a kink. */
const ALIGNED = 4;
/** How round the corners of right-angle connectors are. */
const CORNER = 8;

/** The connector's path and where its label sits, shared by the editor and the viewer. */
export function edgeGeometry(
  props: Pick<
    EdgeProps,
    'sourceX' | 'sourceY' | 'targetX' | 'targetY' | 'sourcePosition' | 'targetPosition'
  >,
  edge: FlowEdgeData | undefined,
  /** A way round other steps, for a connector that needs one (see routeEdges). */
  route?: EdgeRoute,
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
    shape === 'orthogonal' && route?.bends
      ? [pathVia(params, route.bends, down), 0, 0]
      : shape === 'straight'
        ? getStraightPath(params)
        : shape === 'curved'
          ? getBezierPath(params)
          : getSmoothStepPath({ ...params, borderRadius: CORNER, offset: 16 });
  if (shape !== 'orthogonal') return { path, labelX: midX, labelY: midY };
  // On right-angle connectors, branches share their first segment, so labels at the midpoint
  // pile up. Put them on the last segment, just before the step they lead to.
  return {
    path,
    labelX: route?.label?.x ?? (down ? props.targetX : props.targetX - LABEL_BEFORE_RIGHT),
    labelY: route?.label?.y ?? (down ? props.targetY - LABEL_BEFORE_DOWN : props.targetY),
  };
}

/** The right-angle path through a route's bends, with rounded corners. */
function pathVia(
  ends: { sourceX: number; sourceY: number; targetX: number; targetY: number },
  { out, lane, into }: Bends,
  down: boolean,
): string {
  const start = down ? ends.sourceX : ends.sourceY;
  const end = down ? ends.targetX : ends.targetY;
  // Routes are worked out from the steps' centers, which connection points can be a hair off.
  const at =
    Math.abs(lane - end) <= ALIGNED ? end : Math.abs(lane - start) <= ALIGNED ? start : lane;
  const turns: [number, number][] = [
    [start, out],
    [at, out],
    [at, into],
    [end, into],
  ];
  const points: [number, number][] = [
    [ends.sourceX, ends.sourceY],
    ...turns.map(([a, b]): [number, number] => (down ? [a, b] : [b, a])),
    [ends.targetX, ends.targetY],
  ];
  // Only real corners: no repeated points, and none along a straight stretch.
  const corners = points.filter(
    (p, i) => i === 0 || p[0] !== points[i - 1]![0] || p[1] !== points[i - 1]![1],
  );
  const kept = corners.filter((p, i) => {
    const a = corners[i - 1];
    const b = corners[i + 1];
    return !a || !b || !((a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1]));
  });
  const toward = (from: [number, number], to: [number, number], by: number) => {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    return [0, 1].map((i) => from[i]! + ((to[i]! - from[i]!) / length) * by).join(',');
  };
  let path = `M${kept[0]!.join(',')}`;
  for (let i = 1; i < kept.length - 1; i++) {
    const [before, p, after] = [kept[i - 1]!, kept[i]!, kept[i + 1]!];
    const radius = Math.min(
      CORNER,
      Math.hypot(p[0] - before[0], p[1] - before[1]) / 2,
      Math.hypot(p[0] - after[0], p[1] - after[1]) / 2,
    );
    path += `L ${toward(p, before, radius)}Q ${p.join(',')} ${toward(p, after, radius)}`;
  }
  return `${path}L ${kept.at(-1)!.join(',')}`;
}
