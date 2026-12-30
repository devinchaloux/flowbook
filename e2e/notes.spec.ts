import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import {
  expect,
  menu,
  node,
  openSample,
  routingWorkbook,
  still,
  test,
  typeLabel,
} from './fixtures';

async function expectAccessible(page: Page, part: string) {
  const { violations } = await new AxeBuilder({ page }).include(part).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join()}`)).toEqual([]);
}

const panel = (page: Page) => page.getByRole('complementary', { name: 'Notes and details' });
const toggle = (page: Page) =>
  page.locator('.sheet-header').getByRole('button', { name: 'Notes and details' });
const notes = (page: Page) => panel(page).getByRole('textbox', { name: 'Notes', exact: true });

test.describe('the notes panel', () => {
  test.beforeEach(async ({ page, files }) => {
    await openSample(page, files, 'Routing.flowbook', routingWorkbook(), 'Lead routing');
    await still(page);
  });

  test('stays open, follows the selected step and leaves the keyboard on the canvas', async ({
    page,
  }) => {
    await toggle(page).click();
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
    // Nothing selected: the steps that have notes, one click away.
    await expectAccessible(page, '.details');
    await panel(page)
      .getByRole('button', { name: /Enterprise AE/ })
      .click();
    await expect(notes(page)).toHaveValue('Owned by the enterprise team lead.');
    await expect(notes(page)).toBeFocused();

    await node(page, 'Lead comes in').click();
    await expect(notes(page)).toHaveValue('');
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Clean the data');
    await expect(node(page, 'Clean the data')).toBeVisible();
    await expect(panel(page)).toContainText('Clean the data');

    // Alt+Enter goes to the notes, Esc comes back, and Esc again lets go of the step.
    await page.keyboard.press('Alt+Enter');
    await page.keyboard.type('Fix the country first');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(panel(page).getByRole('button', { name: /Clean the data/ })).toContainText(
      'Fix the country first',
    );
    await toggle(page).click();
    await expect(panel(page)).toHaveCount(0);
  });

  test('is there again next time', async ({ page, files }) => {
    await menu(page, 'View', 'Show notes and details');
    await expect(panel(page)).toBeVisible();
    await openSample(page, files, 'Routing.flowbook', routingWorkbook(), 'Lead routing');
    await expect(panel(page)).toBeVisible();
    await panel(page).getByRole('button', { name: 'Close notes and details' }).click();
    await openSample(page, files, 'Routing.flowbook', routingWorkbook(), 'Lead routing');
    await expect(panel(page)).toHaveCount(0);
  });

  test('opening it never covers the selected step', async ({ page }) => {
    const step = node(page, 'Partner hand-off');
    // Move the step to the right edge, where the panel opens.
    const canvas = (await page.locator('.canvas').boundingBox())!;
    const at = (await step.boundingBox())!;
    await page.mouse.move(canvas.x + 60, canvas.y + 300);
    await page.mouse.down();
    await page.mouse.move(
      canvas.x + 60 + canvas.x + canvas.width - 60 - at.x - at.width,
      canvas.y + 300,
      { steps: 5 },
    );
    await page.mouse.up();
    await step.click();
    await page.keyboard.press('Alt+Enter');
    await still(page);
    const box = (await step.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual((await panel(page).boundingBox())!.x);
  });

  test('is put away while the screen is shared, and never shows internal notes there', async ({
    page,
  }) => {
    await node(page, 'EMEA queue').click();
    await page.keyboard.press('Alt+Enter');
    await panel(page).getByLabel('Internal notes').fill('Their team is short-staffed');
    await page.keyboard.press('Control+\\');
    await expect(panel(page)).toHaveCount(0);
    await page.keyboard.press('Alt+Enter');
    await expect(notes(page)).toBeFocused();
    await expect(panel(page).getByLabel('Internal notes')).toHaveCount(0);
    await expect(panel(page)).not.toContainText('short-staffed');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(panel(page)).not.toContainText('short-staffed');
    await page.keyboard.press('Alt+Enter');
    await page.getByRole('button', { name: 'Show menus' }).click();
    await expect(panel(page)).toContainText('short-staffed');
  });
});
