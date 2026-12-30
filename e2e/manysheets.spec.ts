import type { Page } from '@playwright/test';
import {
  expect,
  manySheets,
  manyTitles,
  menu,
  node,
  openSample,
  shareLink,
  sheetTab,
  sheetTabs,
  test,
} from './fixtures';

const activeTab = (page: Page) => page.locator('.sheet-tabs .tab.active .tab-name');
const list = (page: Page) => page.getByRole('dialog', { name: 'All sheets' });
const rows = (page: Page) => list(page).getByRole('option');
const open = (page: Page, files: Parameters<typeof openSample>[1]) =>
  openSample(page, files, 'Many.flowbook', manySheets(), 'Lead capture');

test.describe('many sheets', () => {
  test('the tabs stay in one row, and the one on screen stays in sight', async ({
    page,
    files,
  }) => {
    await open(page, files);
    const bar = page.locator('.sheet-tabs');
    expect((await bar.boundingBox())!.height).toBeLessThan(45);
    const [earlier, later] = [
      bar.locator('.tab-scroll').first(),
      bar.locator('.tab-scroll').last(),
    ];
    await expect(earlier).toBeDisabled();

    await later.click();
    await expect(earlier).toBeEnabled();
    await expect(sheetTab(page, 'Lead capture')).not.toBeInViewport();
    await bar.locator('.tab-strip').hover();
    await page.mouse.wheel(0, 9000);
    await expect(later).toBeDisabled();
    await expect(sheetTab(page, 'Quarterly review')).toBeInViewport({ ratio: 0.98 });
    await expect(page.getByRole('button', { name: 'Add sheet' })).toBeInViewport({ ratio: 1 });

    await page.locator('.react-flow__pane').click({ position: { x: 20, y: 20 } });
    await page.keyboard.press('Alt+ArrowDown');
    await expect(activeTab(page)).toHaveText('Lead routing');
    await expect(activeTab(page)).toBeInViewport({ ratio: 1 });
  });

  test('a tab’s menu shows whole, above a tab at the end of the row', async ({ page, files }) => {
    await open(page, files);
    await page.locator('.sheet-tabs .tab-strip').hover();
    await page.mouse.wheel(0, 9000);
    await sheetTab(page, 'Quarterly review').click({ button: 'right' });
    const actions = page.getByRole('menu', { name: 'Actions for Quarterly review' });
    await expect(actions.getByRole('menuitem', { name: 'Delete' })).toBeInViewport({ ratio: 1 });
    const tab = (await page.locator('.sheet-tabs .tab.active').boundingBox())!;
    const box = (await actions.boundingBox())!;
    expect(Math.abs(box.x + box.width - (tab.x + tab.width))).toBeLessThan(3);
    await actions.getByRole('menuitem', { name: 'Move left' }).click();
    await expect(sheetTabs(page).nth(22)).toHaveText('Quarterly review');
  });

  test('finds a sheet by part of its name, with the keyboard or the mouse', async ({
    page,
    files,
  }) => {
    await open(page, files);
    await page.keyboard.press('ControlOrMeta+k');
    await expect(rows(page)).toHaveCount(manyTitles.length);
    await expect(rows(page).first()).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.type('rout');
    await expect(rows(page).locator('.name').first()).toHaveText('Lead routing');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(list(page)).toHaveCount(0);
    await expect(activeTab(page)).toHaveText('Renewal routing (old)');
    await expect(activeTab(page)).toBeInViewport({ ratio: 1 });
    // The keyboard is back on the canvas.
    await page.keyboard.press('Alt+ArrowDown');
    await expect(activeTab(page)).toHaveText('Ticket triage');

    await page.getByRole('button', { name: '24 sheets' }).click();
    await rows(page).filter({ hasText: 'Saved views' }).click();
    await expect(activeTab(page)).toHaveText('Saved views');

    await menu(page, 'View', 'Go to sheet…');
    await expect(page.getByRole('combobox', { name: 'Find a sheet' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(list(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: '24 sheets' })).toBeFocused();
    await expect(activeTab(page)).toHaveText('Saved views');
  });

  test('offers to find the text in the steps instead', async ({ page, files }) => {
    await open(page, files);
    await page.keyboard.press('ControlOrMeta+k');
    await page.keyboard.type('work on ticket');
    await expect(list(page).getByText('No sheet has that name.')).toBeVisible();
    await expect(rows(page)).toHaveText(['Find “work on ticket” in 2 steps on 2 sheets']);
    await page.keyboard.press('Enter');
    await expect(activeTab(page)).toHaveText('Ticket triage');
    await expect(node(page, 'Work on ticket triage')).toBeVisible();
    await expect(page.locator('#find-count')).toHaveText('1 of 2 · Ticket triage');
    await page.keyboard.press('Enter');
    await expect(activeTab(page)).toHaveText('Ticket escalation');
  });

  test('the list still works with the menus hidden for a call', async ({ page, files }) => {
    await open(page, files);
    await page.keyboard.press('ControlOrMeta+\\');
    await expect(page.getByRole('button', { name: 'Add sheet' })).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+k');
    await page.keyboard.type('partner pay');
    await page.keyboard.press('Enter');
    await expect(activeTab(page)).toHaveText('Partner payouts');
    await expect(activeTab(page)).toBeInViewport({ ratio: 0.98 });
  });

  test('clients get the same row and list', async ({ page, files, browser }) => {
    await open(page, files);
    const client = await browser.newPage({ viewport: { width: 390, height: 800 } });
    await client.goto(await shareLink(page));
    const tab = (name: string) => client.getByRole('tab', { name });
    await expect(tab('Lead capture')).toHaveAttribute('aria-selected', 'true');
    await client.getByRole('button', { name: '24 sheets' }).click();
    await expect(list(client)).toBeInViewport({ ratio: 1 });
    await client.keyboard.type('health');
    await expect(rows(client)).toHaveText(['Customer health score']);
    await client.keyboard.press('Enter');
    await expect(tab('Customer health score')).toHaveAttribute('aria-selected', 'true');
    await expect(tab('Customer health score')).toBeFocused();
    await expect(tab('Customer health score')).toBeInViewport({ ratio: 0.98 });
    // Also a name too long for the row, on a narrower phone.
    await client.setViewportSize({ width: 360, height: 800 });
    await tab('Customer health score').press('Home');
    for (let i = 0; i < 6; i++) await client.keyboard.press('ArrowRight');
    await expect(tab(manyTitles[6]!)).toBeFocused();
    await expect(tab(manyTitles[6]!)).toBeInViewport({ ratio: 0.98 });
    await client.close();
  });
});
