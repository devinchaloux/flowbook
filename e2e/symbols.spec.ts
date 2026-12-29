import {
  expect,
  menu,
  newWorkbook,
  node,
  nodes,
  shareLink,
  still,
  stepToolbar,
  test,
  typeLabel,
  useTool,
} from './fixtures';

test.describe('flowchart symbols', () => {
  test('choose one from the toolbar, the Insert menu or "/"', async ({ page }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Start');
    await menu(page, 'Insert', 'Document');
    // Chosen on purpose, so a question mark doesn't turn it into a decision.
    await typeLabel(page, 'Contract signed?');
    const step = node(page, 'Contract signed?');
    await expect(step).toHaveClass(/symbol-document/);
    await still(page);

    await useTool(page, /^Type: Document/, 'Database');
    await expect(step).toHaveClass(/symbol-database/);
    await expect(step.locator('.outline-bg path')).toHaveCount(1);

    // The name in other tools finds it too.
    await page.keyboard.press('/');
    await page.getByLabel('Filter types').fill('predefined');
    await page.keyboard.press('Enter');
    await expect(step).toHaveClass(/symbol-subprocess/);

    await useTool(page, /^Type: Subprocess/, 'Process step');
    await expect(step).toHaveClass(/shape-box/);
    await expect(step).not.toHaveClass(/symbol-/);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(step).toHaveClass(/symbol-subprocess/);
  });

  test('an outline follows its text, and clients see the same one', async ({ page }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Start');
    await menu(page, 'Insert', 'On-page reference');
    await typeLabel(page, 'A');
    const circle = node(page, 'A');
    const size = async () => {
      const view = await circle.locator('.outline-bg').getAttribute('viewBox');
      return view!.split(' ').slice(2).map(Number);
    };
    await expect.poll(size).toEqual([56, 56]);
    await stepToolbar(page).waitFor();

    const link = await shareLink(page);
    await page.goto('about:blank');
    await page.goto(link);
    await expect(nodes(page)).toHaveCount(2);
    await expect(circle).toHaveClass(/symbol-onPage/);
    await expect.poll(size).toEqual([56, 56]);
  });
});
