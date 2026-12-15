import { describe, expect, it } from 'vitest';
import { createSheet, type SheetData } from '../format';
import { applyPositions, computeLayout } from '../layout/elkLayout';
import {
  containerRects,
  groupNodes,
  growContainers,
  membersByContainer,
  ungroup,
  updateMembership,
} from './containers';
import { addChild, makeNode } from './graph';
import { allCollapsible, defaultCollapsed, readerView, revealStep } from './visibility';

const W = 160;
const H = 48;

/** start -> a -> b -> c, plus d off a. */
function flow(): { sheet: SheetData; ids: Record<string, string> } {
  const sheet = createSheet('Containers');
  const start = makeNode('process', 'Start', { x: 0, y: 0 });
  sheet.nodes.push(start);
  const a = addChild(sheet, start.id, { label: 'A' });
  const b = addChild(sheet, a, { label: 'B' });
  const c = addChild(sheet, b, { label: 'C' });
  const d = addChild(sheet, a, { label: 'D' });
  return { sheet, ids: { start: start.id, a, b, c, d } };
}

const inside = (
  outer: { x: number; y: number; width: number; height: number },
  x: number,
  y: number,
) =>
  x >= outer.x && y >= outer.y && x + W <= outer.x + outer.width && y + H <= outer.y + outer.height;

describe('containers', () => {
  it('groups steps in a box drawn around them, behind them', () => {
    const { sheet, ids } = flow();
    const group = groupNodes(sheet, [ids.b!, ids.c!], {}, 'group', 'Sales')!;
    expect(sheet.nodes[0]!.id).toBe(group);
    expect(membersByContainer(sheet).get(group)).toEqual([ids.b, ids.c]);
    const box = containerRects(sheet, {}).get(group)!;
    for (const id of [ids.b!, ids.c!]) {
      const n = sheet.nodes.find((x) => x.id === id)!;
      expect(inside(box, n.position.x, n.position.y)).toBe(true);
    }
  });

  it('grows the box to hold a step added inside it', () => {
    const { sheet, ids } = flow();
    const group = groupNodes(sheet, [ids.b!], {})!;
    const added = addChild(sheet, ids.b!, {});
    expect(sheet.nodes.find((n) => n.id === added)!.parentId).toBe(group);
    growContainers(sheet, {});
    const box = sheet.nodes.find((n) => n.id === group)!;
    const step = sheet.nodes.find((n) => n.id === added)!;
    expect(inside({ ...box.position, ...box.size! }, step.position.x, step.position.y)).toBe(true);
  });

  it('lets a dragged step join or leave a container', () => {
    const { sheet, ids } = flow();
    const group = groupNodes(sheet, [ids.b!], {})!;
    const box = sheet.nodes.find((n) => n.id === group)!;
    const d = sheet.nodes.find((n) => n.id === ids.d)!;
    d.position = { x: box.position.x + 10, y: box.position.y + 50 };
    expect(updateMembership(sheet, [ids.d!], {})).toBe(true);
    expect(d.parentId).toBe(group);
    d.position = { x: box.position.x + 5000, y: 0 };
    updateMembership(sheet, [ids.d!], {});
    expect(d.parentId).toBeUndefined();
  });

  it('ungroups without moving or losing steps', () => {
    const { sheet, ids } = flow();
    const before = structuredClone(sheet.nodes);
    const group = groupNodes(sheet, [ids.b!, ids.c!], {})!;
    ungroup(sheet, [group]);
    expect(sheet.nodes).toEqual(before);
  });

  it('lays out a group with its steps inside and everything else outside', async () => {
    const { sheet, ids } = flow();
    const group = groupNodes(sheet, [ids.b!, ids.c!], {}, 'group', 'Sales')!;
    applyPositions(sheet, await computeLayout(sheet, {}));
    const box = sheet.nodes.find((n) => n.id === group)!;
    const rect = { ...box.position, ...box.size! };
    for (const id of [ids.b!, ids.c!]) {
      const n = sheet.nodes.find((x) => x.id === id)!;
      expect(inside(rect, n.position.x, n.position.y)).toBe(true);
    }
    for (const id of [ids.start!, ids.a!, ids.d!]) {
      const n = sheet.nodes.find((x) => x.id === id)!;
      expect(inside(rect, n.position.x, n.position.y)).toBe(false);
    }
  });

  it('lays swimlanes out as full-length bands in order', async () => {
    const { sheet, ids } = flow();
    sheet.layoutDirection = 'right';
    const marketing = groupNodes(sheet, [ids.start!, ids.a!], {}, 'lane', 'Marketing')!;
    const sales = groupNodes(sheet, [ids.b!, ids.c!, ids.d!], {}, 'lane', 'Sales')!;
    // Sales sits below Marketing.
    sheet.nodes.find((n) => n.id === sales)!.position.y = 1000;
    applyPositions(sheet, await computeLayout(sheet, {}));
    const lane = (id: string) => {
      const n = sheet.nodes.find((x) => x.id === id)!;
      return { ...n.position, ...n.size! };
    };
    const m = lane(marketing);
    const s = lane(sales);
    expect(m.x).toBe(s.x);
    expect(m.width).toBe(s.width);
    expect(s.y).toBe(m.y + m.height);
    for (const [laneId, members] of [
      [marketing, [ids.start, ids.a]],
      [sales, [ids.b, ids.c, ids.d]],
    ] as const) {
      for (const id of members) {
        const n = sheet.nodes.find((x) => x.id === id)!;
        expect(inside(lane(laneId), n.position.x, n.position.y)).toBe(true);
      }
    }
    // The flow still runs left to right.
    const x = (id: string) => sheet.nodes.find((n) => n.id === id)!.position.x;
    expect(x(ids.b!)).toBeGreaterThan(x(ids.a!));
    expect(x(ids.c!)).toBeGreaterThan(x(ids.b!));
  });

  it('closes a container into one step that the flow still runs through', () => {
    const { sheet, ids } = flow();
    const group = groupNodes(sheet, [ids.a!, ids.b!], {}, 'group', 'Middle')!;
    const view = readerView(sheet, new Set([group]));
    expect(view.closed.get(group)).toBe(2);
    expect([...view.visible].sort()).toEqual([group, ids.start, ids.c, ids.d].sort());
    // start -> a becomes start -> group; b -> c and a -> d leave from the group.
    const pairs = view.sheet.edges.map((e) => [e.source, e.target]);
    expect(pairs).toContainEqual([ids.start, group]);
    expect(pairs).toContainEqual([group, ids.c]);
    expect(pairs).toContainEqual([group, ids.d]);
    // a -> b is inside the group, so it's gone.
    expect(pairs.some(([s, t]) => s === t)).toBe(false);
  });

  it('hides an open container whose steps are all hidden by a closed branch', () => {
    const { sheet, ids } = flow();
    const group = groupNodes(sheet, [ids.c!], {})!;
    const view = readerView(sheet, new Set([ids.b!]));
    expect(view.visible.has(ids.c!)).toBe(false);
    expect(view.visible.has(group)).toBe(false);
  });

  it('starts containers closed when asked, and closes them with Collapse all', () => {
    const { sheet, ids } = flow();
    const group = groupNodes(sheet, [ids.c!], {})!;
    expect(defaultCollapsed(sheet).has(group)).toBe(false);
    sheet.nodes.find((n) => n.id === group)!.defaultCollapsed = true;
    expect(defaultCollapsed(sheet).has(group)).toBe(true);
    expect(allCollapsible(sheet)).toEqual(new Set([group, ids.start, ids.a, ids.b]));
  });

  it('opens the container and branches that hide a step', () => {
    const { sheet, ids } = flow();
    const group = groupNodes(sheet, [ids.c!], {})!;
    const opened = revealStep(sheet, new Set([group, ids.a!]), ids.c!);
    expect(opened.has(group)).toBe(false);
    expect(opened.has(ids.a!)).toBe(false);
    expect(readerView(sheet, opened).visible.has(ids.c!)).toBe(true);
  });
});
