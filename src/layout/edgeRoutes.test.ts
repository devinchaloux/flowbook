import { Position } from '@xyflow/react';
import { describe, expect, test } from 'vitest';
import { createSheet, type FlowEdgeData, type LayoutDirection } from '../format';
import { makeNode, type Sizes } from '../model/graph';
import { edgeGeometry } from '../shared/edgeGeometry';
import { groupBoxes, routeEdges, sameRoute, type Box } from './edgeRoutes';
import { computeLayout } from './elkLayout';

type Link = [from: string, to: string, label?: string];

/** Small shapes every real workflow has, and that used to draw lines behind other steps. */
const shapes: Record<string, Link[]> = {
  'branches of different lengths that rejoin': [
    ['Start', 'Region?'],
    ['Region?', 'NA task', 'NA'],
    ['Region?', 'EMEA email', 'EMEA'],
    ['EMEA email', 'EMEA wait'],
    ['Region?', 'APAC email', 'APAC'],
    ['APAC email', 'APAC wait'],
    ['APAC wait', 'APAC task'],
    ['NA task', 'Notify manager'],
    ['EMEA wait', 'Notify manager'],
    ['APAC task', 'Notify manager'],
  ],
  'a branch that skips ahead': [
    ['Start', 'Has owner?'],
    ['Has owner?', 'Rotate owner', 'No'],
    ['Rotate owner', 'Notify owner'],
    ['Notify owner', 'Create task'],
    ['Has owner?', 'Create task', 'Yes'],
  ],
  'a loop back': [
    ['Start', 'Send email'],
    ['Send email', 'Wait'],
    ['Wait', 'Replied?'],
    ['Replied?', 'Create task', 'Yes'],
    ['Replied?', 'Send email', 'No'],
  ],
  'a branch inside a branch that rejoins': [
    ['Start', 'Qualified?'],
    ['Qualified?', 'Big company?', 'Yes'],
    ['Qualified?', 'Nurture', 'No'],
    ['Big company?', 'Enterprise', 'Yes'],
    ['Big company?', 'SMB', 'No'],
    ['Enterprise', 'Call task'],
    ['SMB', 'Call task'],
    ['Nurture', 'Call task'],
  ],
};
const even: Link[] = [
  ['Start', 'Stage?'],
  ['Stage?', 'One', 'A'],
  ['Stage?', 'Two', 'B'],
  ['Stage?', 'Three', 'C'],
  ['One', 'End step'],
  ['Two', 'End step'],
  ['Three', 'End step'],
];

async function draw(links: Link[], direction: LayoutDirection, grouped: string[] = []) {
  const names = [...new Set(links.flatMap(([a, b]) => [a, b]))];
  const sheet = createSheet('Test', 'hubspotWorkflow');
  sheet.layoutDirection = direction;
  sheet.nodes = names.map((name) => ({
    ...makeNode(name.endsWith('?') ? 'hubspot.branch' : 'hubspot.action', name, { x: 0, y: 0 }),
    id: name,
  }));
  if (grouped.length) {
    for (const n of sheet.nodes) if (grouped.includes(n.id)) n.parentId = 'group';
    sheet.nodes.unshift({ ...makeNode('container', 'Group', { x: 0, y: 0 }), id: 'group' });
  }
  sheet.edges = links.map(([source, target, label], i): FlowEdgeData => ({
    id: `e${i}`,
    source,
    target,
    ...(label ? { label } : {}),
  }));
  const sizes: Sizes = Object.fromEntries(
    names.map((n) => [
      n,
      n.endsWith('?') ? { width: 170, height: 90 } : { width: 180, height: 62 },
    ]),
  );
  const positions = await computeLayout(sheet, sizes);
  const boxes = new Map(names.map((n): [string, Box] => [n, { ...positions[n]!, ...sizes[n]! }]));
  const rects = new Map(grouped.length ? [['group', positions.group as Box]] : []);
  const groups = groupBoxes(sheet.nodes, rects);
  return {
    edges: sheet.edges,
    boxes,
    rects,
    routes: routeEdges(sheet.edges, boxes, direction, groups),
  };
}

/** Points along the path as drawn (corners included), and where its label sits. */
function drawnPath(
  edge: FlowEdgeData,
  { boxes, routes }: Awaited<ReturnType<typeof draw>>,
  down: boolean,
) {
  const s = boxes.get(edge.source)!;
  const t = boxes.get(edge.target)!;
  const { path, labelX, labelY } = edgeGeometry(
    {
      sourceX: down ? s.x + s.width / 2 : s.x + s.width,
      sourceY: down ? s.y + s.height : s.y + s.height / 2,
      targetX: down ? t.x + t.width / 2 : t.x,
      targetY: down ? t.y : t.y + t.height / 2,
      sourcePosition: down ? Position.Bottom : Position.Right,
      targetPosition: down ? Position.Top : Position.Left,
    },
    edge,
    routes.get(edge.id),
  );
  const numbers = (path.match(/-?\d*\.?\d+/g) ?? []).map(Number);
  const corners = numbers.flatMap((n, i) => (i % 2 ? [[numbers[i - 1]!, n] as const] : []));
  const points = corners.slice(1).flatMap(([x, y], i) => {
    const [px, py] = corners[i]!;
    return Array.from({ length: 51 }, (_, k) => [
      px + ((x - px) * k) / 50,
      py + ((y - py) * k) / 50,
    ]);
  }) as [number, number][];
  return { points, label: [labelX, labelY] as const };
}

const inside = ([x, y]: readonly [number, number], b: Box) =>
  x > b.x + 1 && x < b.x + b.width - 1 && y > b.y + 1 && y < b.y + b.height - 1;

describe.each(['down', 'right'] as const)('connectors on a sheet that runs %s', (direction) => {
  const down = direction === 'down';

  test.each(Object.entries(shapes))('%s: no line runs behind a step', async (_name, links) => {
    const drawing = await draw(links, direction);
    for (const edge of drawing.edges) {
      const { points } = drawnPath(edge, drawing, down);
      for (const [id, box] of drawing.boxes) {
        expect(
          points.some((p) => inside(p, box)),
          `${edge.source} to ${edge.target}, ${id}`,
        ).toBe(false);
      }
    }
  });

  test.each(Object.entries(shapes))('%s: each label is on its own line', async (_name, links) => {
    const drawing = await draw(links, direction);
    const lines = drawing.edges.map((edge) => ({ edge, ...drawnPath(edge, drawing, down) }));
    const distance = (label: readonly [number, number], points: [number, number][]) =>
      Math.min(...points.map(([x, y]) => Math.hypot(x - label[0], y - label[1])));
    for (const line of lines) {
      if (!line.edge.label) continue;
      expect(distance(line.label, line.points)).toBeLessThan(6);
      for (const other of lines) {
        if (other === line) continue;
        expect(
          distance(line.label, other.points),
          `“${line.edge.label}” against ${other.edge.source} to ${other.edge.target}`,
        ).toBeGreaterThan(2);
      }
    }
  });

  test('lines keep off the edges of steps they pass', async () => {
    for (const links of Object.values(shapes)) {
      const drawing = await draw(links, direction);
      for (const edge of drawing.edges) {
        const { points } = drawnPath(edge, drawing, down);
        for (const [id, b] of drawing.boxes) {
          if (id === edge.source || id === edge.target) continue;
          const near = { x: b.x - 3, y: b.y - 3, width: b.width + 6, height: b.height + 6 };
          expect(
            points.some((p) => inside(p, near)),
            `${edge.source} to ${edge.target}, ${id}`,
          ).toBe(false);
        }
      }
    }
  });

  test('a branch that skips a group goes round it, not through it', async () => {
    const links = shapes['a branch that skips ahead']!;
    const drawing = await draw(links, direction, ['Rotate owner', 'Notify owner']);
    const skip = drawing.edges.find((e) => e.label === 'Yes')!;
    const { points } = drawnPath(skip, drawing, down);
    expect(points.some((p) => inside(p, drawing.rects.get('group')!))).toBe(false);
  });

  test('branches that rejoin evenly keep their plain connectors', async () => {
    const { routes } = await draw(even, direction);
    expect([...routes.values()].filter((r) => r.bends || r.facing)).toEqual([]);
  });
});

test('a connector the author made straight or curved is left alone', async () => {
  const { edges, boxes } = await draw(shapes['a branch that skips ahead']!, 'down');
  const curved = edges.map((e) => ({ ...e, style: { shape: 'curved' as const } }));
  expect(routeEdges(curved, boxes, 'down').size).toBe(0);
});

test('a loop goes the same way round when steps measure a hair differently', async () => {
  const { edges, boxes } = await draw(shapes['a loop back']!, 'down');
  const lane = (nudge: number) => {
    const nudged = new Map([...boxes].map(([id, b]) => [id, { ...b, width: b.width + nudge }]));
    const step = boxes.get('Send email')!;
    return routeEdges(edges, nudged, 'down').get('e4')!.bends!.lane > step.x + step.width / 2;
  };
  expect([-0.6, -0.2, 0, 0.2, 0.6].map(lane)).toEqual([true, true, true, true, true]);
});

test('unrelated connectors do not run along the same line', () => {
  const box = (x: number, y: number): Box => ({ x, y, width: 100, height: 40 });
  const boxes = new Map([
    ['a', box(0, 0)],
    ['b', box(150, 0)],
    ['c', box(300, 120)],
    ['d', box(450, 120)],
  ]);
  const routes = routeEdges(
    [
      { id: 'ac', source: 'a', target: 'c' },
      { id: 'bd', source: 'b', target: 'd' },
    ],
    boxes,
    'down',
  );
  expect(routes.get('ac')).toBeUndefined();
  expect(Math.abs(routes.get('bd')!.bends!.out - 80)).toBeGreaterThanOrEqual(6);
});

test('the same route is recognized, so unchanged connectors are not redrawn', () => {
  const bends = { out: 1, lane: 2, into: 3 };
  expect(sameRoute({ bends }, { bends: { ...bends } })).toBe(true);
  expect(sameRoute({ bends }, { bends: { ...bends, lane: 4 } })).toBe(false);
  expect(sameRoute(undefined, { bends })).toBe(false);
});

test('on a Freeform sheet, a connector uses the sides that face each other', () => {
  const at = (x: number, y: number): Box => ({ x, y, width: 160, height: 48 });
  const way = (to: Box, more: Record<string, Box> = {}, anySide = true) =>
    routeEdges(
      [{ id: 'e', source: 'from', target: 'to' }],
      new Map(Object.entries({ from: at(0, 0), to, ...more })),
      'down',
      [],
      anySide,
    ).get('e')?.facing;
  expect(way(at(300, 0))).toEqual({ from: 'r', to: 'l', mid: 230 });
  expect(way(at(-300, 10))).toEqual({ from: 'l', to: 'r', mid: -70 });
  expect(way(at(0, -200))).toEqual({ from: 't', to: 'b', mid: -76 });
  // Further along, it takes the usual way; with a step between them, it goes round.
  expect(way(at(300, 200))).toBeUndefined();
  expect(way(at(600, 0), { between: at(300, 0) })).toBeUndefined();
  // Tidy sheets always flow one way.
  expect(way(at(300, 0), {}, false)).toBeUndefined();
});

describe('labels sit in the middle', () => {
  const step = (x: number, y: number): Box => ({ x, y, width: 100, height: 40 });
  const labels = (
    links: Link[],
    boxes: Record<string, Box>,
    direction: LayoutDirection = 'right',
  ) => {
    const edges = links.map(([source, target, label]) => ({
      id: target,
      source,
      target,
      ...(label ? { label } : {}),
    }));
    const map = new Map(Object.entries(boxes));
    const drawing = {
      edges,
      boxes: map,
      rects: new Map<string, Box>(),
      routes: routeEdges(edges, map, direction),
    };
    return edges.map((e) => drawnPath(e, drawing, direction === 'down').label);
  };

  test('of a straight connector, however long', () => {
    expect(labels([['a', 'b', 'Testing']], { a: step(0, 0), b: step(500, 0) })).toEqual([
      [300, 20],
    ]);
    expect(labels([['a', 'b', 'Testing']], { a: step(0, 0), b: step(0, 340) }, 'down')).toEqual([
      [50, 190],
    ]);
  });

  test('of a connector with corners that shares no line', () => {
    expect(labels([['a', 'b', 'Testing']], { a: step(0, 0), b: step(500, 200) })).toEqual([
      [300, 120],
    ]);
  });

  test('of the last stretch, when it would hide a small sidestep', () => {
    expect(labels([['a', 'b', 'Testing']], { a: step(0, 0), b: step(500, 10) })).toEqual([
      [400, 30],
    ]);
  });

  test('of each branch, from where they part, in line with each other', () => {
    const links: Link[] = [
      ['q', 'a', 'Yes'],
      ['q', 'b', 'Maybe'],
      ['q', 'c', 'No'],
    ];
    const boxes = { q: step(0, 100), a: step(300, 0), b: step(300, 100), c: step(300, 200) };
    // They part at 200, and reach their steps at 300.
    expect(labels(links, boxes)).toEqual([
      [250, 20],
      [250, 120],
      [250, 220],
    ]);
  });

  test('but never over the arrowhead', () => {
    const links: Link[] = [
      ['q', 'a', 'Yes'],
      ['q', 'b', 'No'],
    ];
    const boxes = { q: step(100, 0), a: step(0, 100), b: step(200, 100) };
    expect(labels(links, boxes, 'down').map(([, y]) => y)).toEqual([74, 74]);
  });
});
