import { describe, expect, it } from 'vitest';
import { createSheet } from '../format';
import { groupNodes } from './containers';
import { quickAddAction } from '../editor/commands';
import {
  addChild,
  addDecisionBranches,
  addBranch,
  moveUnder,
  connect,
  childrenOf,
  flowOf,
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
  it('keeps the branches of a HubSpot question HubSpot steps', () => {
    const sheet = createSheet('Test');
    const ask = makeNode('hubspot.branch', 'In the US?', { x: 0, y: 0 });
    sheet.nodes.push(ask);
    addDecisionBranches(sheet, ask.id);
    expect(sheet.nodes.slice(1).map((n) => n.type)).toEqual(['hubspot.action', 'hubspot.action']);
  });

  it('maps sides to next, before and branches, by flow direction', () => {
    expect(quickAddAction('b', 'down')).toBe('next');
    expect(quickAddAction('t', 'down')).toBe('before');
    expect(quickAddAction('r', 'down')).toBe('branch-after');
    expect(quickAddAction('l', 'down')).toBe('branch-before');
    expect(quickAddAction('r', 'right')).toBe('next');
    expect(quickAddAction('l', 'right')).toBe('before');
    expect(quickAddAction('b', 'right')).toBe('branch-after');
    expect(quickAddAction('t', 'right')).toBe('branch-before');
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

  it('makes room for the new step on a Freeform sheet, moving only what follows', () => {
    const { sheet, start, ask, yes, no } = decisionSheet();
    sheet.layoutMode = 'freeform';
    const y = (id: string) => sheet.nodes.find((n) => n.id === id)!.position.y;
    const before = { start: y(start), ask: y(ask), yes: y(yes), no: y(no) };
    const edge = sheet.edges.find((e) => e.source === ask && e.target === yes)!;
    const added = insertOnEdge(sheet, edge.id);
    expect(y(added)).toBeGreaterThan(before.ask + 56);
    expect(y(yes)).toBeGreaterThan(y(added) + 56);
    expect([y(start), y(ask), y(no)]).toEqual([before.start, before.ask, before.no]);
  });

  it('adds a branch from the step itself, on the chosen side, in file order', () => {
    const { sheet, ask, yes, no } = decisionSheet();
    const left = addBranch(sheet, ask, { side: 'before' });
    expect(childrenOf(sheet, ask)).toEqual([left, yes, no]);
    const ids = sheet.nodes.map((n) => n.id);
    expect(ids.indexOf(left)).toBe(ids.indexOf(yes) - 1);
    const right = addBranch(sheet, ask);
    expect(childrenOf(sheet, ask)).toEqual([left, yes, no, right]);
    expect(childrenOf(sheet, yes)).toEqual([]);
    expect(childrenOf(sheet, addBranch(sheet, yes, { side: 'before' }))).toEqual([]);
    expect(childrenOf(sheet, yes)).toHaveLength(1);
  });

  it('lets nothing lead to a trigger, but an action that enrolls in its workflow', () => {
    const sheet = createSheet('Test');
    const step = makeNode('hubspot.action', 'Send email', { x: 0, y: 0 });
    const trigger = makeNode('hubspot.trigger', 'Form filled', { x: 0, y: 200 });
    const enroll = makeNode('hubspot.action', 'Enroll in Onboarding', { x: 0, y: 100 });
    enroll.hubspot = { actionType: 'Enroll in another workflow' };
    sheet.nodes.push(step, trigger, enroll);
    expect(connect(sheet, step.id, trigger.id)).toBeNull();
    expect(moveUnder(sheet, trigger.id, step.id)).toBe(false);
    const edge = connect(sheet, enroll.id, trigger.id)!;
    expect(edge).not.toBeNull();
    expect(reconnectEdge(sheet, edge.id, step.id, trigger.id)).toBe(false);
    // Added after a step, a trigger starts a flow of its own.
    expect(parentsOf(sheet, addChild(sheet, step.id, { type: 'hubspot.trigger' }))).toEqual([]);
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

  it('boxes one flow of several, and keeps its new steps in the box', () => {
    const { sheet, start } = decisionSheet();
    const other = makeNode('process', 'Elsewhere', { x: 0, y: 0 });
    sheet.nodes.push(other);
    const flow = flowOf(sheet, start);
    expect(flow).toHaveLength(4);
    expect(flow).not.toContain(other.id);
    groupNodes(sheet, flow, {});
    const next = addChild(sheet, start);
    expect(sheet.nodes.find((n) => n.id === next)!.parentId).toBe(sheet.nodes[0]!.id);
  });
});
