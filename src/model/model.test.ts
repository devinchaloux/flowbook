import { describe, expect, it } from 'vitest';
import { createSheet, type SheetData } from '../format';
import { alignNodes, distributeNodes } from './align';
import { copyFragment, parseFragment, pasteFragment, serializeFragment } from './clipboard';
import {
  addChild,
  addDecisionBranches,
  addSibling,
  childrenOf,
  connect,
  makeNode,
  parentsOf,
  stepsOverlap,
} from './graph';
import { deleteElements } from './deleteSteps';
import { nearestInDirection } from './navigation';

function sheetWithRoot(): { sheet: SheetData; root: string } {
  const sheet = createSheet('Test');
  const root = makeNode('terminal', 'Start', { x: 0, y: 0 });
  sheet.nodes.push(root);
  return { sheet, root: root.id };
}

describe('graph operations', () => {
  it('adds a connected child below its parent', () => {
    const { sheet, root } = sheetWithRoot();
    const child = addChild(sheet, root, { label: 'Step' });
    expect(childrenOf(sheet, root)).toEqual([child]);
    const node = sheet.nodes.find((n) => n.id === child)!;
    expect(node.position.y).toBeGreaterThan(0);
    expect(node.type).toBe('process');
  });

  it('places further children beside the first, and to the right in left-right sheets', () => {
    const { sheet, root } = sheetWithRoot();
    const a = addChild(sheet, root);
    const b = addChild(sheet, root);
    const pa = sheet.nodes.find((n) => n.id === a)!.position;
    const pb = sheet.nodes.find((n) => n.id === b)!.position;
    expect(pb.y).toBe(pa.y);
    expect(pb.x).toBeGreaterThan(pa.x);

    sheet.layoutDirection = 'right';
    const c = addChild(sheet, a);
    expect(sheet.nodes.find((n) => n.id === c)!.position.x).toBeGreaterThan(pa.x);
  });

  it('adds a sibling under the same parent, keeping its type', () => {
    const { sheet, root } = sheetWithRoot();
    const a = addChild(sheet, root, { type: 'decision' });
    const b = addSibling(sheet, a);
    expect(parentsOf(sheet, b)).toEqual([root]);
    expect(sheet.nodes.find((n) => n.id === b)!.type).toBe('decision');
  });

  it('adds an unconnected sibling next to a root node', () => {
    const { sheet, root } = sheetWithRoot();
    const b = addSibling(sheet, root);
    expect(parentsOf(sheet, b)).toEqual([]);
    expect(sheet.nodes).toHaveLength(2);
  });

  it('gives a decision Yes and No branches', () => {
    const { sheet, root } = sheetWithRoot();
    const [yes, no] = addDecisionBranches(sheet, root);
    const labels = sheet.edges.map((e) => [e.target, e.label]);
    expect(labels).toEqual([
      [yes, 'Yes'],
      [no, 'No'],
    ]);
  });

  it('uses HubSpot actions for children in HubSpot workflow sheets', () => {
    const { sheet, root } = sheetWithRoot();
    sheet.kind = 'hubspotWorkflow';
    const child = addChild(sheet, root);
    expect(sheet.nodes.find((n) => n.id === child)!.type).toBe('hubspot.action');
  });

  it('deletes nodes with their connectors', () => {
    const { sheet, root } = sheetWithRoot();
    const a = addChild(sheet, root);
    deleteElements(sheet, [a]);
    expect(sheet.nodes).toHaveLength(1);
    expect(sheet.edges).toHaveLength(0);
  });

  it('does not connect a node to itself or twice', () => {
    const { sheet, root } = sheetWithRoot();
    const a = addChild(sheet, root);
    expect(connect(sheet, root, a)).toBeNull();
    expect(connect(sheet, a, a)).toBeNull();
    expect(connect(sheet, a, root)).not.toBeNull();
    expect(sheet.edges).toHaveLength(2);
  });
});

describe('stepsOverlap', () => {
  const sheetWith = (...at: [number, number][]) => {
    const sheet = createSheet('Test');
    sheet.nodes = at.map(([x, y], i) => ({
      id: `n${i}`,
      type: 'process',
      label: '',
      details: '',
      position: { x, y },
    }));
    return sheet;
  };
  const box = { width: 100, height: 50 };
  const sizes = { n0: box, n1: box, n2: box };

  it('is false for steps that are apart or only touch', () => {
    expect(stepsOverlap(sheetWith([0, 0], [100, 0], [0, 50]), sizes)).toBe(false);
  });

  it('is true once a step has grown into another, in any order', () => {
    expect(stepsOverlap(sheetWith([0, 50], [300, 0], [0, 0]), sizes)).toBe(false);
    const taller = { ...sizes, n2: { width: 100, height: 60 } };
    expect(stepsOverlap(sheetWith([0, 50], [300, 0], [0, 0]), taller)).toBe(true);
  });

  it('leaves out groups, which surround their steps', () => {
    const sheet = sheetWith([0, 0], [10, 10]);
    sheet.nodes[0]!.type = 'container';
    expect(stepsOverlap(sheet, sizes)).toBe(false);
  });
});

describe('arrow-key navigation', () => {
  it('moves to the nearest node in each direction', () => {
    const { sheet, root } = sheetWithRoot();
    const [yes, no] = addDecisionBranches(sheet, root);
    expect(nearestInDirection(sheet, {}, root, 'down')).toBe(yes);
    expect(nearestInDirection(sheet, {}, yes, 'right')).toBe(no);
    expect(nearestInDirection(sheet, {}, no, 'left')).toBe(yes);
    expect(nearestInDirection(sheet, {}, yes, 'up')).toBe(root);
    expect(nearestInDirection(sheet, {}, root, 'up')).toBeNull();
  });
});

describe('align and distribute', () => {
  it('aligns left edges and centers', () => {
    const sheet = createSheet('Align');
    const a = makeNode('process', 'A', { x: 10, y: 0 });
    const b = makeNode('process', 'B', { x: 50, y: 100 });
    sheet.nodes.push(a, b);
    const sizes = { [a.id]: { width: 100, height: 40 }, [b.id]: { width: 200, height: 40 } };
    alignNodes(sheet, [a.id, b.id], sizes, 'left');
    expect(sheet.nodes.map((n) => n.position.x)).toEqual([10, 10]);
    alignNodes(sheet, [a.id, b.id], sizes, 'center');
    expect(sheet.nodes[0]!.position.x + 50).toBe(sheet.nodes[1]!.position.x + 100);
  });

  it('distributes nodes evenly', () => {
    const sheet = createSheet('Distribute');
    const nodes = [0, 30, 300].map((x, i) => makeNode('process', String(i), { x, y: 0 }));
    sheet.nodes.push(...nodes);
    distributeNodes(
      sheet,
      nodes.map((n) => n.id),
      {},
      'horizontal',
    );
    expect(sheet.nodes.map((n) => n.position.x)).toEqual([0, 150, 300]);
  });
});

describe('clipboard', () => {
  it('copies nodes with the connectors between them and pastes fresh copies', () => {
    const { sheet, root } = sheetWithRoot();
    const a = addChild(sheet, root, { label: 'A' });
    addChild(sheet, a, { label: 'B' });
    const fragment = copyFragment(sheet, [a, sheet.nodes[2]!.id])!;
    expect(fragment.nodes).toHaveLength(2);
    expect(fragment.edges).toHaveLength(1);

    const text = serializeFragment(fragment);
    const parsed = parseFragment(text)!;
    const target = createSheet('Other');
    const ids = pasteFragment(target, parsed, { x: 40, y: 40 }, new Set([target.id]));
    expect(ids).toHaveLength(2);
    expect(ids).not.toContain(a);
    expect(target.edges[0]!.source).toBe(ids[0]);
    expect(target.nodes[0]!.position.x).toBe(sheet.nodes[1]!.position.x + 40);
  });

  it('drops links to sheets that do not exist where it is pasted', () => {
    const { sheet, root } = sheetWithRoot();
    sheet.nodes[0]!.linkToSheetId = 'somewhere-else';
    const fragment = copyFragment(sheet, [root])!;
    const target = createSheet('Other');
    pasteFragment(target, fragment, { x: 0, y: 0 }, new Set([target.id]));
    expect(target.nodes[0]!.linkToSheetId).toBeUndefined();
  });

  it('ignores clipboard text that is not a Flowbook fragment', () => {
    expect(parseFragment('hello')).toBeNull();
    expect(parseFragment('{"kind":"other"}')).toBeNull();
  });
});
