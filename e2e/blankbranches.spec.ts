import type { Page } from '@playwright/test';
import { expect, newWorkbook, node, nodeLabels, nodes, still, test, typeLabel } from './fixtures';

/** Setting up a step's branches first, and naming them later. */

const edges = (page: Page) => page.locator('.react-flow__edge');
const plus = (page: Page, label: string, action: string) =>
  node(page, label).locator(`[data-quick-add="${action}"]`);

/** The steps still without a label, left to right: all in one row, none covering another. */
async function expectBlankRow(page: Page, count: number) {
  await still(page);
  const blank = nodes(page).filter({ has: page.locator('.placeholder') });
  await expect(blank).toHaveCount(count);
  const boxes = await blank.evaluateAll((els) =>
    els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect).sort((a, b) => a.left - b.left),
  );
  for (const [i, b] of boxes.entries()) {
    expect(Math.abs(b.top - boxes[0]!.top)).toBeLessThan(2);
    if (i) expect(b.left).toBeGreaterThan(boxes[i - 1]!.right);
  }
}

test.describe('blank branches', () => {
  test.beforeEach(async ({ page }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Pick a team');
    await still(page);
  });

  test('clicking the side "+" three times gives three', async ({ page }) => {
    await node(page, 'Pick a team').hover();
    const at = (await plus(page, 'Pick a team', 'branch-after').boundingBox())!;
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    for (let i = 1; i <= 3; i++) {
      // Without moving the mouse: the step stays where it is.
      await page.mouse.down();
      await page.mouse.up();
      await expect(edges(page)).toHaveCount(i);
      await still(page);
    }
    await page.keyboard.press('Enter');
    await expectBlankRow(page, 3);
  });

  test('Tab, Tab, Tab gives three, and Escape takes back the last', async ({ page }) => {
    await page.keyboard.press('Tab');
    await expect(page.getByText('adds another branch')).toBeVisible();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(edges(page)).toHaveCount(3);
    await page.keyboard.press('Tab');
    await expect(edges(page)).toHaveCount(4);
    await page.keyboard.press('Escape');
    await expect(edges(page)).toHaveCount(3);
    await expect(page.locator('.react-flow__node.selected')).toContainText('Pick a team');
    await expectBlankRow(page, 3);

    // Enter goes to the first blank one. Once it has a name, Tab goes on down from it.
    await page.keyboard.press('Enter');
    await page.keyboard.type('Sales');
    await expect(page.getByText('finishes and adds the next step')).toBeVisible();
    await page.keyboard.press('Tab');
    await typeLabel(page, 'Call them');
    await still(page);
    const below = (await node(page, 'Call them').boundingBox())!;
    const sales = (await node(page, 'Sales').boundingBox())!;
    expect(below.y).toBeGreaterThan(sales.y + sales.height);
    expect(await nodeLabels(page)).toHaveLength(5);
  });

  test('a question gets a third branch while Yes and No are blank', async ({ page }) => {
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Which region?');
    await expect(edges(page)).toHaveCount(3);
    await page.keyboard.press('Escape');
    await node(page, 'Which region?').click();
    await page.keyboard.press('Tab');
    await expect(edges(page)).toHaveCount(4);
    await page.keyboard.press('Enter');
    await expectBlankRow(page, 3);
  });

  test('with Auto-arrange off, blank branches land clear of each other', async ({ page }) => {
    await page.getByRole('switch', { name: 'Auto-arrange' }).click();
    await node(page, 'Pick a team').click();
    for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(edges(page)).toHaveCount(3);
    await still(page);
    const boxes = await nodes(page).evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect),
    );
    for (const [i, a] of boxes.entries())
      for (const b of boxes.slice(i + 1))
        expect(
          a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top,
        ).toBe(true);
  });
});

test('the collapse arrow keeps clear of every "+"', async ({ page }) => {
  await newWorkbook(page);
  await page.keyboard.press('Enter');
  await typeLabel(page, 'Go');
  await page.keyboard.press('Enter');
  await typeLabel(page, 'Which region?');
  await still(page);
  await page.keyboard.press('Escape');
  for (const label of ['Go', 'Which region?']) {
    await node(page, label).hover();
    const toggle = page.getByRole('button', { name: `Hide the steps under ${label}` });
    await expect(toggle).toHaveCSS('opacity', '1');
    const t = (await toggle.boundingBox())!;
    for (const p of await node(page, label).locator('.quick-add span').all()) {
      const b = (await p.boundingBox())!;
      const apart =
        t.x >= b.x + b.width ||
        b.x >= t.x + t.width ||
        t.y >= b.y + b.height ||
        b.y >= t.y + t.height;
      expect(apart).toBe(true);
    }
  }
});
