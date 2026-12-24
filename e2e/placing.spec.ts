import {
  autoArrange,
  expect,
  menu,
  newWorkbook,
  node,
  nodes,
  still,
  test,
  typeLabel,
} from './fixtures';
import type { Page } from '@playwright/test';

/** Steps go, and stay, where someone used to other diagram tools would expect. */

const plus = (page: Page, label: string, action: string) =>
  node(page, label).locator('xpath=..').locator(`[data-quick-add="${action}"]`);

const box = async (page: Page, label: string) => (await node(page, label).boundingBox())!;
const middle = async (page: Page, label: string) => {
  const b = await box(page, label);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

/** Drag a step, and say where its middle was when it was let go. */
async function drag(page: Page, label: string, by: { x: number; y: number }) {
  const from = await middle(page, label);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 8 });
  const dropped = await middle(page, label);
  await page.mouse.up();
  await still(page);
  return dropped;
}

/** Start > Check > Done, with nothing selected. */
async function shortProcess(page: Page) {
  await newWorkbook(page);
  await page.getByRole('button', { name: /^A process/ }).click();
  await typeLabel(page, 'Start', 'Tab');
  await typeLabel(page, 'Check', 'Tab');
  await typeLabel(page, 'Done');
  await page.keyboard.press('Escape');
  await still(page);
}

test('with Auto-arrange off, a "+" adds the step on its own side, clear of the others', async ({
  page,
}) => {
  await shortProcess(page);
  await autoArrange(page).click();
  for (const [action, name] of [
    ['branch-after', 'Right'],
    ['branch-before', 'Left'],
    ['before', 'Above'],
  ] as const) {
    await node(page, 'Check').hover();
    await plus(page, 'Check', action).click();
    await typeLabel(page, name);
    await page.keyboard.press('Escape');
    await still(page);
  }
  const check = await middle(page, 'Check');
  const right = await middle(page, 'Right');
  const left = await middle(page, 'Left');
  const above = await middle(page, 'Above');
  expect(right.x).toBeGreaterThan(check.x + 100);
  expect(left.x).toBeLessThan(check.x - 100);
  expect(Math.abs(above.x - check.x)).toBeLessThan(3);

  const boxes = await nodes(page).evaluateAll((els) =>
    els.map((el) => {
      const { left, top, right, bottom } = el.getBoundingClientRect();
      return { left, top, right, bottom };
    }),
  );
  expect(boxes).toHaveLength(6);
  boxes.forEach((a, i) =>
    boxes.slice(i + 1).forEach((b) => {
      const apart =
        a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
      expect(apart).toBe(true);
    }),
  );
});

test('with Auto-arrange off, arrow keys move the step and one Undo puts it back', async ({
  page,
}) => {
  await shortProcess(page);
  await autoArrange(page).click();
  await node(page, 'Check').click();
  const before = await box(page, 'Check');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await box(page, 'Check')).x - before.x).toBeCloseTo(30, 0);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await box(page, 'Check')).x - before.x).toBeCloseTo(0, 0);
  // Shift goes from step to step, as the arrows do with Auto-arrange on.
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.locator('.shape.selected .shape-label')).toHaveText('Done');
});

test('with Auto-arrange on, a loose step stays where it is put, and its flow too', async ({
  page,
}) => {
  await shortProcess(page);
  const start = await box(page, 'Start');
  await page.mouse.dblclick(1150, 560);
  await typeLabel(page, 'Loose');
  await still(page);
  expect(Math.abs((await middle(page, 'Loose')).x - 1150)).toBeLessThan(4);
  expect(Math.abs((await middle(page, 'Loose')).y - 560)).toBeLessThan(6);

  const from = await middle(page, 'Loose');
  const dropped = await drag(page, 'Loose', { x: -100, y: -120 });
  const to = await middle(page, 'Loose');
  expect(dropped.x).toBeLessThan(from.x - 60);
  expect(Math.abs(to.x - dropped.x)).toBeLessThan(3);
  expect(Math.abs(to.y - dropped.y)).toBeLessThan(3);
  await expect(page.getByText('Auto-arrange put it back')).toHaveCount(0);

  // It goes on from there, and the first flow doesn't move.
  await page.keyboard.press('Enter');
  await typeLabel(page, 'After it');
  await still(page);
  expect(Math.abs((await middle(page, 'After it')).x - to.x)).toBeLessThan(4);
  expect(Math.abs((await box(page, 'Start')).x - start.x)).toBeLessThan(3);

  // Dragging a flow's first step moves the whole flow.
  const second = await middle(page, 'After it');
  const moved = await drag(page, 'Loose', { x: 80, y: 40 });
  expect(moved.x).toBeGreaterThan(to.x + 40);
  const along = (await middle(page, 'After it')).x - second.x;
  expect(Math.abs(along - (moved.x - to.x))).toBeLessThan(3);
});

test('a note goes beside the selected step, not into the flow, and never moves the flow', async ({
  page,
}) => {
  await shortProcess(page);
  await node(page, 'Check').click();
  await menu(page, 'Insert', 'Note');
  await typeLabel(page, 'Ask Sam');
  await still(page);
  await expect(page.locator('.react-flow__edge')).toHaveCount(2);
  const check = await middle(page, 'Check');
  const note = await middle(page, 'Ask Sam');
  expect(note.x).toBeGreaterThan(check.x + 100);
  expect(Math.abs(note.y - check.y)).toBeLessThan(6);

  // Dropped on the flow, the note is what moves aside.
  await drag(page, 'Ask Sam', { x: check.x - note.x + 20, y: 0 });
  await expect(page.locator('.react-flow__edge')).toHaveCount(2);
  expect(Math.abs((await middle(page, 'Check')).x - check.x)).toBeLessThan(3);
  expect((await box(page, 'Ask Sam')).x).toBeGreaterThan(check.x + 60);
});
