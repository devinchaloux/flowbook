import {
  getBezierPath,
  getSmoothStepPath,
  getStraightPath,
  MarkerType,
  Position,
  type EdgeProps,
} from '@xyflow/react';
import type { FlowEdgeData } from '../format';
import type { Side } from '../model/place';
import type { Bends, EdgeRoute } from '../layout/edgeRoutes';

export const dashFor = { solid: undefined, dashed: '8 6', dotted: '2 5' } as const;

/** Where a connector has arrowheads: at the step it leads to, at both ends, or nowhere. */
export type Arrows = 'end' | 'both' | 'none';

export function arrowsOf(edge: FlowEdgeData | undefined): Arrows {
  const arrows = edge?.style?.arrows;
  return arrows === 'both' || arrows === 'none' ? arrows : 'end';
}

/** The color of the line itself (.edge-path in base.css). */
const ARROW = { type: MarkerType.ArrowClosed, width: 18, height: 18, color: '#7a8599' };

/** A connector's arrowheads, as React Flow draws them in the editor and the viewer. */
export function markersOf(edge: FlowEdgeData) {
  const arrows = arrowsOf(edge);
  return {
    markerStart: arrows === 'both' ? ARROW : undefined,
    markerEnd: arrows === 'none' ? undefined : ARROW,
  };
}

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
  const down = props.targetPosition === Position.Top || props.targetPosition === Position.Bottom;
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
  const facing = route?.facing;
  const upright = (side: Side) => side === 't' || side === 'b';
  const corner = !!facing && upright(facing.from) !== upright(facing.to);
  const bends = facing
    ? { out: facing.mid, lane: down ? params.targetX : params.targetY, into: facing.mid }
    : route?.bends;
  const [path, midX, midY] =
    shape === 'orthogonal' && corner
      ? [
          roundedPath([
            [params.sourceX, params.sourceY],
            down ? [params.targetX, params.sourceY] : [params.sourceX, params.targetY],
            [params.targetX, params.targetY],
          ]),
          0,
          0,
        ]
      : shape === 'orthogonal' && bends
        ? [pathVia(params, bends, down), 0, 0]
        : shape === 'straight'
          ? getStraightPath(params)
          : shape === 'curved'
            ? getBezierPath(params)
            : getSmoothStepPath({ ...params, borderRadius: CORNER, offset: 16 });
  if (shape !== 'orthogonal') return { path, labelX: midX, labelY: midY };
  // In the middle, unless the connector shares part of its way with others (see routeEdges).
  let labelX = (params.sourceX + params.targetX) / 2;
  let labelY = (params.sourceY + params.targetY) / 2;
  if (route?.label) {
    ({ x: labelX, y: labelY } = route.label);
    // Routes go by the steps' centers, which connection points can be a hair off.
    if (down && Math.abs(labelX - params.targetX) <= ALIGNED) labelX = params.targetX;
    if (!down && Math.abs(labelY - params.targetY) <= ALIGNED) labelY = params.targetY;
  } else if (corner) {
    // Halfway along the second stretch, which ends at the step it leads to.
    if (down) labelX = params.targetX;
    else labelY = params.targetY;
  } else if (route?.bends) {
    const { out, lane, into } = route.bends;
    const between = (out + into) / 2;
    [labelX, labelY] = down ? [lane, between] : [between, lane];
  }
  return { path, labelX, labelY };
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
  return roundedPath(points);
}

/** A path through these points, with rounded corners. */
function roundedPath(points: [number, number][]): string {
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

/** A handle's name on a step's side, as React Flow's position. */
export const sidePosition = {
  t: Position.Top,
  r: Position.Right,
  b: Position.Bottom,
  l: Position.Left,
} as const;

/** The sides a connector leaves and enters by, for a sheet that flows down or right. */
export const sidesOf = (route: EdgeRoute | undefined, down: boolean): [Side, Side] =>
  route?.facing ? [route.facing.from, route.facing.to] : down ? ['b', 't'] : ['r', 'l'];
