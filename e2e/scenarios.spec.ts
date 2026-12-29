import { expect, menu, newWorkbook, node, nodeLabels, still, test, typeLabel } from './fixtures';
import type { Page } from '@playwright/test';

/** What went wrong while building whole diagrams from start to finish. */

async function paste(page: Page, text: string) {
  await newWorkbook(page);
  await page.locator('.canvas').focus();
  await page.evaluate((t) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', t);
    document.activeElement!.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
    );
  }, text);
  await still(page);
}
const middle = async (page: Page, label: string) => {
  const b = (await node(page, label).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

test('a chain written on one line becomes a step for each part', async ({ page }) => {
  await paste(page, 'Receive invoice -> Check it → Pay');
  expect(await nodeLabels(page)).toEqual(['Receive invoice', 'Check it', 'Pay']);
  await expect(page.locator('.react-flow__edge')).toHaveCount(2);
});

test('a click on one of several steps in a selection box selects just that one', async ({
  page,
}) => {
  await paste(page, 'Plan\nBook\nRun');
  await page.keyboard.press('Escape');
  const plan = (await node(page, 'Plan').boundingBox())!;
  const book = (await node(page, 'Book').boundingBox())!;
  await page.keyboard.down('Shift');
  await page.mouse.move(plan.x - 40, plan.y - 20);
  await page.mouse.down();
  await page.mouse.move(book.x + book.width + 40, book.y + book.height + 10, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect(page.locator('.shape.selected')).toHaveCount(2);
  const at = await middle(page, 'Book');
  await page.mouse.click(at.x, at.y);
  await expect(page.locator('.shape.selected .shape-label')).toHaveText(['Book']);
});

test('the toolbar goes away while its step is out of sight', async ({ page }) => {
  await paste(page, 'Plan\nBook\nRun');
  await node(page, 'Plan').click();
  const toolbar = page.locator('.step-toolbar');
  await expect(toolbar).toBeVisible();
  await page.mouse.move(200, 400);
  await page.mouse.wheel(0, 2500);
  await expect(toolbar).toBeHidden();
  await page.mouse.wheel(0, -2500);
  await expect(toolbar).toBeVisible();
});

test('Arrange turns the sheet from left to right, and back', async ({ page }) => {
  await paste(page, 'Plan\nBook\nRun');
  await menu(page, 'Arrange', 'Left to right');
  await still(page);
  const [plan, run] = [await middle(page, 'Plan'), await middle(page, 'Run')];
  expect(run.x).toBeGreaterThan(plan.x + 200);
  expect(Math.abs(run.y - plan.y)).toBeLessThan(4);
  // The same choice, above the canvas.
  const direction = page.getByRole('group', { name: 'Direction' });
  await expect(direction.getByRole('button', { name: 'Left to right' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await direction.getByRole('button', { name: 'Top to bottom' }).click();
  await still(page);
  expect((await middle(page, 'Run')).y).toBeGreaterThan((await middle(page, 'Plan')).y + 100);
});

test('the keyboard follows a duplicated step', async ({ page }) => {
  await newWorkbook(page);
  await page.getByRole('button', { name: /^A process/ }).click();
  await typeLabel(page, 'Interview');
  await node(page, 'Interview').click();
  await page.keyboard.press('ControlOrMeta+d');
  await expect(node(page, 'Interview')).toHaveCount(2);
  await page.keyboard.type('Second interview');
  await page.keyboard.press('Enter');
  await expect(node(page, 'Second interview')).toHaveCount(1);
  await expect(page.locator('.react-flow__node:focus:not(.selected)')).toHaveCount(0);
});
