import { describe, expect, it } from 'vitest';
import { createSheet } from '../format';
import {
  addChild,
  childrenOf,
  descendantsOf,
  makeNode,
  moveUnder,
  parentsOf,
  reorderSibling,
} from './graph';

/** Start > A, B, C, and A > A1. */
function tree() {
  const sheet = createSheet('Test');
  const start = makeNode('terminal', 'Start', { x: 0, y: 0 });
  sheet.nodes.push(start);
  const [a, b, c] = ['A', 'B', 'C'].map((label) => addChild(sheet, start.id, { label }));
  const a1 = addChild(sheet, a!, { label: 'A1' });
  return { sheet, start: start.id, a: a!, b: b!, c: c!, a1 };
}

describe('dragging steps in Tidy layout', () => {
  it('finds every step that follows one', () => {
    const { sheet, start, a, b, c, a1 } = tree();
    expect(descendantsOf(sheet, start)).toEqual(new Set([a, b, c, a1]));
    expect(descendantsOf(sheet, a)).toEqual(new Set([a1]));
  });

  it('drops a step onto another: it follows that one, last, bringing its own steps', () => {
    const { sheet, start, a, b, c, a1 } = tree();
    expect(moveUnder(sheet, a, c)).toBe(true);
    expect(parentsOf(sheet, a)).toEqual([c]);
    expect(childrenOf(sheet, start)).toEqual([b, c]);
    expect(childrenOf(sheet, a)).toEqual([a1]);
    const ids = sheet.nodes.map((n) => n.id);
    expect(ids.indexOf(a)).toBe(ids.indexOf(c) + 1);
  });

  it('refuses a drop that would make a loop or change nothing', () => {
    const { sheet, start, a, a1 } = tree();
    expect(moveUnder(sheet, a, a1)).toBe(false);
    expect(moveUnder(sheet, start, a)).toBe(false);
    expect(moveUnder(sheet, a, start)).toBe(false);
    expect(moveUnder(sheet, a, a)).toBe(false);
  });

  it('reorders a step among the steps beside it, in the file too', () => {
    const { sheet, start, a, b, c } = tree();
    expect(reorderSibling(sheet, c, a)).toBe(true);
    expect(childrenOf(sheet, start)).toEqual([c, a, b]);
    const ids = sheet.nodes.map((n) => n.id);
    expect(ids.indexOf(c)).toBeLessThan(ids.indexOf(a));
    expect(reorderSibling(sheet, c, null)).toBe(true);
    expect(childrenOf(sheet, start)).toEqual([a, b, c]);
    expect(reorderSibling(sheet, c, null)).toBe(false);
    expect(reorderSibling(sheet, start, null)).toBe(false);
  });
});
