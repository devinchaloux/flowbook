import { describe, expect, it } from 'vitest';
import { createSheet, type NodeType, type SheetData } from '../format';
import { makeNode } from './graph';
import { deleteElements } from './deleteSteps';

/**
 * A sheet from lines such as "Size -Yes-> SMB" or "A -> B", steps in order of appearance.
 * A name ending in "?" is a decision. Ids are the names.
 */
function sheetOf(...lines: string[]): SheetData {
  const sheet = createSheet('Test');
  const step = (name: string) => {
    if (sheet.nodes.some((n) => n.id === name)) return;
    const type: NodeType = name.endsWith('?') ? 'decision' : 'process';
    sheet.nodes.push({ ...makeNode(type, name, { x: 0, y: 0 }), id: name });
  };
  for (const line of lines) {
    const [, source, label, target] = /^(.+?) -(?:(.+)-)?> (.+)$/.exec(line)!;
    step(source!);
    step(target!);
    sheet.edges.push({
      id: line,
      source: source!,
      target: target!,
      ...(label ? { label } : {}),
    });
  }
  return sheet;
}

const flow = (sheet: SheetData) =>
  sheet.edges.map((e) => `${e.source} -${e.label ? `${e.label}-` : ''}> ${e.target}`);
const steps = (sheet: SheetData) => sheet.nodes.map((n) => n.id);
const nothingLeft = { unconnected: [], branches: [] };

describe('deleting a step with one way on', () => {
  it('connects the step before to the step after', () => {
    const sheet = sheetOf('A -> B', 'B -> C', 'C -> D');
    expect(deleteElements(sheet, ['B'])).toEqual(nothingLeft);
    expect(flow(sheet)).toEqual(['A -> C', 'C -> D']);
  });

  it('keeps the label and style of the connector that led to it', () => {
    const sheet = sheetOf('Big? -Yes-> B', 'Big? -No-> X', 'B -then-> C');
    sheet.edges[0]!.style = { line: 'dashed' };
    deleteElements(sheet, ['B']);
    expect(flow(sheet)).toEqual(['Big? -Yes-> C', 'Big? -No-> X']);
    expect(sheet.edges[0]!.style).toEqual({ line: 'dashed' });
  });

  it('takes the label of the way out when it has none, unless it answered a deleted question', () => {
    const plain = sheetOf('A -> B', 'B -after 2 days-> C');
    deleteElements(plain, ['B']);
    expect(flow(plain)).toEqual(['A -after 2 days-> C']);
    const question = sheetOf('A -> B?', 'B? -Yes-> C');
    deleteElements(question, ['B?']);
    expect(flow(question)).toEqual(['A -> C']);
  });

  it('connects every step that led to it', () => {
    const sheet = sheetOf('Q? -Yes-> A', 'Q? -No-> B', 'A -> M', 'B -> M', 'M -> End');
    expect(deleteElements(sheet, ['M'])).toEqual(nothingLeft);
    expect(flow(sheet)).toEqual(['Q? -Yes-> A', 'Q? -No-> B', 'A -> End', 'B -> End']);
  });

  it('closes the gap over several deleted steps, also when their connectors are selected', () => {
    const sheet = sheetOf('A -> B', 'B -> C', 'C -> D');
    expect(deleteElements(sheet, ['B', 'C'], ['A -> B', 'B -> C', 'C -> D'])).toEqual(nothingLeft);
    expect(flow(sheet)).toEqual(['A -> D']);
  });

  it('counts only the branches that stay', () => {
    const sheet = sheetOf('A -> Q?', 'Q? -Yes-> B', 'Q? -No-> C');
    expect(deleteElements(sheet, ['Q?', 'C'])).toEqual(nothingLeft);
    expect(flow(sheet)).toEqual(['A -> B']);
  });

  it('gives the step that moves up the deleted one’s place, with what follows it', () => {
    // Tidy layout draws siblings in file order, so C must stay left of X, and D left of Y.
    const sheet = sheetOf('Q? -Yes-> B', 'Q? -No-> X', 'X -> Y', 'B -> C', 'C -> D');
    deleteElements(sheet, ['B']);
    expect(steps(sheet)).toEqual(['Q?', 'C', 'D', 'X', 'Y']);
    expect(flow(sheet).slice(0, 2)).toEqual(['Q? -Yes-> C', 'Q? -No-> X']);
  });

  it('keeps one connector, with both labels, when two ways now lead to the same step', () => {
    const sheet = sheetOf('Q? -Yes-> B', 'Q? -No-> C', 'B -> C');
    deleteElements(sheet, ['B']);
    expect(flow(sheet)).toEqual(['Q? -Yes / No-> C']);
  });
});

describe('deleting a step with several ways on', () => {
  it('leaves the branches unconnected and says which', () => {
    const sheet = sheetOf('A -> Q?', 'Q? -Yes-> B', 'Q? -No-> C', 'B -> B1', 'C -> C1');
    expect(deleteElements(sheet, ['Q?'])).toEqual({
      unconnected: ['B', 'C'],
      branches: ['B', 'C', 'B1', 'C1'],
    });
    expect(flow(sheet)).toEqual(['B -> B1', 'C -> C1']);
  });

  it('leaves out steps that another branch still leads to', () => {
    const sheet = sheetOf(
      'Start? -Yes-> Q?',
      'Start? -No-> Other',
      'Q? -Yes-> B',
      'Q? -No-> C',
      'B -> Merge',
      'Other -> Merge',
      'Merge -> End',
    );
    expect(deleteElements(sheet, ['Q?'])).toEqual({
      unconnected: ['B', 'C'],
      branches: ['B', 'C'],
    });
    expect(flow(sheet)).toEqual([
      'Start? -No-> Other',
      'B -> Merge',
      'Other -> Merge',
      'Merge -> End',
    ]);
  });

  it('can delete the unconnected branches afterwards', () => {
    const sheet = sheetOf('A -> Q?', 'Q? -Yes-> B', 'Q? -No-> C', 'B -> M', 'C -> M');
    const { branches } = deleteElements(sheet, ['Q?']);
    expect(deleteElements(sheet, branches)).toEqual(nothingLeft);
    expect(steps(sheet)).toEqual(['A']);
  });
});

describe('deleting the first or last step', () => {
  it('connects nothing and says nothing in a plain chain', () => {
    const first = sheetOf('A -> B', 'B -> C');
    expect(deleteElements(first, ['A'])).toEqual(nothingLeft);
    expect(flow(first)).toEqual(['B -> C']);
    const last = sheetOf('A -> B', 'B -> C');
    expect(deleteElements(last, ['C'])).toEqual(nothingLeft);
    expect(flow(last)).toEqual(['A -> B']);
  });

  it('says so when the first step had branches', () => {
    const sheet = sheetOf('Q? -Yes-> B', 'Q? -No-> C');
    expect(deleteElements(sheet, ['Q?']).unconnected).toEqual(['B', 'C']);
  });
});

describe('deleting a step in a loop', () => {
  it('goes on forward, not back', () => {
    const sheet = sheetOf('Start -> Send', 'Send -> Q?', 'Q? -No-> Send', 'Q? -Yes-> End');
    expect(deleteElements(sheet, ['Q?'])).toEqual(nothingLeft);
    expect(flow(sheet)).toEqual(['Start -> Send', 'Send -> End']);
  });

  it('goes on forward when the loop returns further up, even to the first step', () => {
    const sheet = sheetOf('Send -> Wait', 'Wait -> Q?', 'Q? -No-> Send', 'Q? -Yes-> End');
    expect(deleteElements(sheet, ['Q?'])).toEqual(nothingLeft);
    expect(flow(sheet)).toEqual(['Send -> Wait', 'Wait -> End']);
  });

  it('keeps a loop going when a step on its way back is deleted', () => {
    const sheet = sheetOf('Send -> Q?', 'Q? -Yes-> End', 'Q? -No-> Wait', 'Wait -> Send');
    expect(deleteElements(sheet, ['Q?']).unconnected).toEqual(['End', 'Wait']);
    const longer = sheetOf('S -> Send', 'Send -> Q?', 'Q? -No-> Wait', 'Wait -> Send');
    deleteElements(longer, ['Q?']);
    expect(flow(longer)).toEqual(['S -> Send', 'Send -> Wait', 'Wait -> Send']);
  });

  it('never connects a step to itself, or takes the whole flow for a branch', () => {
    const pair = sheetOf('A -> B', 'B -> A');
    expect(deleteElements(pair, ['B'])).toEqual(nothingLeft);
    expect(flow(pair)).toEqual([]);
    const back = sheetOf('A -> Q?', 'Q? -1-> B', 'Q? -2-> C', 'B -> A');
    expect(deleteElements(back, ['Q?'])).toEqual({
      unconnected: ['B', 'C'],
      branches: ['B', 'C'],
    });
  });
});

it('deletes a selected connector without connecting anything else', () => {
  const sheet = sheetOf('A -> B', 'B -> C');
  expect(deleteElements(sheet, [], ['A -> B'])).toEqual(nothingLeft);
  expect(flow(sheet)).toEqual(['B -> C']);
});
