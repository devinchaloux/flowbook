import { describe, expect, it } from 'vitest';
import type { SheetData } from '../format';
import { createSheet } from '../format';
import {
  changedSteps,
  collapsibleSteps,
  hiddenAfter,
  positionsOf,
  revealAll,
  shownSheet,
} from './branches';
import { makeNode } from './graph';

/** "a>b" pairs become steps in the order they are named, 100 apart down the page. */
function sheetOf(...links: string[]): SheetData {
  const sheet = createSheet('Test', 'flowchart');
  for (const link of links) {
    const [source, target] = link.split('>') as [string, string];
    for (const id of [source, target]) {
      if (!id || sheet.nodes.some((n) => n.id === id)) continue;
      sheet.nodes.push({ ...makeNode('process', id, { x: 0, y: sheet.nodes.length * 100 }), id });
    }
    if (target) sheet.edges.push({ id: link, source, target });
  }
  return sheet;
}
const collapsed = (...ids: string[]) => ({ collapsed: new Set(ids), placed: null });
const ids = (sheet: SheetData) => sheet.nodes.map((n) => n.id);

describe('collapsibleSteps', () => {
  it('leaves out steps that would hide nothing of their own', () => {
    // Both b and c lead to d, so neither hides it alone; a hides everything.
    expect([...collapsibleSteps(sheetOf('a>b', 'a>c', 'b>d', 'c>d', 'c>e'))]).toEqual(['a', 'c']);
  });

  it('copes with loops', () => {
    expect([...collapsibleSteps(sheetOf('a>b', 'b>c', 'c>a'))]).toEqual(['a', 'b']);
    expect([...collapsibleSteps(sheetOf('a>b', 'b>c', 'c>b'))]).toEqual(['a', 'b']);
  });
});

describe('shownSheet', () => {
  it('is the sheet itself with nothing collapsed', () => {
    const sheet = sheetOf('a>b');
    expect(shownSheet(sheet, undefined).sheet).toBe(sheet);
    expect(shownSheet(sheet, collapsed()).sheet).toBe(sheet);
  });

  it('hides a branch and its connectors, and counts it', () => {
    const { sheet, hiddenBy, partial } = shownSheet(
      sheetOf('a>b', 'b>c', 'c>d', 'a>e'),
      collapsed('b'),
    );
    expect(ids(sheet)).toEqual(['a', 'b', 'e']);
    expect(sheet.edges.map((e) => e.id)).toEqual(['a>b', 'a>e']);
    expect(hiddenBy.get('b')).toBe(2);
    expect(partial).toBe(true);
  });

  it('keeps a step on screen while another route leads to it', () => {
    const { sheet } = shownSheet(sheetOf('a>b', 'a>c', 'b>d', 'c>d', 'c>e'), collapsed('c'));
    expect(ids(sheet)).toEqual(['a', 'b', 'c', 'd']);
    expect(sheet.edges.map((e) => e.id)).toEqual(['a>b', 'a>c', 'b>d']);
  });

  it('ignores a collapsed step that has nothing left to hide', () => {
    expect(shownSheet(sheetOf('a>b'), collapsed('b')).partial).toBe(false);
  });

  it('hides a group once all its steps are hidden', () => {
    const sheet = sheetOf('a>b', 'b>c');
    sheet.nodes.unshift({ ...makeNode('container', 'g', { x: 0, y: 0 }), id: 'g' });
    for (const n of sheet.nodes) if (n.id === 'b' || n.id === 'c') n.parentId = 'g';
    expect(ids(shownSheet(sheet, collapsed('b')).sheet)).toEqual(['g', 'a', 'b']);
    expect(ids(shownSheet(sheet, collapsed('a')).sheet)).toEqual(['a']);
  });

  it('draws steps at their places, and new ones beside a step they connect to', () => {
    const sheet = sheetOf('a>b', 'b>c');
    const placed = { a: { x: 500, y: 0 }, b: { x: 500, y: 60 } };
    const shown = shownSheet(sheet, { collapsed: new Set(), placed });
    // c is 100 below b in the sheet.
    expect(positionsOf(shown.sheet).c).toEqual({ x: 500, y: 160 });
    expect(sheet.nodes[2]!.position).toEqual({ x: 0, y: 200 });
    // On Freeform sheets steps are always where the sheet has them.
    const free = shownSheet(
      { ...sheet, layoutMode: 'freeform' },
      { collapsed: new Set(['b']), placed },
    );
    expect(positionsOf(free.sheet).a).toEqual({ x: 0, y: 0 });
  });
});

describe('revealing and moving', () => {
  it('opens only the branches in the way', () => {
    const sheet = sheetOf('a>b', 'b>c', 'a>d', 'd>e');
    expect([...revealAll(sheet, new Set(['a', 'b', 'd']), ['c'])]).toEqual(['d']);
  });

  it('finds the steps a collapsed one carries along', () => {
    const sheet = sheetOf('a>b', 'b>c', 'c>d', 'a>e');
    const shown = shownSheet(sheet, collapsed('b'));
    expect(hiddenAfter(sheet, shown, ['b'])).toEqual(['c', 'd']);
    expect(hiddenAfter(sheet, shown, ['a'])).toEqual([]);
  });

  it('tells changed steps from moved ones', () => {
    const before = sheetOf('a>b', 'b>c');
    const after = structuredClone(before);
    after.nodes[0]!.position = { x: 9, y: 9 };
    expect(changedSteps(before, after)).toEqual([]);
    after.nodes[2]!.label = 'Renamed';
    expect(changedSteps(before, after)).toEqual(['c']);
  });
});
