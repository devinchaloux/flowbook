import type { Page } from '@playwright/test';
import {
  expect,
  newWorkbook,
  node,
  openSample,
  openSettings,
  shareLink,
  stepToolbar,
  test,
  typeLabel,
  useTool,
} from './fixtures';

const details = (page: Page) => page.getByRole('complementary', { name: 'Details' });

/** How much of the workspace's width the canvas gets. */
async function canvasShare(page: Page) {
  return page.evaluate(() => {
    const canvas = document.querySelector('.react-flow')!.getBoundingClientRect().width;
    const workspace = document.querySelector('.workspace')!.getBoundingClientRect().width;
    return canvas / workspace;
  });
}

test.describe('Edit in place', () => {
  test('type, color and text size change on the canvas; the panel stays shut', async ({ page }) => {
    await newWorkbook(page);
    // Nothing selected: the canvas has the whole width, but for the bar of steps.
    expect(await canvasShare(page)).toBeGreaterThan(0.94);

    await page.keyboard.press('Enter');
    await typeLabel(page, 'Assign owner');
    const step = node(page, 'Assign owner');
    await expect(stepToolbar(page)).toBeVisible();
    await useTool(page, /^Type/, 'Action');
    await useTool(page, /^Color/, 'Purple');
    await stepToolbar(page).getByRole('button', { name: 'Large text' }).click();
    await expect(step).toHaveAttribute('data-node-type', 'hubspot.action');
    await expect(step).toHaveClass(/color-purple/);
    await expect(step).toHaveClass(/text-large/);
    await expect(stepToolbar(page).getByRole('button', { name: 'Large text' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // None of that opened the side panel, and the canvas kept its width.
    await expect(details(page)).toHaveCount(0);
    expect(await canvasShare(page)).toBeGreaterThan(0.94);

    // Alt+Enter opens the details for notes; Esc returns to the step, and they stay.
    await page.keyboard.press('Alt+Enter');
    await expect(details(page).getByRole('textbox', { name: 'Notes', exact: true })).toBeFocused();
    expect(await canvasShare(page)).toBeLessThan(0.9);
    await page.keyboard.press('Escape');
    await expect(details(page)).toBeVisible();
    await expect(step.locator('xpath=..')).toBeFocused();
    // Esc again lets go of the step, and the toolbar goes with it.
    await page.keyboard.press('Escape');
    await expect(stepToolbar(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Close notes and details' }).click();
    expect(await canvasShare(page)).toBeGreaterThan(0.94);

    // Undo takes back one change at a time.
    await page.keyboard.press('Control+z');
    await expect(step).not.toHaveClass(/text-large/);
    await expect(step).toHaveClass(/color-purple/);
  });

  test('the HubSpot action picker fills the label, and the label fills the fields', async ({
    page,
  }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter'); // a step with no label yet
    await useTool(page, /^Type/, 'Action');
    await stepToolbar(page).getByRole('button', { name: 'Choose action (HubSpot)' }).click();
    const search = page.getByRole('combobox', { name: 'Search actions' });
    await expect(search).toBeFocused();
    await search.fill('set prop');
    await expect(page.getByRole('listbox', { name: 'HubSpot actions' })).toContainText(
      'Set property: ___ = ___',
    );
    await page.keyboard.press('Enter');

    // The pattern lands in the label, with its first blank ready to type over.
    await typeLabel(page, 'Lifecycle stage', 'Tab');
    await typeLabel(page, 'Customer');
    const step = node(page, 'Set property: Lifecycle stage = Customer');
    await expect(step).toBeVisible();
    await expect(
      stepToolbar(page).getByRole('button', { name: 'Action: Set property' }),
    ).toBeVisible();

    await page.keyboard.press('Alt+Enter');
    await expect(details(page).getByRole('textbox', { name: 'Property', exact: true })).toHaveValue(
      'Lifecycle stage',
    );
    await expect(details(page).getByRole('textbox', { name: 'Value', exact: true })).toHaveValue(
      'Customer',
    );
    await page.keyboard.press('Escape');

    // Rewording the label keeps the fields in step.
    await page.keyboard.press('F2');
    await page.keyboard.press('ControlOrMeta+a');
    await typeLabel(page, 'Set property: Lead status = Open');
    await page.keyboard.press('Alt+Enter');
    await expect(details(page).getByRole('textbox', { name: 'Property', exact: true })).toHaveValue(
      'Lead status',
    );
    await expect(details(page).getByRole('textbox', { name: 'Value', exact: true })).toHaveValue(
      'Open',
    );
  });

  test('each HubSpot action has fields that fit it, for clients too', async ({ page, browser }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Create task: Call the lead');
    await useTool(page, /^Type/, 'Action');
    await page.keyboard.press('Alt+Enter');
    const field = (name: string) => details(page).getByRole('textbox', { name, exact: true });
    const kind = details(page).getByRole('combobox', { name: 'Action', exact: true });
    await expect(field('Property')).toBeVisible();

    await kind.fill('Create task');
    await expect(field('Property')).toHaveCount(0);
    await expect(field('Value')).toHaveCount(0);
    await field('Title').fill('Call the lead');
    await field('Assigned to').fill('Contact owner');
    await field('Due').fill('1 business day');

    const client = await (await browser.newContext()).newPage();
    await client.goto(await shareLink(page));
    await node(client, 'Create task: Call the lead').click();
    const read = client.getByRole('complementary', { name: 'Step details' });
    await expect(read.locator('dt')).toHaveText(['Action', 'Title', 'Assigned to', 'Due']);
    await client.context().close();

    await node(page, 'Create task: Call the lead').click();
    if ((await details(page).count()) === 0) await page.keyboard.press('Alt+Enter');
    await kind.fill('Rotate owner');
    await expect(field('Team or users')).toHaveValue('Call the lead');
    // Nothing typed is dropped when the action changes.
    await expect(field('Due')).toHaveValue('1 business day');
  });

  test('one Settings dialog, with tabs for the workbook, the sheet and branding', async ({
    page,
  }) => {
    await newWorkbook(page);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Settings' });
    const tab = (name: RegExp) => dialog.getByRole('tab', { name });
    await expect(tab(/^Workbook/)).toHaveAttribute('aria-selected', 'true');
    await tab(/^Workbook/).focus();
    await page.keyboard.press('ArrowRight');
    await expect(tab(/^Sheet/)).toHaveAttribute('aria-selected', 'true');
    await expect(tab(/^Sheet/)).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(tab(/^Branding/)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    // The sheet's title opens its own tab, and so does the sheet tab's menu.
    const sheet = await openSettings(page, 'Sheet');
    await sheet.getByLabel('Title').fill('Renewals');
    await sheet.getByRole('button', { name: 'Done' }).click();
    await expect(page.locator('.sheet-header').getByRole('heading')).toHaveText('Renewals');
    await page.getByRole('button', { name: 'More actions for Renewals' }).click();
    await page.getByRole('menuitem', { name: 'Sheet settings…' }).click();
    await expect(tab(/^Sheet: Renewals/)).toHaveAttribute('aria-selected', 'true');
  });

  test('Ctrl+F finds steps on every sheet', async ({ page, files }) => {
    await openSample(page, files);
    await page.locator('.react-flow__pane').click();
    await page.keyboard.press('ControlOrMeta+f');
    const find = page
      .getByRole('searchbox', { name: 'Find steps' })
      .or(page.getByRole('textbox', { name: 'Find steps' }));
    await expect(find).toBeFocused();
    const count = page.locator('#find-count');

    await find.fill('nurture');
    await expect(count).toHaveText('1 of 1');
    await expect(node(page, 'Enroll in SMB nurture').locator('xpath=..')).toHaveClass(/selected/);

    // A match on another sheet names that sheet; Enter goes there.
    await find.fill('case study');
    await expect(count).toHaveText('1 of 1 · SMB nurture');
    await page.keyboard.press('Enter');
    await expect(page.locator('.sheet-header').getByRole('heading')).toHaveText('SMB nurture');
    await expect(node(page, 'Send case study').locator('xpath=..')).toHaveClass(/selected/);

    await find.fill('no such step');
    await expect(count).toHaveText('No matches');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('search', { name: 'Find' })).toHaveCount(0);
  });

  test('a selected connector gets its own toolbar: label, line, arrow and shape', async ({
    page,
  }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Start', 'Tab');
    await typeLabel(page, 'Next');
    await page.keyboard.press('Escape');
    // The connector runs straight down, so its box has no width: click its middle.
    const edge = page.locator('.react-flow__edge').first();
    const line = (await edge.locator('.react-flow__edge-interaction').boundingBox())!;
    await page.mouse.click(line.x + line.width / 2, line.y + line.height / 2);
    const toolbar = page.getByRole('toolbar', { name: 'Connector' });
    await expect(toolbar).toBeVisible();

    const path = edge.locator('.react-flow__edge-path');
    await toolbar.getByRole('button', { name: 'Line: Solid' }).click();
    await page.getByRole('menuitemradio', { name: 'Dashed' }).click();
    await expect(path).toHaveCSS('stroke-dasharray', /\d/);
    // Arrowheads at both ends, none, then one again; and the other way round.
    await toolbar.getByRole('button', { name: 'Arrow: One way' }).click();
    await page.getByRole('menuitemradio', { name: 'Both ways' }).click();
    await expect(path).toHaveAttribute('marker-start', /url/);
    await expect(path).toHaveAttribute('marker-end', /url/);
    await toolbar.getByRole('button', { name: 'Arrow: Both ways' }).click();
    await expect(page.getByRole('menuitem', { name: 'Flip direction' })).toHaveCount(0);
    await page.getByRole('menuitemradio', { name: 'No arrow' }).click();
    await expect(path).not.toHaveAttribute('marker-end', /url/);
    await toolbar.getByRole('button', { name: 'Arrow: No arrow' }).click();
    await page.getByRole('menuitemradio', { name: 'One way' }).click();
    const top = async (name: string) => (await node(page, name).boundingBox())!.y;
    expect(await top('Start')).toBeLessThan(await top('Next'));
    await toolbar.getByRole('button', { name: 'Arrow: One way' }).click();
    await page.getByRole('menuitem', { name: 'Flip direction' }).click();
    await expect.poll(async () => (await top('Next')) < (await top('Start'))).toBe(true);
    await expect(toolbar).toBeVisible();

    await toolbar.getByRole('button', { name: 'Shape: Right angles' }).click();
    await page.getByRole('menuitemradio', { name: 'Curved' }).click();
    await expect(path).toHaveAttribute('d', /C/);

    await toolbar.getByRole('button', { name: 'Add label' }).click();
    await typeLabel(page, 'Yes');
    await expect(page.getByTestId('edge-label')).toHaveText('Yes');
  });
});
