import {
  expect,
  menu,
  node,
  nodes,
  openSample,
  routingWorkbook,
  sheetTab,
  still,
  test,
  typeLabel,
} from './fixtures';

test('the menus and bars hide while sharing the screen, and come back', async ({ page, files }) => {
  await openSample(page, files, 'Routing.flowbook', routingWorkbook(), 'Lead routing');
  await still(page);
  const step = node(page, 'Lead comes in');
  const before = (await step.boundingBox())!;
  const count = await nodes(page).count();
  const bars = page.locator('.topbar, .step-bar, .sheet-header, .quick-keys, .drag-choice');
  await expect(bars).toHaveCount(5);

  await menu(page, 'View', /^Hide menus while sharing/);
  await expect(bars).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add sheet' })).toHaveCount(0);
  await expect(sheetTab(page, 'Lead routing')).toBeVisible();
  await expect(page.getByRole('toolbar', { name: 'Zoom' })).toBeVisible();
  // The diagram doesn't jump.
  const hidden = (await step.boundingBox())!;
  expect(hidden.x).toBeCloseTo(before.x, 0);
  expect(hidden.y).toBeCloseTo(before.y, 0);

  // Building goes on as usual.
  await step.click();
  await page.keyboard.press('Enter');
  await typeLabel(page, 'Clean the data');
  await expect(nodes(page)).toHaveCount(count + 1);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(nodes(page)).toHaveCount(count);

  await page.getByRole('button', { name: 'Show menus' }).click();
  await expect(bars).toHaveCount(5);
});

test('Ctrl+\\ hides and shows the menus, also while typing a label', async ({ page, files }) => {
  await openSample(page, files, 'Routing.flowbook', routingWorkbook(), 'Lead routing');
  await node(page, 'Lead comes in').click();
  await page.keyboard.press('F2');
  await page.keyboard.type(' from a form');
  await page.keyboard.press('Control+\\');
  await expect(page.locator('.topbar')).toHaveCount(0);
  await page.keyboard.type(' or list');
  await page.keyboard.press('Enter');
  await expect(node(page, 'Lead comes in from a form or list')).toBeVisible();
  await page.keyboard.press('Control+\\');
  await expect(page.locator('.topbar')).toBeVisible();
});

test('Ctrl+S saves the label being typed too', async ({ page, files }) => {
  await openSample(page, files, 'Routing.flowbook', routingWorkbook(), 'Lead routing');
  await node(page, 'Lead comes in').click();
  await page.keyboard.press('F2');
  await page.keyboard.type('Form filled in');
  await page.keyboard.press('Control+s');
  await expect(page.locator('.react-flow__node textarea')).toHaveCount(0);
  await expect.poll(() => files.read('Routing.flowbook')).toContain('Form filled in');
});
