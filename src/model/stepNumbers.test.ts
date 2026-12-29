import { describe, expect, it } from 'vitest';
import { createSheet, type NodeType, type SheetData } from '../format';
import { stepNumbered, stepNumbers } from './stepNumbers';
import { searchSheet } from './visibility';

type Spec = [id: string, x: number, y: number, type?: NodeType];

function sheetOf(steps: Spec[], links: string[]): SheetData {
  return {
    ...createSheet('Test'),
    numbered: true,
    nodes: steps.map(([id, x, y, type = 'process']) => ({
      id,
      type,
      label: `Label ${id}`,
      details: '',
      position: { x, y },
    })),
    edges: links.map((link) => {
      const [source, target] = link.split('>') as [string, string];
      return { id: link, source, target };
    }),
  };
}
/** Step ids in the order they are numbered. */
const order = (sheet: SheetData) => [...stepNumbers(sheet).keys()].join(' ');

describe('step numbers', () => {
  it('counts a branch to its end before the next, and goes on where they meet', () => {
    const sheet = sheetOf(
      [
        ['start', 100, 0],
        ['q', 100, 100],
        ['no', 200, 200],
        ['yes', 0, 200],
        ['yes2', 0, 300],
        ['end', 100, 400],
      ],
      ['start>q', 'q>no', 'q>yes', 'yes>yes2', 'yes2>end', 'no>end'],
    );
    expect(order(sheet)).toBe('start q yes yes2 no end');
  });

  it('is not held up by a loop, or by a flow that is all loop', () => {
    expect(
      order(
        sheetOf(
          [
            ['a', 0, 0],
            ['b', 0, 100],
            ['c', 0, 200],
          ],
          ['a>b', 'b>c', 'c>b', 'b>b'],
        ),
      ),
    ).toBe('a b c');
    expect(
      order(
        sheetOf(
          [
            ['a', 0, 0],
            ['b', 0, 100],
          ],
          ['a>b', 'b>a'],
        ),
      ),
    ).toBe('a b');
  });

  it('leaves out notes and groups, and puts steps on their own last', () => {
    const sheet = sheetOf(
      [
        ['goal', 0, 0, 'hubspot.goal'],
        ['box', 0, 0, 'container'],
        ['memo', 0, 0, 'note'],
        ['a', 200, 0],
        ['b', 200, 100],
        ['other', 400, 0],
        ['other2', 400, 100],
      ],
      ['a>b', 'other>other2'],
    );
    expect(order(sheet)).toBe('a b other other2 goal');
  });

  it('has none while the sheet does not show them', () => {
    const sheet = sheetOf([['a', 0, 0]], []);
    delete sheet.numbered;
    expect(stepNumbers(sheet).size).toBe(0);
    expect(stepNumbered(sheet, '1')).toBeUndefined();
  });

  it('finds a step by its number, before steps that mention it', () => {
    const sheet = sheetOf(
      [
        ['a', 0, 0],
        ['b', 0, 100],
      ],
      ['a>b'],
    );
    sheet.nodes[0]!.label = 'Wait 2 days';
    expect(searchSheet(sheet, '2')).toEqual(['b', 'a']);
    expect(searchSheet(sheet, 'step 2')).toEqual(['b']);
    expect(searchSheet(sheet, '#1')).toEqual(['a']);
  });
});
