import type { Page } from '@playwright/test';
import { expect, menu, nodeLabels, sheetTab, sheetTabs, test } from './fixtures';
import { exampleXmind, makeZip, topic } from './xmindFile';

/** Drop a file on the window, as if from the desktop. */
const drop = (page: Page, name: string, data: Buffer) =>
  page.evaluate(
    ([n, base64]) => {
      const dataTransfer = new DataTransfer();
      const bytes = Uint8Array.from(atob(base64!), (c) => c.charCodeAt(0));
      dataTransfer.items.add(new File([bytes], n!));
      for (const type of ['dragover', 'drop'])
        document.body.dispatchEvent(
          new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }),
        );
    },
    [name, data.toString('base64')],
  );

test('an Xmind file dropped on the window opens as a new workbook, laid out', async ({ page }) => {
  await page.goto('./');
  await drop(page, 'Acme maps.xmind', exampleXmind());
  await expect(sheetTabs(page)).toHaveText(['Teams', 'Route new leads']);
  await expect(page.locator('.workbook-name')).toHaveText('Acme maps');
  await expect(page.getByText('Copied 2 maps from Xmind.')).toBeVisible();
  // It has no file of its own yet, and Save must never write to the Xmind file.
  await expect(page.getByRole('button', { name: 'Save to computer' })).toBeVisible();
  expect((await nodeLabels(page)).sort()).toEqual(['Acme', 'East', 'Sales', 'Service', 'West']);

  await sheetTab(page, 'Route new leads').click();
  await expect(page.locator('[data-node-type="hubspot.branch"]')).toHaveCount(2);
  const boxes = await page.getByTestId('node').evaluateAll((all) =>
    all.map((n) => {
      const { x, y, width, height } = n.getBoundingClientRect();
      return { x, y, width, height };
    }),
  );
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(i + 1))
      expect(
        a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height,
      ).toBe(false);
});

test('the File menu imports one too, and says what is left out', async ({ page, files }) => {
  await page.goto('./');
  const root = topic('Root', [topic('Logo', [], { image: { src: 'xap:a.png' } })]);
  const data = makeZip({ 'content.json': JSON.stringify([{ title: 'Map', rootTopic: root }]) });
  await files.write('placeholder.xmind', '');
  await page.evaluate(async (base64) => {
    const folder = await navigator.storage.getDirectory();
    const handle = await folder.getFileHandle('placeholder.xmind');
    const w = await handle.createWritable();
    await w.write(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
    await w.close();
    Object.assign(window, { showOpenFilePicker: async () => [handle] });
  }, data.toString('base64'));
  await menu(page, 'File', 'Import from Xmind…');
  await expect(sheetTabs(page)).toHaveText(['Map']);
  await expect(page.getByText('Left out: 1 picture.')).toBeVisible();
});

test('a damaged Xmind file leaves everything as it was', async ({ page }) => {
  await page.goto('./');
  await drop(page, 'Broken.xmind', Buffer.from('not a zip'));
  await expect(page.getByRole('alert')).toContainText('can’t read this Xmind file');
  await expect(page.getByRole('button', { name: 'New workbook' })).toBeVisible();
});
