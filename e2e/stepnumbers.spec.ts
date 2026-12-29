import type { Page } from '@playwright/test';
import { expect, menu, node, openSample, routingWorkbook, shareLink, test } from './fixtures';

const numberOf = (page: Page, label: string) => node(page, label).locator('.step-number');
const showNumbers = (page: Page) => menu(page, 'View', /^Show step numbers/);

test('step numbers show in the editor, the client copy and exports, and Find goes to one', async ({
  page,
  files,
  browser,
}) => {
  await openSample(page, files, 'Routing.flowbook', routingWorkbook(), 'Lead routing');
  await expect(page.locator('.step-number')).toHaveCount(0);
  await showNumbers(page);
  await expect(page.locator('.step-number')).toHaveCount(13);
  await expect(numberOf(page, 'Lead comes in')).toHaveText('1');
  await expect(numberOf(page, 'North America queue')).toHaveText('3');
  const smb = await numberOf(page, 'SMB rep').innerText();

  // Collapsing leaves the numbers as they are.
  await node(page, 'EMEA queue').click();
  await page.keyboard.press('Control+.');
  await expect(node(page, 'German team')).toHaveCount(0);
  const partner = await numberOf(page, 'Partner hand-off').innerText();

  await page.keyboard.press('Control+f');
  await page.keyboard.type(`step ${smb}`);
  await page.keyboard.press('Enter');
  await expect(page.locator('.react-flow__node.selected')).toContainText('SMB rep');
  await page.keyboard.press('Escape');

  const link = await shareLink(page);
  const client = await browser.newPage();
  await client.goto(link);
  await expect(numberOf(client, 'North America queue')).toHaveText('3');
  await numberOf(client, 'North America queue').click();
  await expect(client.getByRole('complementary', { name: 'Step details' })).toContainText('Step 3');
  await client.getByRole('searchbox').fill(partner);
  await client.keyboard.press('Enter');
  await expect(client.locator('.react-flow__node.selected')).toContainText('Partner hand-off');
  await client.close();

  await page.getByRole('button', { name: 'Export…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Export' });
  await dialog.getByRole('radio', { name: /SVG/ }).check();
  await dialog.getByRole('button', { name: 'Save SVG…' }).click();
  await expect(dialog.getByRole('status')).toContainText('Saved');
  const svg = await files.read('Northwind routing - Lead routing.svg');
  expect(svg).toContain('>13</text>');
  await dialog.getByRole('button', { name: 'Done' }).click();

  await showNumbers(page);
  await expect(page.locator('.step-number')).toHaveCount(0);
});

test('a new step moves the numbers after it along', async ({ page, files }) => {
  await openSample(page, files, 'Routing.flowbook', routingWorkbook(), 'Lead routing');
  await showNumbers(page);
  await expect(numberOf(page, 'Which region?')).toHaveText('2');
  await node(page, 'Lead comes in').click();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Clean the data');
  await page.keyboard.press('Enter');
  await expect(numberOf(page, 'Clean the data')).toHaveText('2');
  await expect(numberOf(page, 'Which region?')).toHaveText('3');
});
