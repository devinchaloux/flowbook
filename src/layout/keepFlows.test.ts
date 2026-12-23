import { expect, test } from 'vitest';
import { createSheet, type SheetData } from '../format';
import { makeNode, type Sizes } from '../model/graph';
import { computeLayout } from './elkLayout';

const SIZE = { width: 160, height: 48 };

function sheetOf(places: Record<string, [number, number]>, links: [string, string][]): SheetData {
  const sheet = createSheet('Test', 'flowchart');
  sheet.nodes = Object.entries(places).map(([id, [x, y]]) => ({
    ...makeNode('process', id, { x, y }),
    id,
  }));
  sheet.edges = links.map(([source, target]) => ({ id: `${source}-${target}`, source, target }));
  return sheet;
}
const lay = (sheet: SheetData, anchor?: string) => {
  const sizes: Sizes = Object.fromEntries(sheet.nodes.map((n) => [n.id, SIZE]));
  return computeLayout(sheet, sizes, anchor, { keep: true });
};

test('arranges each flow where it is, and leaves loose steps alone', async () => {
  const laid = await lay(
    sheetOf({ a: [0, 0], b: [37, 300], c: [700, 500], d: [500, 500], note: [400, 20] }, [
      ['a', 'b'],
      ['c', 'd'],
    ]),
    'a',
  );
  expect(laid.a).toMatchObject({ x: 0, y: 0 });
  expect(laid.b!.x).toBe(0);
  expect(laid.c).toMatchObject({ x: 700, y: 500 });
  expect(laid.d!.x).toBe(700);
  expect(laid.note).toMatchObject({ x: 400, y: 20 });
});

test('a loose step in the way moves aside, not the flow, even when it is the one held', async () => {
  const sheet = sheetOf({ a: [0, 0], b: [0, 112], note: [60, 10] }, [['a', 'b']]);
  const laid = await lay(sheet, 'note');
  expect(laid.a).toMatchObject({ x: 0, y: 0 });
  expect(laid.note).toMatchObject({ x: SIZE.width + 24, y: 10 });
});
