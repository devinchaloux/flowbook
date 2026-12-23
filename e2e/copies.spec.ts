import type { Page } from '@playwright/test';
import { expect, menu, newWorkbook, node, nodeLabels, nodes, test } from './fixtures';

/** Copying a workflow and changing the names in the copy only. */

const LIST = `Trigger: Contact is created
Set property: Contact owner = Sales
Is the contact a lead?
  Yes:
    Add to list: New contacts
  No:
    End
Goal: Contact replies`;

const paste = (page: Page, text: string) =>
  page.evaluate((t) => {
    const data = new DataTransfer();
    data.setData('text/plain', t);
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
  }, text);

const settled = (page: Page) =>
  expect(page.locator('.canvas')).toHaveAttribute('data-layout', 'idle');

/** A workflow about contacts, with nothing selected. */
async function contactWorkflow(page: Page) {
  await newWorkbook(page);
  await paste(page, LIST);
  await expect(node(page, 'Contact is created')).toBeVisible();
  await settled(page);
  await page.keyboard.press('Escape');
}

/** Right-click a step and copy its whole workflow, then paste. */
async function copyWorkflow(page: Page) {
  await node(page, 'Contact is created').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Select whole workflow' }).click();
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
}

for (const layout of ['Tidy', 'Freeform']) {
  test(`copies a workflow beside the first and renames only the copy (${layout})`, async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await contactWorkflow(page);
    const before = await nodeLabels(page);
    if (layout === 'Freeform') {
      await page.locator('.sheet-header').getByTitle('Sheet settings').click();
      const settings = page.getByRole('dialog', { name: 'Settings' });
      await settings
        .getByRole('combobox', { name: 'Layout', exact: true })
        .selectOption('freeform');
      await page.keyboard.press('Escape');
    }
    await copyWorkflow(page);
    await expect(nodes(page)).toHaveCount(before.length * 2);
    await settled(page);

    // The copy is beside the original, in view, with its own goal.
    const boxes = async (selector: string) =>
      page
        .locator(selector)
        .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON() as DOMRect));
    await expect
      .poll(async () => {
        const copy = await boxes('.react-flow__node.selected');
        const old = await boxes('.react-flow__node:not(.selected)');
        const canvas = (await boxes('.canvas'))[0]!;
        return (
          copy.length === before.length &&
          Math.min(...copy.map((b) => b.left)) > Math.max(...old.map((b) => b.right)) &&
          Math.max(...copy.map((b) => b.right)) <= canvas.right &&
          Math.max(...copy.map((b) => b.bottom)) <= canvas.bottom
        );
      })
      .toBe(true);

    // Replacing starts out limited to the copy.
    await page.keyboard.press('Control+h');
    await expect(
      page.getByRole('checkbox', { name: `Only in the ${before.length} steps you selected` }),
    ).toBeChecked();
    await page.getByRole('textbox', { name: 'Find steps' }).fill('contact');
    await page.getByRole('textbox', { name: 'Replace with' }).fill('company');
    await page.getByRole('button', { name: 'Replace all' }).click();
    await expect(page.locator('#find-count')).toHaveText('Replaced in 5 steps');
    const after = await nodeLabels(page);
    for (const label of before) expect(after).toContain(label);
    for (const label of [
      'Company is created',
      'Set property: Company owner = Sales',
      'Is the company a lead?',
      'Add to list: New companies',
      'Company replies',
    ])
      expect(after).toContain(label);
    await expect(page.locator('.react-flow__node.selected')).toHaveCount(before.length);
  });
}

test('replaces everywhere when asked to, and only whole words', async ({ page }) => {
  await contactWorkflow(page);
  await page.keyboard.press('Control+a');
  await menu(page, 'Edit', 'Find and replace…');
  const find = page.getByRole('textbox', { name: 'Find steps' });
  await find.fill('conta');
  await expect(page.locator('#find-count')).toHaveText('No whole words match');
  await page.getByRole('checkbox', { name: /^Only in the/ }).uncheck();
  await find.fill('contact');
  await page.getByRole('textbox', { name: 'Replace with' }).fill('deal');
  await page.getByRole('button', { name: 'Replace all' }).click();
  await expect(node(page, 'Deal is created')).toBeVisible();

  // With at most one step selected there is nothing to limit it to.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+h');
  await expect(page.getByRole('textbox', { name: 'Replace with' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /^Only in the/ })).toHaveCount(0);
});
