import { describe, expect, it } from 'vitest';
import { createSheet, type FlowNodeData } from '../format';
import { leaveStandIns, standInsFor, swapStandIns } from './dragCopy';

const step = (id: string, x: number, parentId?: string): FlowNodeData => ({
  id,
  type: 'process',
  label: id,
  details: '',
  position: { x, y: 0 },
  ...(parentId ? { parentId } : {}),
});
const edge = (id: string, source: string, target: string) => ({ id, source, target, label: '' });

/** A group holding "b" and "c", with "a" before it. */
const sheet = {
  ...createSheet('Test'),
  nodes: [
    { ...step('g', 90), type: 'container' as const },
    step('a', 0),
    step('b', 100, 'g'),
    step('c', 200, 'g'),
  ],
  edges: [edge('ab', 'a', 'b'), edge('bc', 'b', 'c')],
};

describe('copying by dragging', () => {
  it('leaves the original alone, and copies one step without its connectors', () => {
    const standIns = standInsFor(sheet, ['b']);
    const during = leaveStandIns(sheet, standIns);
    // The dragged step is loose while it moves.
    expect(during.edges.some((e) => e.source === 'b' || e.target === 'b')).toBe(false);
    during.nodes.find((n) => n.id === 'b')!.position = { x: 500, y: 0 };

    const after = swapStandIns(during, standIns);
    expect(after.nodes.slice(0, 4)).toEqual(sheet.nodes);
    expect(after.edges).toEqual(sheet.edges);
    const copy = after.nodes[4]!;
    expect(copy).toMatchObject({ id: standIns.get('b'), label: 'b', position: { x: 500 } });
    expect(copy.parentId).toBeUndefined();
  });

  it('copies a group with its steps and the connectors between them', () => {
    const standIns = standInsFor(sheet, ['g']);
    const after = swapStandIns(leaveStandIns(sheet, standIns), standIns);
    expect(after.nodes.slice(0, 4)).toEqual(sheet.nodes);
    expect(after.nodes).toHaveLength(7);
    expect(after.nodes.filter((n) => n.parentId === standIns.get('g'))).toHaveLength(2);
    expect(after.edges.slice(0, 2)).toEqual(sheet.edges);
    expect(after.edges.slice(2)).toMatchObject([
      { source: standIns.get('b'), target: standIns.get('c') },
    ]);
  });
});
