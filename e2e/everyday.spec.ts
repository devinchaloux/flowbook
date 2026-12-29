import type { Page } from '@playwright/test';
import {
  expect,
  menu,
  newWorkbook,
  node,
  nodeLabels,
  nodes,
  openDetails,
  openSample,
  sample,
  sheetTab,
  sheetTabs,
  still,
  test,
  typeLabel,
} from './fixtures';

const activeTab = (page: Page) => page.locator('.sheet-tabs .tab.active .tab-name');
const place = async (page: Page, label: string) => (await node(page, label).boundingBox())!;

/** Drop a file on the window, as if from the desktop. */
const drop = (page: Page, name: string, text: string) =>
  page.evaluate(
    ([n, t]) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([t!], n!));
      for (const type of ['dragover', 'drop'])
        document.body.dispatchEvent(
          new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }),
        );
    },
    [name, text],
  );

test.describe('picking up where you left off', () => {
  test('a sheet, and a reopened workbook, show what they showed before', async ({
    page,
    files,
  }) => {
    await openSample(page, files);
    await still(page);
    const [first, second] = await sheetTabs(page).allInnerTexts();
    const label = 'Contact created from demo form';
    await page.mouse.move(700, 450);
    await page.mouse.wheel(60, 80);
    await still(page);
    const left = await place(page, label);

    await page.keyboard.press('Alt+ArrowDown');
    await expect(activeTab(page)).toHaveText(second!);
    await still(page);
    await page.keyboard.press('Alt+ArrowUp');
    await expect(activeTab(page)).toHaveText(first!);
    await still(page);
    const back = await place(page, label);
    expect(Math.abs(back.x - left.x)).toBeLessThan(2);
    expect(Math.abs(back.y - left.y)).toBeLessThan(2);

    await sheetTab(page, second!).click();
    await still(page);
    await page.reload();
    await page.getByRole('button', { name: 'Example.flowbook' }).click();
    await expect(activeTab(page)).toHaveText(second!);
    await sheetTab(page, first!).click();
    await still(page);
    expect(Math.abs((await place(page, label)).y - left.y)).toBeLessThan(2);
  });

  test('the browser tab names the workbook', async ({ page, files }) => {
    await newWorkbook(page);
    await expect(page).toHaveTitle('Untitled workbook - Flowbook');
    await page.keyboard.press('Enter');
    await typeLabel(page, 'First');
    await expect(page).toHaveTitle('• Untitled workbook - Flowbook');
    await openSample(page, files);
    await expect(page).not.toHaveTitle(/•|Untitled/);
  });
});

test.describe('dropping a file on the window', () => {
  test('opens a workbook, and says when it is not one', async ({ page }) => {
    await page.goto('./');
    await drop(page, 'photo.png', 'x');
    await expect(page.getByRole('alert')).toContainText('isn’t a Flowbook workbook');
    await drop(page, 'Dropped.flowbook', sample);
    await expect(sheetTab(page, 'Inbound lead routing')).toBeVisible();
    await expect(page.locator('.drop-file')).toHaveCount(0);
  });

  test('asks about unsaved work first', async ({ page }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Not saved');
    await drop(page, 'Dropped.flowbook', sample);
    const dialog = page.getByRole('dialog', { name: /Save changes/ });
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    expect(await nodeLabels(page)).toEqual(['Not saved']);
  });
});

test.describe('earlier versions', () => {
  const versions = (page: Page) => page.getByRole('dialog', { name: 'Earlier versions' });

  test('go back to how a workbook was when it was opened, and undo that', async ({
    page,
    files,
  }) => {
    await openSample(page, files);
    const before = (await nodeLabels(page)).sort();
    await node(page, 'Contact created from demo form').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await expect(nodes(page)).toHaveCount(0);
    await expect(page.getByText(/^Saved /)).toBeVisible();

    // Closed and opened again: Undo has nothing left, and the file is already saved over.
    await page.reload();
    await page.getByRole('button', { name: 'Example.flowbook' }).click();
    await expect(sheetTab(page, 'Inbound lead routing')).toBeVisible();
    await menu(page, 'File', 'Earlier versions…');
    const rows = versions(page).getByRole('listitem');
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('more than now');
    await rows.getByRole('button').click();
    await expect(versions(page)).toBeHidden();
    await expect(nodes(page)).toHaveCount(before.length);
    expect((await nodeLabels(page)).sort()).toEqual(before);
    await expect(page.getByText(/^This is the workbook from today/)).toBeVisible();

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(nodes(page)).toHaveCount(0);
  });

  test('a new workbook has none yet', async ({ page }) => {
    await newWorkbook(page);
    await menu(page, 'File', 'Earlier versions…');
    await expect(versions(page)).toContainText('There are none yet');
  });

  test('changes that were not saved to a file can be had back', async ({ page, files }) => {
    await page.addInitScript(() => localStorage.setItem('flowbook.autosave', 'off'));
    await openSample(page, files);
    await node(page, 'Contact created from demo form').click();
    await page.keyboard.press('Tab');
    await typeLabel(page, 'Thrown away');
    await menu(page, 'File', 'New workbook');
    await page.getByRole('button', { name: 'Don’t save' }).click();
    await expect(page).toHaveTitle('Untitled workbook - Flowbook');
    await menu(page, 'File', 'Open…');
    await expect(sheetTab(page, 'Inbound lead routing')).toBeVisible();
    expect(await nodeLabels(page)).not.toContain('Thrown away');
    await menu(page, 'File', 'Earlier versions…');
    await versions(page).getByRole('listitem').getByText('1 more than now').waitFor();
    await versions(page)
      .getByRole('listitem')
      .filter({ hasText: '1 more than now' })
      .getByRole('button')
      .click();
    await expect(node(page, 'Thrown away')).toBeVisible();
  });
});

test('HubSpot fields suggest the names used elsewhere in the workbook', async ({ page }) => {
  await newWorkbook(page);
  await page.getByRole('button', { name: /A HubSpot workflow/ }).click();
  await typeLabel(page, 'Form is submitted');
  await page.keyboard.press('Enter');
  await typeLabel(page, 'Set property: Lead status = New');
  await page.keyboard.press('Enter');
  await typeLabel(page, 'Set property');
  const panel = await openDetails(page);
  const offered = (key: string) =>
    panel.locator(`#used-${key} option`).evaluateAll((o) => o.map((x) => x.getAttribute('value')));
  await expect.poll(() => offered('property')).toEqual(['Lead status']);
  await panel.getByLabel('Property', { exact: true }).fill('lead status');
  await expect.poll(() => offered('value')).toEqual(['New']);
});
