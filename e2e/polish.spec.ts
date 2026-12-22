import type { Locator, Page } from '@playwright/test';
import {
  expect,
  newWorkbook,
  node,
  nodes,
  openSample,
  sample,
  stepToolbar,
  test,
  typeLabel,
} from './fixtures';

/** Every item of a menu sits inside the menu's visible box, none off to the side. */
async function expectAllItemsVisible(menu: Locator) {
  const box = (await menu.boundingBox())!;
  const items = menu.locator('[role^="menuitem"]');
  expect(await items.count()).toBeGreaterThan(1);
  for (const item of await items.all()) {
    const b = (await item.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(box.x - 1);
    expect(b.x + b.width).toBeLessThanOrEqual(box.x + box.width + 1);
  }
}

const settled = (page: Page) =>
  expect(page.locator('.canvas')).toHaveAttribute('data-layout', 'idle');

test.describe('Fixes from the second UX review', () => {
  // The size the review used: menus clipped here and not at the default size.
  test.use({ viewport: { width: 1280, height: 800 } });

  test('toolbar menus show every item, and app menu labels line up', async ({ page }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Contact created');
    await node(page, 'Contact created').click();
    for (const tool of [/^Type/, /^Link/]) {
      await stepToolbar(page).getByRole('button', { name: tool }).click();
      await expectAllItemsVisible(page.getByRole('menu'));
      await page.keyboard.press('Escape');
    }
    // Labels start at the same place whether or not the item has a shortcut.
    for (const name of ['File', 'View', 'Arrange']) {
      await page.getByRole('menubar').getByRole('menuitem', { name, exact: true }).click();
      const lefts = await page
        .locator('.app-menu [role^="menuitem"] > span:nth-child(2)')
        .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
      expect(new Set(lefts).size, `${name} menu`).toBe(1);
      await page.keyboard.press('Escape');
    }
  });

  test('Shift+click adds steps to the selection', async ({ page, files }) => {
    await openSample(page, files);
    await node(page, 'Rotate to Enterprise team').click();
    await node(page, 'Contact created from demo form').click({ modifiers: ['Shift'] });
    await expect(page.locator('.react-flow__node.selected')).toHaveCount(2);
    await node(page, 'Company size?').click({ modifiers: ['Control'] });
    await expect(page.locator('.react-flow__node.selected')).toHaveCount(3);
  });

  test('keys stay with the canvas: Tab moves on from buttons, typing on a button renames nothing', async ({
    page,
  }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Assign owner');
    const share = page.getByRole('button', { name: 'Share…' });
    await share.focus();
    await page.keyboard.press('Tab');
    await expect(share).not.toBeFocused();
    expect(await nodes(page).count()).toBe(1);

    // A toolbar button has focus: letters do nothing, Escape goes back to the canvas.
    await node(page, 'Assign owner').click();
    await stepToolbar(page).getByRole('button', { name: 'Details' }).focus();
    await page.keyboard.type('SDR team');
    await expect(node(page, 'Assign owner')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Send email');
    expect(await nodes(page).count()).toBe(2);

    // Picking from a toolbar menu hands the keyboard back to the canvas too.
    await node(page, 'Send email').click();
    await stepToolbar(page).getByRole('button', { name: /^Type/ }).click();
    await page.getByRole('menu').getByRole('menuitemradio', { name: 'Delay' }).click();
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Done');
    expect(await nodes(page).count()).toBe(3);

    // With nothing selected, Tab leaves the canvas.
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.locator('.canvas').focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('.canvas')).not.toBeFocused();
    expect(await nodes(page).count()).toBe(3);
  });

  test('opening a file leaves it untouched until you change something', async ({ page, files }) => {
    await openSample(page, files);
    await settled(page);
    await page.waitForTimeout(1500);
    await expect(page.getByText('Unsaved changes')).toHaveCount(0);
    expect(await files.read('Example.flowbook')).toBe(sample);
  });

  test('the top bar stays one row when there are changes to save', async ({ page, files }) => {
    await openSample(page, files);
    await settled(page);
    const bar = page.locator('.topbar');
    const before = (await bar.boundingBox())!.height;
    await page.getByRole('button', { name: 'Add sheet' }).click();
    await expect(page.getByText('Unsaved changes')).toBeVisible();
    expect((await bar.boundingBox())!.height).toBe(before);
  });

  test('renaming a step keeps it where it is', async ({ page, files }) => {
    await openSample(page, files);
    await settled(page);
    const step = node(page, 'Company size?');
    await step.click();
    const before = (await step.boundingBox())!;
    await page.keyboard.press('F2');
    await page.keyboard.press('Control+a');
    await typeLabel(page, 'How many employees does the company have?');
    await settled(page);
    const after = (await node(page, 'How many employees does the company have?').boundingBox())!;
    expect(Math.abs(after.x - before.x)).toBeLessThan(3);
    expect(Math.abs(after.y - before.y)).toBeLessThan(3);
  });
});
