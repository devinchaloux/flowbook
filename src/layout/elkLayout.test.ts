import { describe, expect, it } from 'vitest';
import { createSheet } from '../format';
import { addChild, addDecisionBranches, makeNode } from '../model/graph';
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

  it('reports whether applying moved anything', async () => {
    const { sheet } = tree();
    const p = await computeLayout(sheet, {});
    expect(applyPositions(sheet, p)).toBe(true);
    expect(applyPositions(sheet, await computeLayout(sheet, {}))).toBe(false);
  });
});
