import { describe, expect, it } from 'vitest';
import { createSheet } from '../format';
import { quickAddAction } from '../editor/commands';
import {
  addChild,
  addDecisionBranches,
  addSibling,
  childrenOf,
  insertBefore,
  insertOnEdge,
  makeNode,
  parentsOf,
  reconnectEdge,
} from './graph';

function decisionSheet() {
  const sheet = createSheet('Test');
  const start = makeNode('terminal', 'Start', { x: 0, y: 0 });
  sheet.nodes.push(start);
  const ask = addChild(sheet, start.id, { type: 'decision', label: 'Lead?' });
  const [yes, no] = addDecisionBranches(sheet, ask);
  return { sheet, start: start.id, ask, yes, no };
}

describe('the "+" on each side of a step', () => {
  it('maps sides to next, before and beside, by flow direction', () => {
    expect(quickAddAction('b', 'down')).toBe('next');
    expect(quickAddAction('t', 'down')).toBe('before');
    expect(quickAddAction('r', 'down')).toBe('beside-after');
    expect(quickAddAction('l', 'down')).toBe('beside-before');
    expect(quickAddAction('r', 'right')).toBe('next');
    expect(quickAddAction('l', 'right')).toBe('before');
    expect(quickAddAction('b', 'right')).toBe('beside-after');
    expect(quickAddAction('t', 'right')).toBe('beside-before');
  });

  it('inserts a step before one, keeping the connector label on the way in', () => {
    const { sheet, ask, yes } = decisionSheet();
    const added = insertBefore(sheet, yes);
    expect(parentsOf(sheet, added)).toEqual([ask]);
    expect(childrenOf(sheet, added)).toEqual([yes]);
    expect(parentsOf(sheet, yes)).toEqual([added]);
    expect(sheet.edges.find((e) => e.target === added)?.label).toBe('Yes');
    expect(sheet.edges.find((e) => e.source === added)?.label).toBeUndefined();
  });

  it('adds a step on one connector, leaving the others to the same step alone', () => {
    const { sheet, ask, yes, no } = decisionSheet();
    sheet.edges.push({ id: 'merge', source: no, target: yes });
    const edge = sheet.edges.find((e) => e.source === ask && e.target === yes)!;
    edge.style = { line: 'dashed' };
    const added = insertOnEdge(sheet, edge.id);
    expect(childrenOf(sheet, ask)).toEqual([added, no]);
    expect(parentsOf(sheet, yes)).toEqual([no, added]);
    expect(edge.label).toBe('Yes');
    const onward = sheet.edges.find((e) => e.source === added)!;
    expect(onward.label).toBeUndefined();
    expect(onward.style).toEqual({ line: 'dashed' });
  });

  it('puts a step beside another on the chosen side, in file order', () => {
    const { sheet, ask, yes, no } = decisionSheet();
    const left = addSibling(sheet, no, { side: 'before' });
    expect(childrenOf(sheet, ask)).toEqual([yes, left, no]);
    const ids = sheet.nodes.map((n) => n.id);
    expect(ids.indexOf(left)).toBe(ids.indexOf(no) - 1);
    const right = addSibling(sheet, yes);
    expect(childrenOf(sheet, ask)).toEqual([yes, left, no, right]);
  });

  it('a step with nothing before it gets an unconnected neighbor', () => {
    const { sheet, start } = decisionSheet();
    const beside = addSibling(sheet, start, { side: 'before' });
    expect(parentsOf(sheet, beside)).toEqual([]);
    expect(sheet.nodes[0]!.id).toBe(beside);
  });
});

describe('re-attaching a connector', () => {
  it('moves either end to another step', () => {
    const { sheet, ask, yes, no, start } = decisionSheet();
    const edge = sheet.edges.find((e) => e.target === yes)!;
    expect(reconnectEdge(sheet, edge.id, ask, no)).toBe(false); // already connected
    expect(reconnectEdge(sheet, edge.id, ask, ask)).toBe(false); // a loop
    expect(reconnectEdge(sheet, edge.id, start, yes)).toBe(true);
    expect(parentsOf(sheet, yes)).toEqual([start]);
    expect(edge.label).toBe('Yes');
  });
});
