import type { Page } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { expect, node, nodes, openSample, routingWorkbook, test, type Files } from './fixtures';

/** The routing workbook in a typeface, with a label holding a character most typefaces lack. */
function workbookIn(typeface?: string): string {
  const file = JSON.parse(routingWorkbook());
  if (typeface) file.workbook.theme = { ...file.workbook.theme, typeface };
  file.sheets[0].nodes[0].label = 'Lead → routed';
  return JSON.stringify(file);
}

const open = (page: Page, files: Files, typeface?: string) =>
  openSample(page, files, 'Routing.flowbook', workbookIn(typeface), 'Lead routing');

/** The weights of a font the page has loaded. */
const loadedWeights = (page: Page, family: string) =>
  page.evaluate(
    (name) =>
      [...document.fonts]
        .filter((f) => f.family.replace(/["']/g, '') === name && f.status === 'loaded')
        .map((f) => f.weight)
        .sort(),
    family,
  );

const fontOf = (page: Page, label: string) =>
  node(page, label)
    .locator('.shape-label')
    .evaluate((el) => getComputedStyle(el).fontFamily);

test.describe('Fonts', () => {
  test('a font picked in Branding shows on the canvas and stays with the workbook', async ({
    page,
    files,
  }) => {
    await open(page, files);
    expect(await fontOf(page, 'Which region?')).toContain('system-ui');
    const before = await node(page, 'Lead → routed').boundingBox();

    await page.getByRole('button', { name: 'Settings' }).click();
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await settings.getByRole('tab', { name: 'Branding' }).click();
    const font = settings.getByLabel('Font');
    await expect(font.locator('option')).toHaveText([
      'Clean (default)',
      'Inter',
      'Open Sans',
      'Montserrat',
      'Poppins',
      'Raleway',
      'Lora (serif)',
    ]);
    await font.selectOption('Poppins');
    await settings.getByRole('button', { name: 'Done' }).click();
    await expect.poll(() => loadedWeights(page, 'Poppins')).toEqual(['400', '600']);
    expect(await fontOf(page, 'Which region?')).toMatch(/^"?Poppins/);
    // Text really is drawn in it: the step changed size.
    await expect
      .poll(async () => (await node(page, 'Lead → routed').boundingBox())?.width)
      .not.toBe(before?.width);

    await expect
      .poll(async () => (await files.json('Routing.flowbook')).workbook.theme.typeface)
      .toBe('poppins');
  });

  test('a client copy carries its font, offline, and in the pictures saved from it', async ({
    page,
    files,
    browser,
  }, testInfo) => {
    await open(page, files, 'lora');
    await page.getByRole('button', { name: 'Share…' }).click();
    const share = page.getByRole('dialog', { name: 'Share with a client' });
    await share.getByRole('button', { name: 'Save HTML file…' }).click();
    await expect(share.getByRole('status')).toContainText('Saved');
    const path = testInfo.outputPath('client.html');
    writeFileSync(path, await files.read(await files.lastSuggested()));

    const context = await browser.newContext({ offline: true, acceptDownloads: true });
    const client = await context.newPage();
    const problems: string[] = [];
    client.on('pageerror', (e) => problems.push(e.message));
    client.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
    await client.goto(pathToFileURL(path).href);
    await expect(nodes(client).first()).toBeVisible();
    expect(await loadedWeights(client, 'Lora')).toEqual(['400', '600']);
    expect(await fontOf(client, 'Which region?')).toMatch(/^"?Lora/);

    const download = client.waitForEvent('download');
    await client.getByRole('button', { name: 'Save picture' }).click();
    const picture = readFileSync(await (await download).path());
    expect(picture.length).toBeGreaterThan(5000);
    writeFileSync(testInfo.outputPath('picture.png'), picture);
    expect(problems).toEqual([]);
    await context.close();
  });

  test('a view-only link shows the font', async ({ page, files, browser }, testInfo) => {
    await open(page, files, 'raleway');
    await page.getByRole('button', { name: 'Share…' }).click();
    const box = page.getByRole('dialog', { name: 'Share with a client' }).locator('.link-box');
    await expect(box).toHaveValue(/\/view\//);
    const link = await box.inputValue();
    const context = await browser.newContext({ acceptDownloads: true });
    const client = await context.newPage();
    const problems: string[] = [];
    client.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
    await client.goto(link);
    await expect(nodes(client).first()).toBeVisible();
    expect(await loadedWeights(client, 'Raleway')).toEqual(['400', '600']);
    const download = client.waitForEvent('download');
    await client.getByRole('button', { name: 'Save picture' }).click();
    await (await download).saveAs(testInfo.outputPath('picture.png'));
    expect(problems).toEqual([]);
    await context.close();
  });

  test('a PDF uses the font, and another for the characters it lacks', async ({
    page,
    files,
  }, testInfo) => {
    await open(page, files, 'raleway');
    await page.getByRole('button', { name: 'Export…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Export' });
    await dialog.getByRole('button', { name: 'Save PDF…' }).click();
    await expect(dialog.getByRole('status')).toContainText('Saved “', { timeout: 20_000 });
    const data = await files.bytes(await files.lastSuggested());
    writeFileSync(testInfo.outputPath('raleway.pdf'), data);
    expect(data.includes('/FontName /Raleway')).toBe(true);

    const pdf = await getDocument({ data: new Uint8Array(data), useSystemFonts: false }).promise;
    let text = '';
    for (let i = 1; i <= pdf.numPages; i++) {
      const { items } = await (await pdf.getPage(i)).getTextContent();
      text += items.map((item) => ('str' in item ? item.str : '')).join('');
    }
    // Raleway has no arrow.
    expect(text.replace(/\s+/g, ' ')).toContain('Lead → routed');
    expect(text).toContain('Which region?');
  });
});
