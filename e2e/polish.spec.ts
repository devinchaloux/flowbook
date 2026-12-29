import type { Locator, Page } from '@playwright/test';
import {
  expect,
  menu,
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
    // Around its middle: a longer name makes it wider on both sides.
    const middle = (box: typeof after) => box.x + box.width / 2;
    expect(Math.abs(middle(after) - middle(before))).toBeLessThan(3);
    expect(Math.abs(after.y - before.y)).toBeLessThan(3);
  });
});

test.describe('Editor polish', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  const toolbarBox = async (page: Page) => (await stepToolbar(page).boundingBox())!;
  const covers = (
    a: { x: number; y: number; width: number; height: number },
    b: { x: number; y: number; width: number; height: number },
  ) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

  test('the step toolbar covers no step or connector label, at any zoom', async ({
    page,
    files,
  }) => {
    await openSample(page, files);
    for (const zoom of ['Control+0', 'Shift+Digit1']) {
      for (const label of ['Company size?', 'Rotate to Enterprise team']) {
        await node(page, label).click();
        await page.keyboard.press(zoom);
        await settled(page);
        await expect
          .poll(async () => {
            const bar = await toolbarBox(page);
            const others = [
              ...(await nodes(page).all()),
              ...(await page.locator('.edge-label').all()),
            ];
            const boxes = await Promise.all(others.map((o) => o.boundingBox()));
            return boxes.filter((b) => b && covers(bar, b)).length;
          })
          .toBe(0);
      }
    }
  });

  test('every type picker lists the types in the same order', async ({ page }) => {
    await newWorkbook(page);
    await page.getByRole('button', { name: /^A HubSpot workflow/ }).click();
    await typeLabel(page, 'Form submitted');
    const inOrder = async (items: Locator) => {
      const names = await items.allInnerTexts();
      return ['Enrollment trigger', 'Action', 'Delay', 'Branch', 'Goal / unenrollment', 'End'].map(
        (t) => names.findIndex((n) => n.replace('✓', '').trim().split('\n')[0] === t),
      );
    };
    const check = async (items: Locator) => {
      await expect(items.first()).toBeVisible();
      const at = await inOrder(items);
      expect(at[0]).toBeGreaterThanOrEqual(0);
      expect(at).toEqual(at.map((_, i) => at[0]! + i));
    };
    await stepToolbar(page).getByRole('button', { name: /^Type/ }).click();
    await check(page.getByRole('menuitemradio'));
    await page.keyboard.press('Escape');
    await page.getByRole('menubar').getByRole('menuitem', { name: 'Insert', exact: true }).click();
    await check(page.locator('.app-menu [role="menuitem"]'));
    await page.keyboard.press('Escape');
    await node(page, 'Form submitted').click();
    await page.keyboard.press('/');
    await check(page.getByRole('option'));
  });

  test('an empty sheet offers ways to start, then the keys stay in view and fit the selection', async ({
    page,
  }) => {
    await newWorkbook(page);
    await expect(page.getByText('adds the first step')).toBeVisible();
    await page.getByRole('button', { name: /^A HubSpot workflow/ }).click();
    await typeLabel(page, 'Form submitted');
    await expect(nodes(page)).toHaveAttribute('data-node-type', 'hubspot.trigger');
    const hint = page.getByText('adds the next step');
    const branch = page.getByText('adds a branch from it');
    await expect(hint).toBeVisible();
    await expect(branch).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.getByText('finishes and adds the next step')).toBeVisible();
    await typeLabel(page, 'Set lead status');
    await expect(hint).toBeVisible();
    await page.keyboard.press('ArrowUp');
    await expect(branch).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByText('adds a step', { exact: false })).toBeVisible();

    // Turned off under View, and it stays off.
    await menu(page, 'View', 'Show quick keys');
    await expect(page.locator('.quick-keys .keys')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Separate workflow' })).toBeVisible();
  });

  test('an empty sheet can start as a process or a decision tree', async ({ page }) => {
    await newWorkbook(page);
    const start = (name: RegExp) => page.getByRole('button', { name }).click();
    await start(/^A process/);
    await typeLabel(page, 'Request comes in');
    await expect(nodes(page)).toHaveAttribute('data-node-type', 'terminal');
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Check the request');
    await expect(node(page, 'Check the request')).toHaveAttribute('data-node-type', 'process');
    for (let i = 0; i < 2; i++) await page.keyboard.press('Control+z');
    await expect(nodes(page)).toHaveCount(0);

    await start(/^A decision tree/);
    await typeLabel(page, 'Is it urgent?');
    await expect(node(page, 'Is it urgent?')).toHaveAttribute('data-node-type', 'decision');
    await expect(page.getByTestId('edge-label')).toHaveText(['Yes', 'No']);

    // Escape while naming the first step brings the choice back.
    await page.getByRole('button', { name: 'Add sheet' }).click();
    await start(/^A HubSpot workflow/);
    await page.keyboard.press('Escape');
    await expect(page.getByText('What are you mapping?')).toBeVisible();
  });

  test('a template fills the empty sheet instead of adding another, and undoes', async ({
    page,
  }) => {
    await newWorkbook(page);
    await page.getByRole('button', { name: 'Use a template…' }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /^Lead routing/ })
      .click();
    await expect(node(page, 'Company size')).toBeVisible();
    await expect(page.locator('.sheet-tabs .tab-name')).toHaveText(['Lead routing']);
    await settled(page);
    await page.locator('.canvas').focus();
    await page.keyboard.press('Control+z');
    await expect(nodes(page)).toHaveCount(0);
  });

  test('Escape takes back a new step after typing, and only that step', async ({ page }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Start');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Oops');
    await page.keyboard.press('Escape');
    await expect(nodes(page)).toHaveCount(1);
    await expect(node(page, 'Start')).toBeVisible();
  });

  test('the notes marker opens the notes', async ({ page, files }) => {
    await openSample(page, files);
    const marker = nodes(page).getByRole('button', { name: 'Notes' }).first();
    await marker.click();
    await expect(
      page
        .getByRole('complementary', { name: 'Details' })
        .getByRole('textbox', { name: 'Notes', exact: true }),
    ).toBeVisible();
  });

  test('the shortcuts list opens at its top', async ({ page }) => {
    await newWorkbook(page);
    await page.locator('.canvas').focus();
    await page.keyboard.press('?');
    const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await expect(dialog.getByRole('heading', { name: 'Build' })).toBeInViewport();
    expect(await dialog.evaluate((d) => d.scrollTop)).toBe(0);
  });

  test('with no workbook open, only File and Help show', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByRole('menubar').getByRole('menuitem')).toHaveText(['File', 'Help']);
  });

  test('the connector toolbar covers no step', async ({ page, files }) => {
    await openSample(page, files);
    await settled(page);
    await page.locator('.edge-label').first().click();
    const bar = page.getByRole('toolbar', { name: 'Connector' });
    await expect(bar).toBeVisible();
    await expect
      .poll(async () => {
        const at = (await bar.boundingBox())!;
        const boxes = await Promise.all((await nodes(page).all()).map((n) => n.boundingBox()));
        return boxes.filter((b) => b && covers(at, b)).length;
      })
      .toBe(0);
  });

  test('a sheet tab menu opens on right-click and closes on Escape or a click away', async ({
    page,
    files,
  }) => {
    await openSample(page, files);
    const menu = page.getByRole('menu', { name: /^Actions for/ });
    await page.locator('.sheet-tabs .tab-name').nth(1).click({ button: 'right' });
    await expect(menu.getByRole('menuitem', { name: 'Rename' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem', { name: 'Sheet settings…' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await page.getByRole('button', { name: /^More actions/ }).click();
    await expect(menu).toBeVisible();
    await page.locator('.react-flow__pane').click({ position: { x: 20, y: 20 } });
    await expect(menu).toHaveCount(0);
  });

  test('Settings keeps its size and its Done button on every tab', async ({ page, files }) => {
    await openSample(page, files);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Settings' });
    const size = await dialog.boundingBox();
    for (const tab of [/^Sheet/, /^Branding/, /^Workbook/]) {
      await dialog.getByRole('tab', { name: tab }).click();
      expect(await dialog.boundingBox()).toEqual(size);
      await expect(dialog.getByRole('button', { name: 'Done' })).toBeInViewport();
    }
  });

  test('a toolbar menu fits in the canvas, however little room there is', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 480 });
    await newWorkbook(page);
    await page.getByRole('button', { name: /^A HubSpot workflow/ }).click();
    await typeLabel(page, 'Form submitted');
    await stepToolbar(page).getByRole('button', { name: /^Type/ }).click();
    const canvas = (await page.locator('.canvas').boundingBox())!;
    const menu = (await page.getByRole('menu', { name: 'Type' }).boundingBox())!;
    expect(menu.y).toBeGreaterThanOrEqual(canvas.y);
    expect(menu.y + menu.height).toBeLessThanOrEqual(canvas.y + canvas.height);
  });
});
