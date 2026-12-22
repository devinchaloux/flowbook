import { describe, expect, it } from 'vitest';
import { createSheet } from '../format';
import { addChild, addDecisionBranches, makeNode } from '../model/graph';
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
    for (const n of sheet.nodes) {
      const next = sheet.edges.filter((e) => e.source === n.id).map((e) => center(e.target));
      if (!next.length) continue;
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

  it('reports whether applying moved anything', async () => {
    const { sheet } = tree();
    const p = await computeLayout(sheet, {});
    expect(applyPositions(sheet, p)).toBe(true);
    expect(applyPositions(sheet, await computeLayout(sheet, {}))).toBe(false);
  });
});
