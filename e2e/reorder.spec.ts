import type { Page } from '@playwright/test';
import { expect, newWorkbook, node, test, typeLabel } from './fixtures';

/** Dragging a step to another place in a straight run, on a Tidy sheet. */

async function settled(page: Page) {
  await expect(page.locator('.canvas')).toHaveAttribute('data-layout', 'idle');
  await page.waitForTimeout(250);
}
async function run(page: Page, labels: string[]) {
  await newWorkbook(page);
  await page.getByRole('button', { name: /^A process/ }).click();
  for (const [i, label] of labels.entries()) {
    if (i) await page.keyboard.press('Enter');
    await typeLabel(page, label);
    await settled(page);
  }
  await page.keyboard.press('Escape');
}
const boxOf = async (page: Page, label: string) => {
  const box = (await node(page, label).boundingBox())!;
  return { ...box, x: box.x + box.width / 2, bottom: box.y + box.height };
};
/** Steps from top to bottom, which in a straight run is their order. */
async function order(page: Page, labels: string[]) {
  const tops = await Promise.all(labels.map(async (l) => [(await boxOf(page, l)).y, l] as const));
  return tops.sort((a, b) => a[0] - b[0]).map(([, l]) => l);
}
async function lift(page: Page, label: string, to: { x: number; y: number }) {
  const from = await boxOf(page, label);
  await page.mouse.move(from.x - 30, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
}
const four = ['One', 'Two', 'Three', 'Four'];

test('drops a step between two others, up or down, and Undo puts it back', async ({ page }) => {
  await run(page, four);
  const gap = { x: (await boxOf(page, 'One')).x, y: (await boxOf(page, 'One')).bottom + 32 };
  await lift(page, 'Four', gap);
  await expect(page.locator('.react-flow__edge[data-drop-target]')).toHaveCount(1);
  // Held there, the connector stays under the pointer.
  await page.mouse.move(gap.x + 6, gap.y + 2, { steps: 4 });
  await expect(page.locator('.react-flow__edge[data-drop-target]')).toHaveCount(1);
  await page.mouse.up();
  await expect(page.locator('[data-drop-target]')).toHaveCount(0);
  await settled(page);
  expect(await order(page, four)).toEqual(['One', 'Four', 'Two', 'Three']);
  await expect(page.locator('.react-flow__edge')).toHaveCount(3);

  await page.keyboard.press('Control+z');
  await settled(page);
  expect(await order(page, four)).toEqual(four);

  const lower = await boxOf(page, 'Three');
  await lift(page, 'Two', { x: lower.x, y: lower.bottom + 32 });
  await page.mouse.up();
  await settled(page);
  expect(await order(page, four)).toEqual(['One', 'Three', 'Two', 'Four']);
});

test('drops a step on another, past the end and before the start', async ({ page }) => {
  await run(page, four);
  const one = await boxOf(page, 'One');
  await lift(page, 'Three', { x: one.x, y: one.y + one.height / 2 });
  await expect(page.locator('.react-flow__node[data-drop-target]')).toHaveCount(1);
  await page.mouse.up();
  await settled(page);
  expect(await order(page, four)).toEqual(['One', 'Three', 'Two', 'Four']);

  const last = await boxOf(page, 'Four');
  await lift(page, 'Three', { x: last.x, y: last.bottom + 40 });
  await page.mouse.up();
  await settled(page);
  expect(await order(page, four)).toEqual(['One', 'Two', 'Four', 'Three']);

  const first = await boxOf(page, 'One');
  await lift(page, 'Four', { x: first.x, y: first.y - 40 });
  await page.mouse.up();
  await settled(page);
  expect(await order(page, four)).toEqual(['Four', 'One', 'Two', 'Three']);
  await expect(page.locator('.react-flow__edge')).toHaveCount(3);
});

test('moves a step into a branch, which keeps its label', async ({ page }) => {
  await run(page, ['Start', 'Check', 'Large?']);
  await node(page, 'Large?').click();
  await page.keyboard.press('Enter');
  await typeLabel(page, 'Big');
  await settled(page);
  const label = (await page.locator('.edge-label', { hasText: 'Yes' }).boundingBox())!;
  await lift(page, 'Check', { x: label.x + label.width / 2, y: label.y + label.height / 2 });
  await expect(page.locator('.react-flow__edge[data-drop-target]')).toHaveCount(1);
  await page.mouse.up();
  await settled(page);
  const all = ['Start', 'Large?', 'Check', 'Big'];
  expect(await order(page, all)).toEqual(all);
  await expect(page.locator('.edge-label')).toHaveText(['Yes', 'No']);
  await expect(page.locator('.react-flow__edge')).toHaveCount(4);
});
