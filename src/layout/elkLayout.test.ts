import { describe, expect, it } from 'vitest';
import { createSheet } from '../format';
import { groupNodes } from '../model/containers';
import { addChild, addDecisionBranches, childrenOf, DEFAULT_SIZE, makeNode } from '../model/graph';
import { builtInTemplates, sheetFromTemplate } from '../templates/builtIn';
import { applyPositions, computeLayout } from './elkLayout';

function tree() {
  const sheet = createSheet('Layout');
  const root = makeNode('decision', 'Big company?', { x: 500, y: 300 });
  sheet.nodes.push(root);
  const [yes, no] = addDecisionBranches(sheet, root.id);
  addChild(sheet, yes, { label: 'Enterprise' });
  addChild(sheet, no, { label: 'SMB' });
  return { sheet, root: root.id, yes, no };
}

describe('computeLayout', () => {
  it('lays a tree out top-down with children below and siblings in order', async () => {
    const { sheet, root, yes, no } = tree();
    const p = await computeLayout(sheet, {});
    expect(p[yes]!.y).toBeGreaterThan(p[root]!.y);
    expect(p[no]!.y).toBe(p[yes]!.y);
    expect(p[no]!.x).toBeGreaterThan(p[yes]!.x);
  });

  it('lays out left-to-right when the sheet says so', async () => {
    const { sheet, root, yes, no } = tree();
    sheet.layoutDirection = 'right';
    const p = await computeLayout(sheet, {});
    expect(p[yes]!.x).toBeGreaterThan(p[root]!.x);
    expect(p[no]!.y).toBeGreaterThan(p[yes]!.y);
  });

  it('keeps the anchor node where it was', async () => {
    const { sheet, root, yes } = tree();
    let p = await computeLayout(sheet, {});
    expect(p[root]).toEqual({ x: 500, y: 300 });
    const before = sheet.nodes.find((n) => n.id === yes)!.position;
    p = await computeLayout(sheet, {}, yes);
    expect(p[yes]).toEqual(before);
  });

  it('leaves no overlaps between nodes', async () => {
    const { sheet } = tree();
    const p = await computeLayout(sheet, {});
    const boxes = Object.values(p);
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        const overlap = Math.abs(a.x - b.x) < 160 && Math.abs(a.y - b.y) < 48;
        expect(overlap).toBe(false);
      }
    }
  });

  it.each(
    builtInTemplates.flatMap((t) =>
      (['down', 'right'] as const).map((direction) => [t.title, direction, t] as const),
    ),
  )('centers steps over their branches and keeps chains straight: %s, %s', async (_, dir, t) => {
    const sheet = sheetFromTemplate(t);
    sheet.layoutDirection = dir;
    // Steps of different widths and heights, as on screen.
    const sizes = Object.fromEntries(
      sheet.nodes.map((n) => [
        n.id,
        {
          width: Math.min(240, Math.max(140, n.label.length * 7 + 40)),
          height: n.label.length > 28 ? 80 : 50,
        },
      ]),
    );
    const p = await computeLayout(sheet, sizes);
    const [at, size] = dir === 'down' ? (['x', 'width'] as const) : (['y', 'height'] as const);
    const center = (id: string) => p[id]![at] + sizes[id]![size] / 2;
    const joins = (id: string) => sheet.edges.filter((e) => e.target === id).length > 1;
    for (const n of sheet.nodes) {
      const after = sheet.edges.filter((e) => e.source === n.id).map((e) => e.target);
      // Several branches that meet at one step can't all be straight above it.
      if (!after.length || after.some(joins)) continue;
      const next = after.map(center);
      const middle = (Math.min(...next) + Math.max(...next)) / 2;
      // Positions are whole pixels, so allow for rounding.
      expect(Math.abs(center(n.id) - middle), n.label).toBeLessThanOrEqual(1.5);
    }
    for (const [i, a] of sheet.nodes.entries())
      for (const b of sheet.nodes.slice(i + 1)) {
        const [pa, pb, sa, sb] = [p[a.id]!, p[b.id]!, sizes[a.id]!, sizes[b.id]!];
        const apart =
          pa.x + sa.width <= pb.x ||
          pb.x + sb.width <= pa.x ||
          pa.y + sa.height <= pb.y ||
          pb.y + sb.height <= pa.y;
        expect(apart, `${a.label} / ${b.label}`).toBe(true);
      }
  });

  it.each(builtInTemplates.map((t) => [t.title, t] as const))(
    'keeps branches in order, at the usual distance, when one is grouped: %s',
    async (_, t) => {
      const base = sheetFromTemplate(t);
      const [across, along, length] =
        base.layoutDirection === 'right'
          ? (['y', 'x', DEFAULT_SIZE.width] as const)
          : (['x', 'y', DEFAULT_SIZE.height] as const);
      // A branch goes as far as where another one joins it.
      const joins = (id: string) => base.edges.filter((e) => e.target === id).length > 1;
      const branchOf = (id: string): string[] => [
        id,
        ...childrenOf(base, id)
          .filter((next) => !joins(next))
          .flatMap(branchOf),
      ];
      const siblings = base.nodes.map((n) => childrenOf(base, n.id)).filter((c) => c.length > 1);
      const apart = siblings.flat().filter((id) => branchOf(id).length < 8);
      for (const id of apart) {
        const branch = branchOf(id);
        const sheet = structuredClone(base);
        groupNodes(sheet, branch, {});
        const p = await computeLayout(sheet, {});
        for (const row of siblings)
          expect(row.map((s) => p[s]![across])).toEqual(
            row.map((s) => p[s]![across]).sort((a, b) => a - b),
          );
        // The group's box holds its steps and nothing else.
        const { width: w = 0, height: h = 0, ...box } = p[sheet.nodes[0]!.id]!;
        for (const n of base.nodes) {
          const { x, y } = p[n.id]!;
          const { width, height } = DEFAULT_SIZE;
          const apart =
            x + width <= box.x || y + height <= box.y || x >= box.x + w || y >= box.y + h;
          const inside =
            x >= box.x && y >= box.y && x + width <= box.x + w && y + height <= box.y + h;
          expect(branch.includes(n.id) ? inside : apart, n.label).toBe(true);
        }
        for (const e of base.edges)
          if (branch.includes(e.source) && branch.includes(e.target))
            expect(p[e.target]![along] - p[e.source]![along]).toBeGreaterThanOrEqual(length + 60);
      }
    },
  );

  it('keeps a loop in reading order when some of its steps are grouped', async () => {
    const names = ['Start', 'Send email', 'Wait', 'Replied?', 'Create task'];
    const sheet = createSheet('Loop', 'hubspotWorkflow');
    sheet.nodes = names.map((n) => ({ ...makeNode('process', n, { x: 0, y: 0 }), id: n }));
    const back = { id: 'back', source: 'Replied?', target: 'Send email' };
    sheet.edges = names.slice(1).map((n, i) => ({ id: n, source: names[i]!, target: n }));
    sheet.edges.push(back);
    groupNodes(sheet, ['Send email', 'Wait'], {});
    const p = await computeLayout(sheet, {});
    const rows = names.map((n) => p[n]!.y);
    expect(rows).toEqual([...rows].sort((a, b) => a - b));
  });

  it.each(['down', 'right'] as const)(
    'puts separate flows side by side in file order, however they grow: %s',
    async (direction) => {
      const [across, along] = direction === 'down' ? (['x', 'y'] as const) : (['y', 'x'] as const);
      const sheet = createSheet('Test', 'hubspotWorkflow');
      sheet.layoutDirection = direction;
      const start = (label: string) => {
        const node = makeNode('hubspot.trigger', label, { x: 0, y: 0 });
        sheet.nodes.push(node);
        return node.id;
      };
      const [a, b, c] = [start('A'), start('B'), start('C')];
      const inOrder = async () => {
        const p = await computeLayout(sheet, {});
        expect(p[a]![across]).toBeLessThan(p[b]![across]);
        expect(p[b]![across]).toBeLessThan(p[c]![across]);
        expect(new Set([a, b, c].map((id) => p[id]![along])).size).toBe(1);
      };
      await inOrder();
      let last = b;
      for (let i = 0; i < 6; i++) {
        last = addChild(sheet, last, { label: `B${i}` });
        await inOrder();
      }
    },
  );

  it.each([['goal first'], ['trigger first']])(
    'keeps each goal just before its own flow: %s',
    async (listed) => {
      const sheet = createSheet('Test', 'hubspotWorkflow');
      const labels = ['1', '2'].map((n) => {
        const goal = makeNode('hubspot.goal', `Goal ${n}`, { x: 0, y: 0 });
        const trigger = makeNode('hubspot.trigger', `Flow ${n}`, { x: 0, y: 0 });
        sheet.nodes.push(...(listed === 'goal first' ? [goal, trigger] : [trigger, goal]));
        addChild(sheet, trigger.id, { label: 'Step' });
        return [goal, trigger];
      });
      const p = await computeLayout(sheet, {});
      const x = labels.flat().map((n) => p[n.id]!.x);
      expect(x).toEqual([...x].sort((a, b) => a - b));
    },
  );

  it('folds many loose steps into rows, and keeps a goal beside its flow', async () => {
    const sheet = createSheet('Test');
    for (let i = 0; i < 9; i++) sheet.nodes.push(makeNode('process', `${i}`, { x: 0, y: 0 }));
    const p = await computeLayout(sheet, {});
    expect(new Set(Object.values(p).map((at) => at.x)).size).toBe(3);
    expect(new Set(Object.values(p).map((at) => at.y)).size).toBe(3);

    const flow = sheetFromTemplate(builtInTemplates.find((t) => t.id === 'lead-routing')!);
    const q = await computeLayout(flow, {});
    const goal = flow.nodes.find((n) => n.type === 'hubspot.goal')!.id;
    expect(Math.min(...Object.values(q).map((at) => at.x))).toBe(q[goal]!.x);
  });

  it('reports whether applying moved anything', async () => {
    const { sheet } = tree();
    const p = await computeLayout(sheet, {});
    expect(applyPositions(sheet, p)).toBe(true);
    expect(applyPositions(sheet, await computeLayout(sheet, {}))).toBe(false);
  });
});

describe('several workflows on one sheet', () => {
  for (const direction of ['down', 'right'] as const) {
    it(`keeps each beside its own goal, in order (${direction})`, async () => {
      const sheet = createSheet('Test');
      sheet.layoutDirection = direction;
      for (const w of [0, 1, 2]) {
        sheet.nodes.push(makeNode('hubspot.goal', `goal ${w}`, { x: 0, y: 0 }));
        const trigger = makeNode('hubspot.trigger', `trigger ${w}`, { x: 0, y: 0 });
        sheet.nodes.push(trigger);
        let last = trigger.id;
        for (let i = 0; i < 6; i++) last = addChild(sheet, last, { label: `step ${w}` });
      }
      const positions = await computeLayout(sheet, {});
      const across = (label: string) => {
        const p = positions[sheet.nodes.find((n) => n.label === label)!.id]!;
        return direction === 'down' ? p.x : p.y;
      };
      const order = [0, 1, 2].flatMap((w) => [across(`goal ${w}`), across(`trigger ${w}`)]);
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(new Set(order).size).toBe(6);
    });
  }
});
