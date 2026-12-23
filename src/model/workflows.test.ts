import { describe, expect, it } from 'vitest';
import { createSheet } from '../format';
import { copyFragment, pasteFragment, pasteOffset } from './clipboard';
import { groupNodes } from './containers';
import { addChild, findNode, makeNode } from './graph';
import { wholeWorkflow, workflowsOf } from './workflows';

/** A goal on its own, then a trigger with one action. */
function sheetWithWorkflow() {
  const sheet = createSheet('Test');
  const goal = makeNode('hubspot.goal', 'Goal', { x: 0, y: 0 });
  const trigger = makeNode('hubspot.trigger', 'Trigger', { x: 300, y: 0 });
  sheet.nodes.push(goal, trigger);
  const action = addChild(sheet, trigger.id, { label: 'Action' });
  return { sheet, ids: [goal.id, trigger.id, action] };
}

describe('several workflows on one sheet', () => {
  it('keeps each goal with its own workflow, before or after it', () => {
    const { sheet, ids } = sheetWithWorkflow();
    const copy = pasteFragment(sheet, copyFragment(sheet, ids)!, { x: 0, y: 0 }, new Set());
    expect(workflowsOf(sheet)).toEqual([ids, copy]);
    expect(wholeWorkflow(sheet, [copy[2]!])).toEqual(copy);
    expect(wholeWorkflow(sheet, [ids[0]!])).toEqual(ids);

    // With each goal last instead.
    const last = ([goal, ...rest]: string[]) => [...rest, goal!];
    sheet.nodes = [...last(ids), ...last(copy)].map((id) => findNode(sheet, id)!);
    expect(workflowsOf(sheet)).toEqual([last(ids), last(copy)]);
  });

  it('takes a group along only when all of its steps are part of the workflow', () => {
    const { sheet, ids } = sheetWithWorkflow();
    const group = groupNodes(sheet, [ids[1]!, ids[2]!], {}, 'group')!;
    expect(new Set(wholeWorkflow(sheet, [ids[1]!]))).toEqual(new Set([group, ...ids]));
    expect(new Set(wholeWorkflow(sheet, [group]))).toEqual(new Set([group, ...ids]));
    const other = makeNode('process', 'Other', { x: 900, y: 0 });
    sheet.nodes.push(other);
    addChild(sheet, other.id);
    other.parentId = group;
    expect(wholeWorkflow(sheet, [ids[1]!])).not.toContain(group);
  });

  it('pastes a workflow beside what is there, and one step just off the original', () => {
    const { sheet, ids } = sheetWithWorkflow();
    const beside = pasteOffset(sheet, copyFragment(sheet, ids)!, {});
    expect(beside.y).toBe(0);
    expect(beside.x).toBeGreaterThan(300 + 160);
    expect(pasteOffset(sheet, copyFragment(sheet, [ids[1]!])!, {})).toEqual({ x: 40, y: 40 });
    // Nothing in the way on another sheet: the steps keep their places.
    const empty = createSheet('Empty');
    expect(pasteOffset(empty, copyFragment(sheet, ids)!, {})).toEqual({ x: 0, y: 0 });
  });
});
