import {
  autoArrange,
  expect,
  newWorkbook,
  node,
  nodeLabels,
  nodes,
  openSample,
  still,
  test,
  typeLabel,
} from './fixtures';
import type { Page } from '@playwright/test';

/** The bar down the left of the canvas: add steps by clicking or dragging their type. */

const bar = (page: Page) => page.getByRole('toolbar', { name: 'Add steps' });
const middleOf = async (page: Page, label: string) => {
  const box = (await node(page, label).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
/** Drag a type from the bar to a place on screen. */
async function dragType(page: Page, name: string, to: { x: number; y: number }) {
  await bar(page).getByRole('button', { name }).hover();
  await page.mouse.down();
  await page.mouse.move(to.x - 20, to.y, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}

test('clicking a type adds it after the selected step, ready to name, and the keys go on', async ({
  page,
}) => {
  await newWorkbook(page);
  await page.getByRole('button', { name: /^A HubSpot workflow/ }).click();
  await typeLabel(page, 'Form submitted');
  await bar(page).getByRole('button', { name: 'Add Delay' }).click();
  await typeLabel(page, 'Two days');
  await expect(node(page, 'Two days')).toHaveAttribute('data-node-type', 'hubspot.delay');
  await expect(page.locator('.react-flow__edge')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await typeLabel(page, 'Send email');
  expect(await nodeLabels(page)).toEqual(['Form submitted', 'Two days', 'Send email']);
});

test('clicking a type while a step is being named keeps the name', async ({ page }) => {
  await newWorkbook(page);
  await page.getByRole('button', { name: /^A process/ }).click();
  await typeLabel(page, 'Request', null);
  await bar(page).getByRole('button', { name: 'Add Process step' }).click();
  await typeLabel(page, 'Check it');
  expect(await nodeLabels(page)).toEqual(['Request', 'Check it']);
  await expect(page.locator('.react-flow__edge')).toHaveCount(1);
});

test('clicking a type while a new step is still blank changes that step', async ({ page }) => {
  await newWorkbook(page);
  await page.getByRole('button', { name: /^A process/ }).click();
  await typeLabel(page, 'Request', 'Tab');
  await bar(page).getByRole('button', { name: 'Add Decision' }).click();
  await typeLabel(page, 'Approved');
  expect(await nodeLabels(page)).toEqual(['Request', 'Approved']);
  await expect(node(page, 'Approved')).toHaveAttribute('data-node-type', 'decision');
});

for (const arranged of [true, false])
  test(`a type dragged onto a step, a connector or empty canvas lands there, Auto-arrange ${arranged ? 'on' : 'off'}`, async ({
    page,
  }) => {
    await newWorkbook(page);
    if (!arranged) await autoArrange(page).click();
    await page.getByRole('button', { name: /^A process/ }).click();
    await typeLabel(page, 'First', 'Tab');
    await typeLabel(page, 'Last');
    await page.keyboard.press('Escape');
    await still(page);

    // On the connector: in between.
    const first = await middleOf(page, 'First');
    const last = await middleOf(page, 'Last');
    await dragType(page, 'Add Process step', { x: first.x, y: (first.y + last.y) / 2 });
    await typeLabel(page, 'Middle');
    await expect(page.locator('.react-flow__edge')).toHaveCount(2);
    await still(page);

    // On a step: after it.
    await dragType(page, 'Add Process step', await middleOf(page, 'Last'));
    await typeLabel(page, 'After');
    await expect(page.locator('.react-flow__edge')).toHaveCount(3);
    await page.keyboard.press('Escape');
    await still(page);

    // On empty canvas: there, connected to nothing.
    const to = { x: 1100, y: 300 };
    await dragType(page, 'Add Note', to);
    await typeLabel(page, 'By itself');
    await expect(page.locator('.react-flow__edge')).toHaveCount(3);
    await still(page);
    const at = await middleOf(page, 'By itself');
    expect(Math.abs(at.x - to.x)).toBeLessThan(40);
    expect(Math.abs(at.y - to.y)).toBeLessThan(40);
    await expect(page.locator('[data-drop-target]')).toHaveCount(0);
  });

test('"More" has the other types, and works from the keyboard', async ({ page }) => {
  await newWorkbook(page);
  await bar(page).getByRole('button', { name: 'Add Process step' }).focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
  await expect(bar(page).getByRole('button', { name: 'More step types' })).toBeFocused();
  await page.keyboard.press('Enter');
  const more = page.getByRole('menu', { name: 'More step types' });
  await expect(more.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(more).toHaveCount(0);
  await expect(bar(page).getByRole('button', { name: 'More step types' })).toBeFocused();
  await page.keyboard.press('Enter');
  await more.getByRole('menuitem', { name: 'Database' }).click();
  await typeLabel(page, 'CRM');
  await expect(nodes(page)).toHaveCount(1);
  await expect(node(page, 'CRM')).toHaveClass(/symbol-database/);
});

test.describe('on a small laptop', () => {
  test.use({ viewport: { width: 1280, height: 640 } });

  test('the whole bar, its "More" menu and the Insert menu fit', async ({ page, files }) => {
    await openSample(page, files);
    const fits = async (locator: ReturnType<Page['locator']>) => {
      const box = (await locator.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(640);
    };
    await expect(bar(page).getByRole('button', { name: 'Steps from a list' })).toBeInViewport({
      ratio: 1,
    });
    await bar(page).getByRole('button', { name: 'More step types' }).click();
    await fits(page.getByRole('menu', { name: 'More step types' }));
    await page.keyboard.press('Escape');
    await node(page, 'Company size?').click();
    await page.getByRole('menubar').getByRole('menuitem', { name: 'Insert' }).click();
    await fits(page.getByRole('menu', { name: 'Insert' }));
    // The commands after the lists are under them, not in a column of their own.
    const list = (await page.getByRole('menuitem', { name: 'Off-page reference' }).boundingBox())!;
    const after = (await page.getByRole('menuitem', { name: 'Steps from a list…' }).boundingBox())!;
    expect(after.y).toBeGreaterThan(list.y);
  });
});

test('pointing at a button says what it does, once', async ({ page }) => {
  await newWorkbook(page);
  const tip = page.locator('.tip');
  const button = bar(page).getByRole('button', { name: 'Add Decision' });
  await button.hover();
  await expect(tip).toHaveText(/^Decision: click to add/);
  await expect(button).not.toHaveAttribute('title');
  await expect(tip).toContainText('in the middle of the view');
  await page.mouse.move(700, 500);
  await expect(tip).toHaveCount(0);
  await expect(button).toHaveAttribute('title', /^Decision: click to add/);
});

test('a type says which step it would go after', async ({ page, files }) => {
  await openSample(page, files);
  await node(page, 'Company size?').click();
  await bar(page).getByRole('button', { name: 'Add Delay' }).hover();
  await expect(page.locator('.tip')).toHaveText(
    'Delay: click to add one after “Company size?”, or drag it to where it goes',
  );
});
