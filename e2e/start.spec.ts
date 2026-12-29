import type { Page } from '@playwright/test';
import {
  expect,
  newWorkbook,
  node,
  nodeLabels,
  nodes,
  sheetTab,
  sheetTabs,
  test,
  typeLabel,
} from './fixtures';

/** Getting started: the first steps, and small things that used to break the rhythm. */

const toolbar = (page: Page) => page.getByRole('toolbar', { name: 'Step', exact: true });
const edges = (page: Page) => page.locator('.react-flow__edge');
const step = (page: Page, label: string) => node(page, label).locator('xpath=..');
const start = (page: Page, kind: string) =>
  page.getByRole('button', { name: new RegExp(`^${kind}`) }).click();

async function settled(page: Page) {
  await expect(page.locator('.canvas')).toHaveAttribute('data-layout', 'idle');
}
async function next(page: Page, label: string) {
  await page.keyboard.press('Enter');
  await typeLabel(page, label);
  await settled(page);
}
async function paste(page: Page, text: string) {
  await page.evaluate((t) => {
    const data = new DataTransfer();
    data.setData('text/plain', t);
    const target = document.activeElement ?? document;
    target.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, text);
}
const middleOf = async (page: Page, label: string) => {
  const box = (await node(page, label).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

test.describe('The first step', () => {
  test('has its toolbar while it is being named, and picking a type goes back to naming', async ({
    page,
  }) => {
    await newWorkbook(page);
    await start(page, 'A process');
    await expect(toolbar(page)).toBeVisible();
    await toolbar(page).getByRole('button', { name: /^Type/ }).click();
    await page.getByRole('menuitemradio', { name: 'Decision' }).click();
    await expect(page.getByLabel('Step label')).toBeFocused();
    await typeLabel(page, 'Is it urgent?');
    await expect(nodes(page)).toHaveCount(3);
  });

  test('keeps a half-typed name when the toolbar is used', async ({ page }) => {
    await newWorkbook(page);
    await start(page, 'A process');
    await page.keyboard.type('Kickoff');
    await toolbar(page).getByRole('button', { name: 'Large text' }).click();
    await expect(toolbar(page).getByRole('button', { name: 'Large text' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // The canvas has the keyboard again: Enter adds a step, and doesn't press the button.
    await next(page, 'Second');
    expect(await nodeLabels(page)).toEqual(['Kickoff', 'Second']);
    await expect(edges(page)).toHaveCount(1);
  });

  test('stays in the same place when its name is finished', async ({ page }) => {
    await newWorkbook(page);
    await start(page, 'A HubSpot workflow');
    await expect(page.getByLabel('Step label')).toBeFocused();
    await settled(page);
    // Its first width is a guess until it is measured. The real one depends on the fonts here.
    await expect(async () => {
      const early = await nodes(page).boundingBox();
      await page.waitForTimeout(100);
      expect(await nodes(page).boundingBox()).toEqual(early);
    }).toPass();
    const before = (await nodes(page).boundingBox())!;
    await typeLabel(page, 'Hi');
    await settled(page);
    const after = (await nodes(page).boundingBox())!;
    expect(after.width).toBeLessThan(before.width);
    expect(Math.abs(after.x + after.width / 2 - (before.x + before.width / 2))).toBeLessThan(3);
  });

  test('Enter after an Undo starts the same kind of diagram, and goes on after a Redo', async ({
    page,
  }) => {
    await newWorkbook(page);
    await start(page, 'A HubSpot workflow');
    await typeLabel(page, 'Form sent');
    await page.keyboard.press('Control+z');
    await expect(nodes(page)).toHaveCount(0);
    await page.keyboard.press('Control+y');
    await next(page, 'Wait 2 days');
    await expect(edges(page)).toHaveCount(1);
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await expect(nodes(page)).toHaveCount(0);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Deal won');
    await expect(node(page, 'Deal won')).toHaveAttribute('data-node-type', 'hubspot.trigger');
  });
});

test('a template is hidden until it is in place, then does not move', async ({ page }) => {
  await page.goto('./');
  await page.evaluate(() => {
    const seen: string[] = ((window as unknown as { seen: string[] }).seen = []);
    const look = () => {
      const canvas = document.querySelector('.canvas');
      const first = canvas?.querySelector('[data-testid="node"]')?.getBoundingClientRect();
      if (first && !canvas!.classList.contains('arriving'))
        seen.push(`${Math.round(first.x)},${Math.round(first.y)},${Math.round(first.width)}`);
      requestAnimationFrame(look);
    };
    look();
  });
  await page
    .getByRole('button', { name: /Lead routing/ })
    .first()
    .click();
  await expect(page.locator('.canvas:not(.arriving)')).toBeVisible();
  await expect(nodes(page).first()).toBeVisible();
  await page.waitForTimeout(700);
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  expect(new Set(seen).size).toBe(1);
});

test.describe('Lists', () => {
  test('Enter goes on from the end of a pasted list', async ({ page }) => {
    await newWorkbook(page);
    await page.locator('.canvas').focus();
    await paste(page, 'One\nTwo\nThree');
    await expect(nodes(page)).toHaveCount(3);
    await settled(page);
    await next(page, 'Four');
    await expect(edges(page)).toHaveCount(3);
  });

  test('a list pasted into a new sheet’s name goes on the sheet', async ({ page }) => {
    await newWorkbook(page);
    await page.getByRole('button', { name: 'Add sheet' }).click();
    await expect(page.getByLabel('Sheet name')).toBeFocused();
    await paste(page, 'One\nTwo');
    await expect(nodes(page)).toHaveCount(2);
    await expect(sheetTabs(page)).toHaveText(['Sheet 1', 'Sheet 2']);
    await expect(sheetTab(page, 'Sheet 2')).toHaveAttribute('aria-current', 'page');
  });

  test('closing the list window keeps what was typed', async ({ page }) => {
    await newWorkbook(page);
    await page.getByRole('button', { name: 'Paste a list…' }).click();
    await page.getByLabel('List', { exact: true }).fill('One\nTwo');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Paste a list…' }).click();
    await expect(page.getByLabel('List', { exact: true })).toHaveValue('One\nTwo');
  });
});

test.describe('Nothing moves or changes by surprise', () => {
  async function three(page: Page) {
    await newWorkbook(page);
    await start(page, 'A HubSpot workflow');
    await typeLabel(page, 'First');
    await settled(page);
    await next(page, 'Second');
    await next(page, 'Third');
  }

  test('a double-click on empty canvas leaves the diagram where it is', async ({ page }) => {
    await three(page);
    const before = await middleOf(page, 'First');
    await page.mouse.dblclick(before.x - 400, before.y + 40);
    await expect(nodes(page)).toHaveCount(4);
    await settled(page);
    await page.waitForTimeout(300);
    const after = await middleOf(page, 'First');
    expect(Math.abs(after.x - before.x)).toBeLessThan(200);
    await typeLabel(page, 'Loose');
    await expect(node(page, 'Loose')).toHaveAttribute('data-node-type', 'hubspot.action');
  });

  test('a double-click on "+" adds one step and names that one', async ({ page }) => {
    await three(page);
    await node(page, 'Second').click();
    await step(page, 'Second').locator('[data-quick-add="next"]').dblclick();
    await expect(nodes(page)).toHaveCount(4);
    await typeLabel(page, 'Between');
    expect((await nodeLabels(page)).sort()).toEqual(['Between', 'First', 'Second', 'Third']);
  });

  test('a click on a connector selects it, even near a step', async ({ page }) => {
    await three(page);
    await page.keyboard.press('Escape');
    const box = (await node(page, 'First').boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height + 18);
    await expect(page.getByRole('toolbar', { name: 'Connector' })).toBeVisible();
    await expect(nodes(page)).toHaveCount(3);
  });

  test('dragging a step near the top does not scroll the canvas', async ({ page }) => {
    await three(page);
    const canvas = (await page.locator('.canvas').boundingBox())!;
    const at = await middleOf(page, 'First');
    // Scroll until the first step is close to the top edge.
    await page.mouse.move(canvas.x + 100, canvas.y + 300);
    // The canvas scrolls half as far as the wheel turns.
    await page.mouse.wheel(0, 2 * (at.y - canvas.y - 50));
    await expect.poll(async () => (await middleOf(page, 'First')).y).toBeLessThan(canvas.y + 60);
    const from = await middleOf(page, 'First');
    const other = await middleOf(page, 'Third');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 50, from.y, { steps: 10 });
    await page.waitForTimeout(400);
    expect(Math.abs((await middleOf(page, 'Third')).y - other.y)).toBeLessThan(3);
    await page.mouse.up();
  });

  test('renaming a step updates what its old name had filled in', async ({ page }) => {
    await three(page);
    await next(page, 'Wait 3 days');
    await page.keyboard.press('F2');
    await page.keyboard.press('Control+a');
    await typeLabel(page, 'Wait 1 week');
    await expect(step(page, 'Wait 1 week')).not.toContainText('3 days');
  });

  test('Escape after Tab goes back to the step it started from', async ({ page }) => {
    await three(page);
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Step label')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(step(page, 'Third')).toHaveClass(/selected/);
  });

  test('"/" then Enter keeps the type, and a connector’s label is replaced', async ({ page }) => {
    await three(page);
    await page.keyboard.press('/');
    await page.keyboard.press('Enter');
    await expect(node(page, 'Third')).toHaveAttribute('data-node-type', 'hubspot.action');
    await node(page, 'Third').click();
    await next(page, 'Large?');
    await page.locator('.edge-label', { hasText: 'Yes' }).dblclick();
    await expect(page.getByLabel('Connector label')).toBeFocused();
    await typeLabel(page, 'North America');
    await expect(page.locator('.edge-label', { hasText: 'North America' })).toHaveText(
      'North America',
    );
  });

  test('"Separate workflow" works on the first click while a step is being named', async ({
    page,
  }) => {
    await three(page);
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('Step label')).toBeFocused();
    await page.keyboard.type('Fourth');
    await page.getByRole('button', { name: 'Separate workflow' }).click();
    await expect(page.getByLabel('Step label')).toBeFocused();
    // Again on the step it just added changes nothing.
    await page.getByRole('button', { name: 'Separate workflow' }).click();
    await typeLabel(page, 'Other trigger');
    expect(await nodeLabels(page)).toEqual(['First', 'Second', 'Third', 'Fourth', 'Other trigger']);
  });
});

test('Enter in "Save changes?" does not throw the work away', async ({ page }) => {
  await newWorkbook(page);
  await start(page, 'A process');
  await typeLabel(page, 'Kickoff');
  await page
    .getByRole('menuitem', { name: 'File' })
    .or(page.getByRole('button', { name: 'File' }))
    .first()
    .click();
  await page
    .getByRole('menuitem', { name: /^New workbook/ })
    .first()
    .click();
  await expect(page.locator('dialog.leave .primary')).toBeFocused();
});
