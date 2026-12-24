import { expect, test } from 'vitest';
import { createSheet, type SheetData } from '../format';
import { makeNode, type Sizes } from '../model/graph';
import { computeLayout } from './elkLayout';
import { keepFlows } from './keepFlows';

function sheetOf(
  ids: string[],
  links: [string, string][],
  inside: Record<string, string> = {},
  style?: 'lane',
): SheetData {
  const sheet = createSheet('Test', 'flowchart');
  const boxes = [...new Set(Object.values(inside))];
  sheet.nodes = [
    ...boxes.map((id, i) => ({
      ...makeNode('container', id, { x: i * 400, y: 0 }),
      id,
      ...(style ? { containerStyle: style } : {}),
    })),
    ...ids.map((id) => ({
      ...makeNode('process', id, { x: 0, y: 0 }),
      id,
      ...(inside[id] ? { parentId: inside[id] } : {}),
    })),
  ];
  sheet.edges = links.map(([source, target]) => ({ id: `${source}-${target}`, source, target }));
  return sheet;
}
const sizesOf = (sheet: SheetData, tall: Record<string, number> = {}): Sizes =>
  Object.fromEntries(sheet.nodes.map((n) => [n.id, { width: 160, height: tall[n.id] ?? 48 }]));

test('in swimlanes, a way back to the first step leaves it first', async () => {
  const sheet = sheetOf(
    ['draft', 'check', 'review', 'sign'],
    [
      ['draft', 'check'],
      ['check', 'review'],
      ['check', 'sign'],
      ['review', 'draft'],
    ],
    { review: 'finance', draft: 'sales', sign: 'sales' },
    'lane',
  );
  const p = await computeLayout(sheet, sizesOf(sheet));
  expect(p.draft!.y).toBeLessThan(p.check!.y);
  expect(p.check!.y).toBeLessThan(p.review!.y);
});

test('branches start level, whatever their length and the height of their steps', async () => {
  const sheet = sheetOf(
    ['ask', 'long', 'longer', 'short', 'tall', 'end'],
    [
      ['ask', 'long'],
      ['ask', 'short'],
      ['ask', 'tall'],
      ['long', 'longer'],
      ['longer', 'end'],
      ['short', 'end'],
      ['tall', 'end'],
    ],
  );
  const p = await computeLayout(sheet, sizesOf(sheet, { tall: 100 }));
  expect(p.short!.y).toBe(p.long!.y);
  expect(p.tall!.y).toBe(p.long!.y);
});

test('steps in a group that are not connected to each other sit side by side', async () => {
  const sheet = sheetOf(
    ['a', 'b', 'c', 'next'],
    [
      ['a', 'next'],
      ['b', 'next'],
      ['c', 'next'],
    ],
    { a: 'g', b: 'g', c: 'g' },
  );
  const p = await computeLayout(sheet, sizesOf(sheet));
  expect(new Set([p.a!.y, p.b!.y, p.c!.y]).size).toBe(1);
  expect(p.a!.x).toBeLessThan(p.b!.x);
  expect(p.b!.x).toBeLessThan(p.c!.x);
  // The group holds them all.
  expect(p.g!.x + p.g!.width!).toBeGreaterThan(p.c!.x + 160);
  expect(p.next!.y).toBeGreaterThan(p.g!.y + p.g!.height!);
});

test('loose steps that make way keep their order', () => {
  const sheet = sheetOf(['a', 'b', 'left', 'right'], [['a', 'b']]);
  const at = { a: [400, 0], b: [400, 100], left: [230, 100], right: [390, 100] } as const;
  for (const n of sheet.nodes) {
    const [x, y] = at[n.id as keyof typeof at];
    n.position = { x, y };
  }
  const laid = Object.fromEntries(sheet.nodes.map((n) => [n.id, { ...n.position }]));
  const p = keepFlows(sheet, laid, sizesOf(sheet), 'a');
  expect(p.right!.x + 160).toBeLessThanOrEqual(400);
  expect(p.left!.x + 160).toBeLessThanOrEqual(p.right!.x);
});
