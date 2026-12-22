import { describe, expect, it } from 'vitest';
import { createSheet, type FlowNodeData, type SheetData } from '../format';
import { describeStep, stepsWithDetails } from './appendix';
import { itemsIn, pathArea, toSvg, translate, type Drawing, type Item } from './drawing';
import { cuts, packStrips, splitPlan, tiles } from './tiles';

const step = (id: string, label: string, extra: Partial<FlowNodeData> = {}): FlowNodeData => ({
  id,
  type: 'process',
  label,
  details: '',
  position: { x: 0, y: 0 },
  ...extra,
});

describe('SVG output', () => {
  const drawing: Drawing = {
    width: 200,
    height: 100,
    items: [
      {
        kind: 'rect',
        x: 1,
        y: 2,
        width: 50,
        height: 20,
        radius: 4,
        fill: '#eaf1ff',
        stroke: { color: '#5b8def', width: 1.5, dash: '4 3' },
      },
      {
        kind: 'text',
        x: 26,
        y: 15,
        text: 'Ask <sales> & "ops"',
        size: 14,
        weight: 650,
        color: '#1d2330',
      },
      {
        kind: 'text',
        x: 26,
        y: 30,
        text: 'Untitled',
        size: 14,
        weight: 400,
        italic: true,
        color: '#667085',
      },
    ],
  };

  it('writes shapes and escapes text', () => {
    const svg = toSvg(drawing, {
      fontFamily: "'Segoe UI', sans-serif",
      background: '#ffffff',
      title: 'A & B',
    });
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="200" height="100"/);
    expect(svg).toContain('<title>A &amp; B</title>');
    expect(svg).toContain('stroke-dasharray="4 3"');
    expect(svg).toContain('Ask &lt;sales&gt; &amp; &quot;ops&quot;');
    expect(svg).toContain('font-family="&#39;Segoe UI&#39;, sans-serif"');
    expect(svg).toContain('font-weight="650"');
    expect(svg).toContain('font-style="italic"');
  });

  it('keeps PDFs to regular and bold, without italics', () => {
    const svg = toSvg(drawing, { fontFamily: 'Inter', boldAt: 550 });
    expect(svg).toContain('font-weight="bold"');
    expect(svg).toContain('font-weight="normal"');
    expect(svg).not.toContain('italic');
  });

  it('moves every kind of shape', () => {
    const moved = translate(
      {
        width: 0,
        height: 0,
        items: [
          {
            kind: 'polygon',
            points: [
              [0, 0],
              [10, 0],
              [5, 5],
            ],
          },
          { kind: 'path', d: 'M0 0L10 10', transform: 'scale(2 2)' },
          ...drawing.items,
        ],
      },
      10,
      20,
    );
    expect(moved.items[0]).toMatchObject({
      points: [
        [10, 20],
        [20, 20],
        [15, 25],
      ],
    });
    expect(moved.items[1]).toMatchObject({ transform: 'translate(10 20) scale(2 2)' });
    expect(moved.items[2]).toMatchObject({ x: 11, y: 22 });
  });
});

describe('cutting large diagrams into pages', () => {
  it('cuts in the gaps between steps', () => {
    // Steps at 0-90, 100-190, 200-290 …; a page holds 250, so the cut lands after 190.
    const spans: [number, number][] = [0, 1, 2, 3, 4].map((i) => [i * 100, i * 100 + 90]);
    const edges = cuts(490, 250, spans);
    expect(edges[0]).toBe(0);
    expect(edges.at(-1)).toBe(490);
    for (const at of edges.slice(1, -1)) {
      expect(spans.some(([a, b]) => a < at && at < b)).toBe(false);
    }
  });

  it('cuts through a step only when there is no gap', () => {
    expect(cuts(1000, 400, [[0, 1000]])).toEqual([0, 400, 800, 1000]);
  });

  it('shares a drawing evenly instead of leaving one step on the last page', () => {
    // Eleven rows of steps; ten fit on a page.
    const rows: [number, number][] = Array.from({ length: 11 }, (_, i) => [i * 100, i * 100 + 50]);
    const edges = cuts(1050, 1000, rows);
    expect(edges).toHaveLength(3);
    expect(edges[1]).toBeGreaterThan(400);
    expect(edges[1]).toBeLessThan(650);
  });

  it('shrinks a little rather than cutting a sheet both across and down', () => {
    const area = { width: 500, height: 500 };
    const drawing = (width: number) => ({ width, height: 1800, boxes: [] });
    const near = splitPlan(drawing(1050), area, 0.5, 0.45);
    expect(near.grid).toBe(false);
    expect(near.scale).toBeCloseTo(500 / 1050);
    // Too wide for that: text stays at the readable size.
    const wide = splitPlan(drawing(1400), area, 0.5, 0.45);
    expect(wide).toMatchObject({ grid: true, scale: 0.5 });
  });

  it('gives each step to exactly one page, whole, and skips empty pieces', () => {
    const boxes = [
      { x: 0, y: 0, width: 100, height: 40 },
      { x: 380, y: 0, width: 100, height: 40 }, // straddles the first vertical cut
      { x: 0, y: 500, width: 100, height: 40 },
    ];
    const pieces = tiles(800, 600, { width: 400, height: 400 }, boxes);
    const owned = pieces.flatMap((p) => p.owned).sort();
    expect(owned).toEqual([0, 1, 2]);
    for (const piece of pieces) {
      for (const i of piece.owned) {
        const b = boxes[i]!;
        expect(b.x).toBeGreaterThanOrEqual(piece.extent.x);
        expect(b.x + b.width).toBeLessThanOrEqual(piece.extent.x + piece.extent.width);
      }
    }
    // Nothing lies in the bottom right piece, so it isn't printed.
    expect(pieces.length).toBeLessThan(4);
  });

  it('wraps a long left-to-right flow like lines of text', () => {
    const strips = [0, 1, 2, 3, 4].map((i) => ({
      x: i * 500,
      y: 0,
      width: 500,
      height: 120,
      owned: [i],
      extent: { x: i * 500, y: 0, width: 500, height: 120 },
    }));
    // 120 × 0.5 = 60 per strip, 24 between: three fit in 240.
    expect(packStrips(strips, 240, 0.5).map((page) => page.length)).toEqual([3, 2]);
    // A grid of pieces isn't wrapped.
    const grid = [strips[0]!, { ...strips[1]!, y: 400 }];
    expect(packStrips(grid, 240, 0.5)).toHaveLength(2);
  });
});

describe('step details appendix', () => {
  function sheet(): SheetData {
    const s = createSheet('Routing');
    s.nodes = [
      step('end', 'Done', { type: 'terminal' }),
      step('start', 'Start', { type: 'terminal' }),
      step('set', 'Set property: Lead status = New', {
        type: 'hubspot.action',
        hubspot: { actionType: 'Set property' },
      }),
      step('wait', '2 days', {
        type: 'hubspot.delay',
        hubspot: { delayKind: 'fixed', delay: '2 days' },
      }),
      step('note', 'Check the owner', { details: 'Ask the team lead first.' }),
    ];
    s.edges = [
      { id: 'a', source: 'start', target: 'set' },
      { id: 'b', source: 'set', target: 'wait' },
      { id: 'c', source: 'wait', target: 'note' },
      { id: 'd', source: 'note', target: 'end' },
    ];
    return s;
  }

  it('lists steps with something to add, in reading order', () => {
    expect(stepsWithDetails(sheet()).map((n) => n.id)).toEqual(['wait', 'note']);
  });

  it('leaves out what the label already says', () => {
    const s = sheet();
    const titles = new Map([['other', 'Nurture']]);
    expect(describeStep(s.nodes[3]!, titles)).toEqual(['Delay', 'Delay type: For a set time']);
    const linked = { ...s.nodes[4]!, linkToSheetId: 'other' };
    expect(describeStep(linked, titles)).toEqual(['Process step', 'Continues on “Nurture”']);
    const action = { ...s.nodes[2]!, hubspot: { actionType: 'Webhook' } };
    expect(describeStep(action, titles)).toEqual(['Action: Webhook']);
  });
});

describe('export file names', () => {
  it('join the parts, skipping repeats and characters files cannot have', async () => {
    const { exportFileName } = await import('./imageExport');
    expect(exportFileName(['Lead routing', 'Lead routing'], 'pdf')).toBe('Lead routing.pdf');
    expect(exportFileName(['Acme: RevOps', 'Lead routing'], 'png')).toBe(
      'Acme RevOps - Lead routing.png',
    );
    expect(exportFileName(['', ' '], 'svg')).toBe('Flowbook.svg');
  });
});

describe('Shapes on a piece of a split drawing', () => {
  const line = (d: string): Item => ({ kind: 'path', d, area: pathArea(d) });
  const page = { x: 0, y: 100, width: 100, height: 100 };

  it('finds the box around a connector, bends included', () => {
    expect(pathArea('M50,10 L50,30 Q50,40 40,40 L-20.5,40')).toEqual({
      x: -20.5,
      y: 10,
      width: 70.5,
      height: 30,
    });
  });

  it('keeps connectors that reach the page, even just passing through, and drops the rest', () => {
    const crossing = line('M50,0 L50,300');
    const touching = line('M50,205 L50,300');
    const elsewhere = line('M50,220 L50,300');
    const beside = line('M150,100 L150,200');
    expect(itemsIn([crossing, touching, elsewhere, beside], new Set(), page)).toEqual([
      crossing,
      touching,
    ]);
  });

  it('draws only its own steps, and anything whose place is unknown', () => {
    const mine: Item = { kind: 'path', d: 'M0,0', owner: 1 };
    const other: Item = { kind: 'path', d: 'M0,0', owner: 2 };
    const unknown: Item = { kind: 'path', d: 'M0,0' };
    expect(itemsIn([mine, other, unknown], new Set([1]), page)).toEqual([mine, unknown]);
  });

  it('moves a connector and its box together', () => {
    const moved = translate({ width: 0, height: 0, items: [line('M0,0 L10,20')] }, 5, 7);
    expect(moved.items[0]!.area).toEqual({ x: 5, y: 7, width: 10, height: 20 });
  });
});
