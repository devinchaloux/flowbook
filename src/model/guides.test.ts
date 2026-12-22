import { describe, expect, it } from 'vitest';
import { createSheet, type FlowNodeData } from '../format';
import { snapDrag } from '../editor/snapDrag';
import { guidesAt, snapToOthers } from './guides';

const rect = (x: number, y: number, width = 100, height = 40) => ({ x, y, width, height });

describe('alignment guides', () => {
  it('snaps centers together, even when sizes differ', () => {
    // Centers at 50 and 53: 3 away.
    const snap = snapToOthers(rect(13, 200, 80), [rect(0, 0)], 6);
    expect(snap).toMatchObject({ dx: -3, snappedX: true, dy: 0, snappedY: false });
    expect(guidesAt(rect(10, 200, 80), [rect(0, 0)])).toEqual([
      { kind: 'line', axis: 'x', at: 50, from: 0, to: 240 },
    ]);
  });

  it('snaps edges together and leaves steps out of reach alone', () => {
    expect(snapToOthers(rect(300, 4), [rect(0, 0)], 6)).toMatchObject({ dy: -4, snappedX: false });
    expect(snapToOthers(rect(300, 90), [rect(0, 0)], 6)).toMatchObject({
      snappedX: false,
      snappedY: false,
    });
  });

  it('evens out the gaps between two steps, or carries on their spacing', () => {
    // 100 wide between steps ending at 100 and starting at 337: 68.5 on each side.
    const between = [rect(0, 0), rect(337, 10)];
    expect(snapToOthers(rect(171, 25), between, 4).dx).toBeCloseTo(-2.5);
    // Two steps 60 apart: the next one goes 60 further on.
    const row = [rect(0, 0), rect(160, 7)];
    expect(snapToOthers(rect(323, 25), row, 4).dx).toBe(-3);
    expect(guidesAt(rect(320, 25), row)).toContainEqual({
      kind: 'gaps',
      axis: 'x',
      gaps: [
        { from: 100, to: 160, at: 32.5 },
        { from: 260, to: 320, at: 32.5 },
      ],
    });
  });
});

describe('dragging on a Freeform sheet', () => {
  const step = (id: string, x: number, y: number, more: Partial<FlowNodeData> = {}) =>
    ({ id, type: 'process', label: id, details: '', position: { x, y }, ...more }) as FlowNodeData;
  const sheet = createSheet('Freeform', 'flowchart');
  sheet.layoutMode = 'freeform';
  sheet.nodes = [
    step('group', 500, 500, { type: 'container', size: { width: 400, height: 300 } }),
    step('inside', 547, 583, { parentId: 'group' }),
    step('a', 3, 0),
    step('b', 0, 300),
    step('c', 200, 300),
  ];
  const sizes = Object.fromEntries(
    ['inside', 'a', 'b', 'c'].map((id) => [id, { width: 100, height: 40 }]),
  );
  const options = { grid: 20, zoom: 1 };

  it('goes to the grid when nothing is near', () => {
    const { dx, dy, guides } = snapDrag(sheet, sizes, [{ id: 'b', x: 268, y: 128 }], options);
    expect([268 + dx, 128 + dy, guides]).toEqual([260, 120, []]);
  });

  it('lines up with a step that is off the grid', () => {
    const { dx, guides } = snapDrag(sheet, sizes, [{ id: 'b', x: 6, y: 128 }], options);
    expect(6 + dx).toBe(3);
    expect(guides.length).toBeGreaterThan(0);
  });

  it('reaches further when zoomed out, and ignores steps out of sight', () => {
    const move = [{ id: 'b', x: 13, y: 128 }];
    expect(13 + snapDrag(sheet, sizes, move, options).dx).toBe(20);
    expect(13 + snapDrag(sheet, sizes, move, { ...options, zoom: 0.5 }).dx).toBe(3);
    const view = { x: 0, y: 100, width: 100, height: 100 };
    expect(13 + snapDrag(sheet, sizes, move, { ...options, zoom: 0.5, view }).dx).toBe(20);
  });

  it('moves several steps as one, and a group ignores its own steps', () => {
    const { dx, dy } = snapDrag(
      sheet,
      sizes,
      [
        { id: 'b', x: 6, y: 128 },
        { id: 'c', x: 206, y: 128 },
      ],
      options,
    );
    expect([dx, dy]).toEqual([-3, -8]);
    const group = snapDrag(sheet, sizes, [{ id: 'group', x: 549, y: 588 }], options);
    expect([549 + group.dx, 588 + group.dy]).toEqual([540, 580]);
  });
});
