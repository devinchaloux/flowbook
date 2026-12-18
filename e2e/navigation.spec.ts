import type { Page } from '@playwright/test';
import {
  expect,
  newWorkbook,
  node,
  nodes,
  openSample,
  routingWorkbook,
  shareLink,
  test,
  typeLabel,
} from './fixtures';

const zoomLevel = (page: Page) =>
  page.getByRole('toolbar', { name: 'Zoom' }).getByRole('button', { name: /^Zoom \d+%/ });

/** The canvas's pan and zoom, read from React Flow's transform. */
async function viewport(page: Page) {
  return page.locator('.react-flow__viewport').evaluate((el) => {
    const m = new DOMMatrixReadOnly(getComputedStyle(el).transform);
    return { x: m.e, y: m.f, zoom: m.a };
  });
}

/** True when the element is fully inside the canvas on screen. */
async function inView(page: Page, label: string) {
  const canvas = (await page.locator('.react-flow').first().boundingBox())!;
  const box = (await node(page, label).boundingBox())!;
  return (
    box.x >= canvas.x &&
    box.y >= canvas.y &&
    box.x + box.width <= canvas.x + canvas.width &&
    box.y + box.height <= canvas.y + canvas.height
  );
}

/** True when every step is fully inside the canvas. */
async function allInView(page: Page) {
  const canvas = (await page.locator('.react-flow').first().boundingBox())!;
  const boxes = await nodes(page).evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    }),
  );
  return boxes.every(
    (b) =>
      b.x >= canvas.x &&
      b.y >= canvas.y &&
      b.x + b.width <= canvas.x + canvas.width &&
      b.y + b.height <= canvas.y + canvas.height,
  );
}

async function leadRouting(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: 'New from a template…' }).click();
  await page.getByRole('button', { name: /Lead routing/ }).click();
  await expect(page.locator('.canvas')).toHaveAttribute('data-layout', 'idle');
}

test.describe('moving around the canvas', () => {
  test('Lead routing opens at 100% with the trigger in view; scroll pans, a drag selects', async ({
    page,
  }) => {
    await leadRouting(page);
    const trigger = 'Contact submits a demo request form';
    await expect(zoomLevel(page)).toHaveText('100%');
    await expect.poll(() => inView(page, trigger)).toBe(true);
    // Clear of the toolbar floating over the top of the canvas.
    const toolbar = (await page.locator('.canvas-toolbar').boundingBox())!;
    expect((await node(page, trigger).boundingBox())!.y).toBeGreaterThan(
      toolbar.y + toolbar.height,
    );

    // Scrolling moves the canvas and leaves the zoom alone.
    const canvas = (await page.locator('.react-flow__pane').boundingBox())!;
    await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
    const before = await viewport(page);
    await page.mouse.wheel(0, 250);
    await expect.poll(async () => (await viewport(page)).y).toBeLessThan(before.y - 100);
    expect((await viewport(page)).zoom).toBeCloseTo(1);
    // Ctrl/⌘+scroll zooms.
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, 200);
    await page.keyboard.up('Control');
    await expect.poll(async () => (await viewport(page)).zoom).toBeLessThan(0.95);
    await page.keyboard.press('ControlOrMeta+0');
    await expect(zoomLevel(page)).toHaveText('100%');

    // Back to the top, then drag across the first three steps from empty space.
    await page.mouse.wheel(0, -250);
    await expect.poll(() => inView(page, trigger)).toBe(true);
    const labels = [trigger, 'Set property: Lead status = New', 'Country is in a sales territory?'];
    const boxes = await Promise.all(labels.map(async (l) => (await node(page, l).boundingBox())!));
    const left = Math.min(...boxes.map((b) => b.x)) - 24;
    const top = Math.min(...boxes.map((b) => b.y)) - 10;
    const right = Math.max(...boxes.map((b) => b.x + b.width)) + 24;
    const bottom = Math.max(...boxes.map((b) => b.y + b.height)) + 10;
    await page.mouse.move(left, top);
    await page.mouse.down();
    await page.mouse.move(right, bottom, { steps: 10 });
    await page.mouse.up();
    await expect(page.locator('.react-flow__node.selected')).toHaveCount(3);
  });

  test('the zoom control and shortcuts: −, +, 100%, Fit and zoom to the selection', async ({
    page,
  }) => {
    await leadRouting(page);
    const bar = page.getByRole('toolbar', { name: 'Zoom' });
    await bar.getByRole('button', { name: 'Zoom out' }).click();
    await expect(zoomLevel(page)).toHaveText('75%');
    await bar.getByRole('button', { name: 'Zoom in' }).click();
    await expect(zoomLevel(page)).toHaveText('100%');
    await page.keyboard.press('ControlOrMeta+Equal');
    await expect(zoomLevel(page)).toHaveText('125%');

    // Fit shows every step, however small.
    await bar.getByRole('button', { name: 'Fit' }).click();
    await expect.poll(async () => (await viewport(page)).zoom).toBeLessThan(0.75);
    await expect.poll(() => allInView(page)).toBe(true);
    await zoomLevel(page).click();
    await expect(zoomLevel(page)).toHaveText('100%');

    // Shift+2 frames the selected step; Shift+1 fits again.
    await page.keyboard.press('ControlOrMeta+Minus');
    await page.keyboard.press('ControlOrMeta+Minus');
    await page.keyboard.press('ControlOrMeta+Minus');
    await node(page, 'Done').click();
    await page.keyboard.press('Shift+Digit2');
    await expect(zoomLevel(page)).toHaveText('100%');
    await expect.poll(() => inView(page, 'Done')).toBe(true);
    await page.keyboard.press('Shift+Digit1');
    await expect.poll(async () => (await viewport(page)).zoom).toBeLessThan(0.75);
  });

  test('a small sheet that fits at a readable size opens whole', async ({ page, files }) => {
    await openSample(page, files, 'Routing.flowbook', routingWorkbook(), 'Lead routing');
    await expect(page.locator('.canvas')).toHaveAttribute('data-layout', 'idle');
    await expect.poll(async () => (await viewport(page)).zoom).toBeGreaterThanOrEqual(0.75);
    await expect.poll(() => allInView(page)).toBe(true);
  });

  test('clients scroll to move around and open at a readable size', async ({ page, browser }) => {
    await leadRouting(page);
    const client = await (await browser.newContext()).newPage();
    await client.goto(await shareLink(page));
    await expect(zoomLevel(client)).toHaveText('100%');
    await expect.poll(() => inView(client, 'Contact submits a demo request form')).toBe(true);
    const pane = (await client.locator('.react-flow__pane').boundingBox())!;
    await client.mouse.move(pane.x + pane.width / 2, pane.y + pane.height / 2);
    const before = await viewport(client);
    await client.mouse.wheel(0, 250);
    await expect.poll(async () => (await viewport(client)).y).toBeLessThan(before.y - 100);
    await client.keyboard.press('Shift+Digit1');
    await expect.poll(async () => (await viewport(client)).zoom).toBeLessThan(0.75);
    await client.context().close();
  });
});

test.describe('quick building', () => {
  test('a label ending in ? becomes a decision with Yes and No; Undo keeps the label', async ({
    page,
  }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Form submitted', 'Tab');
    await typeLabel(page, 'Is it a lead?');
    await expect(node(page, 'Is it a lead?')).toHaveAttribute('data-node-type', 'decision');
    await expect(nodes(page)).toHaveCount(4);
    await expect(page.getByTestId('edge-label')).toHaveText(['Yes', 'No']);

    await page.keyboard.press('ControlOrMeta+z');
    await expect(nodes(page)).toHaveCount(2);
    await expect(node(page, 'Is it a lead?')).toHaveAttribute('data-node-type', 'process');

    // Tab after a question goes straight on to its Yes branch.
    await page.keyboard.press('F2');
    await page.keyboard.press('End');
    await typeLabel(page, ' Really?', 'Tab');
    await typeLabel(page, 'Route to sales');
    await expect(node(page, 'Route to sales')).toBeVisible();
    await expect(nodes(page)).toHaveCount(4);
    await expect(page.getByTestId('edge-label')).toHaveText(['Yes', 'No']);
  });

  test('right-click menus on a step, a connector and the canvas', async ({ page }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Start here');

    await node(page, 'Start here').click({ button: 'right' });
    const menu = page.getByRole('menu', { name: 'Step actions' });
    await expect(menu.getByRole('menuitem', { name: 'Edit label' })).toBeFocused();
    await menu.getByRole('menuitem', { name: 'Add step after' }).click();
    await typeLabel(page, 'Next step');
    await expect(nodes(page)).toHaveCount(2);

    // Color from the menu.
    await node(page, 'Next step').click({ button: 'right' });
    await menu.getByRole('menuitemradio', { name: 'Green' }).click();
    await expect(menu).toHaveCount(0);
    await expect(node(page, 'Next step')).toHaveClass(/color-green/);

    // A connector: dashed line, then delete it. (Let go of the step first: its toolbar floats
    // over the connector.)
    await page.keyboard.press('Escape');
    await page.locator('.react-flow__edge').first().click({ button: 'right', force: true });
    const edgeMenu = page.getByRole('menu', { name: 'Connector actions' });
    await edgeMenu.getByRole('menuitemradio', { name: 'Dashed line' }).click();
    await page.locator('.react-flow__edge').first().click({ button: 'right', force: true });
    await expect(edgeMenu.getByRole('menuitemradio', { name: 'Dashed line' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await page.keyboard.press('Escape');
    await expect(edgeMenu).toHaveCount(0);

    // The canvas: add a step where you clicked.
    const pane = (await page.locator('.react-flow__pane').boundingBox())!;
    await page.mouse.click(pane.x + 120, pane.y + pane.height - 120, { button: 'right' });
    await page
      .getByRole('menu', { name: 'Canvas actions' })
      .getByRole('menuitem', { name: 'Add step here' })
      .click();
    await typeLabel(page, 'Loose step');
    await expect(nodes(page)).toHaveCount(3);

    // Delete from the menu, with keyboard navigation.
    await node(page, 'Loose step').click({ button: 'right' });
    await page.keyboard.press('End');
    await expect(menu.getByRole('menuitem', { name: 'Delete' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(nodes(page)).toHaveCount(2);
  });
});

test.describe('less on screen', () => {
  test('rename in place; legend and minimap off by default; diagnostics under Help', async ({
    page,
  }) => {
    await newWorkbook(page);
    await page.getByRole('button', { name: 'Untitled workbook' }).click();
    const name = page.getByRole('textbox', { name: 'Workbook name' });
    await name.fill('Q3 routing');
    await name.press('Enter');
    await expect(page.getByRole('button', { name: 'Q3 routing' })).toBeVisible();
    await page.getByRole('button', { name: 'Q3 routing' }).click();
    await name.fill('Not this');
    await name.press('Escape');
    await expect(page.getByRole('button', { name: 'Q3 routing' })).toBeVisible();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(page.getByRole('button', { name: 'Untitled workbook' })).toBeVisible();

    await expect(page.locator('.react-flow__minimap')).toHaveCount(0);
    const bar = page.getByRole('toolbar', { name: 'Zoom' });
    await bar.getByRole('button', { name: 'Map' }).click();
    await expect(page.locator('.react-flow__minimap')).toHaveCount(1);
    await expect(bar.getByRole('button', { name: 'Map' })).toHaveAttribute('aria-pressed', 'true');
    // The choice is remembered.
    await page.reload();
    await page.getByRole('button', { name: 'New workbook' }).click();
    await expect(page.locator('.react-flow__minimap')).toHaveCount(1);

    await expect(page.getByText(/^Diagnostics/)).toHaveCount(0);
    await page.getByRole('button', { name: 'Help' }).click();
    await page.getByRole('menuitem', { name: 'Diagnostics…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Diagnostics' });
    await expect(dialog.getByRole('button', { name: 'Copy diagnostics' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: 'Help' }).click();
    await page.getByRole('menuitem', { name: 'Keyboard shortcuts' }).click();
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  });
});
