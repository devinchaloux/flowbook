import type { Page } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  expect,
  nodes,
  openSample,
  routingWorkbook,
  shareLink,
  sheetTab,
  sheetTabs,
  test,
  type Files,
  openDetails,
} from './fixtures';

const share = (page: Page) => page.getByRole('dialog', { name: 'Share with a client' });
const exporting = (page: Page) => page.getByRole('dialog', { name: 'Export' });

/** Read a PDF the way a PDF viewer (Box's preview among them) would: pages and their text. */
async function readPdf(data: Buffer) {
  const pdf = await getDocument({ data: new Uint8Array(data), useSystemFonts: false }).promise;
  const pages: string[] = [];
  /** Each piece of text with its printed size, in points. */
  const texts: { text: string; size: number; page: number }[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const content = await (await pdf.getPage(i)).getTextContent();
    for (const item of content.items)
      if ('str' in item)
        texts.push({
          text: item.str,
          size: Math.hypot(item.transform[2], item.transform[3]),
          page: i - 1,
        });
    pages.push(
      content.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' '),
    );
  }
  const { info } = (await pdf.getMetadata()) as { info: Record<string, string> };
  return { pages, texts, info, outline: (await pdf.getOutline())?.map((o) => o.title) ?? [] };
}

/** A made-up routing workflow, too wide and too long for a page. */
function wideWorkbook() {
  const at = '2026-01-01T12:00:00.000Z';
  const branches = ['North', 'South', 'East', 'West'];
  const links: [string, string, string?][] = [['Form sent', 'Which region?']];
  for (const b of branches) {
    links.push(['Which region?', `${b} size?`, b], [`${b} wait`, 'Call the lead']);
    for (const s of ['small', 'medium', 'large'])
      links.push(
        [`${b} size?`, `${b} ${s}`, s],
        [`${b} ${s}`, `${b} ${s} email`],
        [`${b} ${s} email`, `${b} ${s} task`],
        [`${b} ${s} task`, `${b} wait`],
      );
  }
  const names = [...new Set(links.flatMap(([from, to]) => [from, to]))];
  const nodes = names.map((label, i) => ({
    id: label,
    type: label.endsWith('?') ? 'hubspot.branch' : 'hubspot.action',
    label,
    details: '',
    position: { x: 0, y: i * 140 },
  }));
  const edges = links.map(([source, target, label], i) => ({
    id: `e${i}`,
    source,
    target,
    ...(label ? { label } : {}),
  }));
  const sheet = {
    id: 's',
    title: 'Regional routing',
    kind: 'hubspotWorkflow',
    metadata: {},
    layoutMode: 'tidy',
    layoutDirection: 'down',
    nodes,
    edges,
  };
  const workbook = { id: 'w', title: 'Wide', client: '', description: '', createdAt: at };
  const file = {
    format: 'flowbook',
    version: 1,
    workbook: { ...workbook, updatedAt: at },
    sheets: [sheet],
  };
  return { names, text: JSON.stringify(file) };
}

function pngSize(data: Buffer) {
  expect(data.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
}

async function fiveSheets(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: /Lead routing/ }).click();
  for (const name of [/Lifecycle/, /Deal stage/, /MQL/, /Decision tree/]) {
    await page.getByRole('button', { name: 'From template…' }).click();
    await page.getByRole('button', { name }).click();
  }
  await expect(sheetTabs(page)).toHaveCount(5);
}

async function savePdf(page: Page, files: Files) {
  await exporting(page).getByRole('button', { name: 'Save PDF…' }).click();
  await expect(exporting(page).getByRole('status')).toContainText('Saved “', { timeout: 20_000 });
  return files.bytes(await files.lastSuggested());
}

test.describe('PDF and pictures', () => {
  test('a five-sheet workbook becomes a PDF with a cover, contents, every sheet and step details', async ({
    page,
    files,
  }) => {
    await fiveSheets(page);
    // A note to find in the appendix.
    await sheetTab(page, 'Decision tree').click();
    await page.getByTestId('node').filter({ hasText: 'Outcome A' }).click();
    await (
      await openDetails(page)
    )
      .getByRole('textbox', { name: 'Notes', exact: true })
      .fill('Hand these to the client success team.');

    await page.getByRole('button', { name: 'Export…' }).click();
    await exporting(page).getByLabel('Version on the cover (optional)').fill('v2, for review');
    const data = await savePdf(page, files);
    expect(await files.lastSuggested()).toBe('Lead routing.pdf');
    expect(data.subarray(0, 5).toString()).toBe('%PDF-');
    expect(data.length).toBeLessThan(1_000_000);
    // The font travels inside the file, so it looks the same everywhere.
    expect(data.includes('/FontFile2')).toBe(true);

    const { pages, info, outline } = await readPdf(data);
    const titles = [
      'Lead routing',
      'Lifecycle stage progression',
      'Deal stage automation',
      'MQL to SQL handoff',
      'Decision tree',
    ];
    expect(info.Title).toBe('Lead routing');
    expect(info.Creator).toBe('Flowbook');
    expect(pages[0]).toContain('v2, for review');
    expect(pages[1]).toContain('Contents');
    for (const title of titles) expect(pages[1]).toContain(title);
    expect(outline).toEqual(['Contents', ...titles, 'Step details']);

    // Each sheet has its pages, with its steps as real text.
    const detailsAt = pages.findIndex((p, i) => i > 1 && p.includes('Step details'));
    const sheetPages = pages.slice(2, detailsAt);
    const pagesOf = (title: string) => sheetPages.filter((p) => p.startsWith(title)).join(' ');
    expect(pagesOf('Lead routing')).toContain('Rotate owner among SMB reps');
    expect(pagesOf('Lead routing')).toContain('1-200 employees');
    expect(pagesOf('Decision tree')).toContain('Third question');
    for (const title of titles) expect(pagesOf(title)).not.toBe('');

    const appendix = pages.slice(detailsAt).join(' ');
    expect(appendix).toContain('Step details');
    expect(appendix).toContain('Hand these to the client success team.');
    expect(pages[3]).toContain(`Page 4 of ${pages.length}`);
  });

  test('large sheets split across pages to keep text readable, or shrink to one page if asked', async ({
    page,
    files,
  }) => {
    await fiveSheets(page);
    await page.getByRole('button', { name: 'Export…' }).click();
    const dialog = exporting(page);
    await dialog.getByRole('checkbox', { name: 'Cover page' }).uncheck();
    await dialog.getByRole('checkbox', { name: 'Contents' }).uncheck();
    await dialog.getByRole('checkbox', { name: 'Step details at the end' }).uncheck();
    const split = await readPdf(await savePdf(page, files));
    expect(split.pages.length).toBeGreaterThan(5);
    expect(split.pages.join(' ')).toMatch(/Lead routing \(continued\) Part 2 of \d/);
    // Past the overviews, every step is still there, each printed once.
    const isOverview = (p: string) => p.includes('at a readable size');
    const all = split.pages.filter((p) => !isOverview(p)).join(' ');
    expect(all.match(/Rotate owner among SMB reps/g)).toHaveLength(1);
    // Step text prints at about 8pt or more, on the tall sheet and the wide one.
    for (const label of ['Done', 'Company size', 'Customer onboarding', 'Closed']) {
      const found = split.texts.filter(
        (t) => t.text.trim() === label && !isOverview(split.pages[t.page]!),
      );
      expect(found.length, label).toBeGreaterThan(0);
      for (const t of found) expect(t.size, label).toBeGreaterThan(7.4);
    }

    await dialog.getByRole('combobox', { name: 'Large sheets' }).selectOption('fit');
    const fitted = await readPdf(await savePdf(page, files));
    expect(fitted.pages).toHaveLength(5);
  });

  test('a wide workflow prints as an overview, then a section at a time with page references', async ({
    page,
    files,
  }) => {
    const { names, text } = wideWorkbook();
    await openSample(page, files, 'Wide.flowbook', text, 'Regional routing');
    await page.getByRole('button', { name: 'Export…' }).click();
    const dialog = exporting(page);
    await dialog.getByRole('checkbox', { name: 'Cover page' }).uncheck();
    await dialog.getByRole('checkbox', { name: 'Step details at the end' }).uncheck();
    const { pages, texts } = await readPdf(await savePdf(page, files));
    expect(pages.length).toBeGreaterThan(2);
    expect(pages[0]).toMatch(/Overview\. Pages 2 (to|and) \d+ show each part/);
    // Each step is on the overview and in one section, at a size that can be read.
    for (const name of names) {
      const found = texts.filter((t) => t.text.trim() === name);
      expect(found.map((t) => t.page > 0).sort(), name).toEqual([false, true]);
      expect(found.find((t) => t.page > 0)!.size, name).toBeGreaterThan(7.4);
    }
    // Where a line leaves for another page, that page has the step it names.
    const all = pages.join(' ');
    const onward = names.filter((name) => {
      const at = new RegExp(`Page (\\d+): ${name.replace('?', '\\?')}`).exec(all);
      if (at) expect(pages[Number(at[1]) - 1]).toContain(name);
      return at;
    });
    expect(onward.length).toBeGreaterThan(0);
    expect(all).toMatch(/From page \d+/);
  });

  test('a picture of a sheet: SVG or PNG, everything open or as clients first see it', async ({
    page,
    files,
  }) => {
    await openSample(page, files, 'Routing.flowbook', routingWorkbook(), 'Lead routing');
    await page.getByRole('button', { name: 'Export…' }).click();
    const dialog = exporting(page);

    await dialog.getByRole('radio', { name: 'SVG' }).check();
    await dialog.getByRole('button', { name: 'Save SVG…' }).click();
    await expect(dialog.getByRole('status')).toContainText(
      'Saved “Northwind routing - Lead routing.svg”',
    );
    const open = await files.read('Northwind routing - Lead routing.svg');
    expect(open).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
    for (const label of ['Lead comes in', 'German team', 'Notify the owner', 'EMEA'])
      expect(open).toContain(`>${label}</text>`);

    await dialog.getByRole('combobox', { name: 'Branches' }).selectOption('clients');
    await dialog.getByRole('button', { name: 'Save SVG…' }).click();
    await expect(dialog.getByRole('status')).toContainText('Saved');
    const first = await files.read('Northwind routing - Lead routing.svg');
    expect(first).toContain('>Which region?</text>');
    expect(first).not.toContain('>German team</text>');
    // A closed branch is marked, since a picture can't be opened.
    expect(first).toMatch(/>\+\d+ more<\/text>/);

    await dialog.getByRole('radio', { name: 'PNG' }).check();
    await dialog.getByRole('button', { name: 'Save PNG…' }).click();
    await expect(dialog.getByRole('status')).toContainText(
      'Saved “Northwind routing - Lead routing.png”',
    );
    const size = pngSize(await files.bytes('Northwind routing - Lead routing.png'));
    expect(size.width).toBeGreaterThan(400);
    expect(size.height).toBeGreaterThan(300);
  });

  test('arrowheads and line styles look the same in a picture and to clients', async ({
    page,
    files,
  }) => {
    const file = JSON.parse(routingWorkbook());
    const sheet = file.sheets[0];
    sheet.nodes = sheet.nodes.slice(0, 5);
    // Four connectors: one plain, then both ways, none, and one from a newer Flowbook.
    sheet.edges = sheet.edges.slice(0, 4);
    sheet.edges[1].style = { arrows: 'both', line: 'dashed' };
    sheet.edges[2].style = { arrows: 'none', line: 'dotted' };
    sheet.edges[3].style = { arrows: 'from-the-future' };
    await openSample(page, files, 'Arrows.flowbook', JSON.stringify(file), 'Lead routing');
    await page.getByRole('button', { name: 'Export…' }).click();
    const dialog = exporting(page);
    await dialog.getByRole('radio', { name: 'SVG' }).check();
    await dialog.getByRole('button', { name: 'Save SVG…' }).click();
    await expect(dialog.getByRole('status')).toContainText('Saved');
    const svg = await files.read('Northwind routing - Lead routing.svg');
    // Arrowheads are the only triangles.
    expect(svg.match(/<polygon points="\S+ \S+ \S+"/g)).toHaveLength(4);
    expect(svg.match(/stroke-dasharray/g)).toHaveLength(2);
    await page.keyboard.press('Escape');

    const link = await shareLink(page);
    await page.goto('about:blank');
    await page.goto(link);
    await expect(page.locator('.edge-path')).toHaveCount(4);
    await expect(page.locator('.edge-path[marker-end^="url"]')).toHaveCount(3);
    await expect(page.locator('.edge-path[marker-start^="url"]')).toHaveCount(1);
  });

  test('Export previews the PDF page by page, and the picture, before saving', async ({
    page,
    files,
  }) => {
    await openSample(page, files, 'Routing.flowbook', routingWorkbook(), 'Lead routing');
    await page.getByRole('button', { name: 'Export…' }).click();
    const dialog = exporting(page);
    const preview = dialog.getByRole('region', { name: 'Preview' });
    // The cover first, then the sheet, with something drawn on each page.
    await expect(preview.getByText(/^Page 1 of \d/)).toBeVisible();
    await expect(preview.locator('canvas')).toHaveAttribute('data-page', '1');
    await preview.getByRole('button', { name: 'Next page' }).click();
    await expect(preview.getByText(/^Page 2 of \d/)).toBeVisible();
    await expect(preview.locator('canvas')).toHaveAttribute('data-page', '2');
    const drawn = await preview.locator('canvas').evaluate((el: HTMLCanvasElement) => {
      const { data } = el.getContext('2d')!.getImageData(0, 0, el.width, el.height);
      return new Set(new Uint32Array(data.buffer)).size;
    });
    expect(drawn).toBeGreaterThan(20);

    // Options change the preview.
    const pages = async () =>
      Number(/of (\d+)/.exec(await preview.getByText(/^Page/).innerText())![1]);
    const before = await pages();
    await dialog.getByRole('checkbox', { name: 'Cover page' }).uncheck();
    await expect.poll(pages).toBe(before - 1);

    await dialog.getByRole('radio', { name: 'PNG' }).check();
    await expect(preview.getByRole('img', { name: 'Preview of the picture' })).toBeVisible();

    // Share leads here for anyone who looks for the PDF there.
    await dialog.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('button', { name: 'Share…' }).click();
    await share(page)
      .getByRole('button', { name: /Export a PDF or picture/ })
      .click();
    await expect(share(page)).toBeHidden();
    await expect(dialog).toBeVisible();
  });

  test('clients save a picture of what they see, even from the offline HTML file', async ({
    page,
    files,
    browser,
  }, testInfo) => {
    await openSample(page, files, 'Routing.flowbook', routingWorkbook(), 'Lead routing');
    await page.getByRole('button', { name: 'Share…' }).click();
    await share(page).getByRole('button', { name: 'Save HTML file…' }).click();
    await expect(share(page).getByRole('status')).toContainText('Saved');
    const path = testInfo.outputPath('export.html');
    writeFileSync(path, await files.read(await files.lastSuggested()));

    const context = await browser.newContext({ offline: true, acceptDownloads: true });
    const requests: string[] = [];
    context.on('request', (r) => {
      if (!/^(file|data|blob):/.test(r.url())) requests.push(r.url());
    });
    const client = await context.newPage();
    const errors: string[] = [];
    client.on('pageerror', (e) => errors.push(e.message));
    await client.goto(pathToFileURL(path).href);
    await client.getByRole('button', { name: 'Collapse all' }).click();
    await expect(nodes(client)).toHaveCount(1);

    const download = client.waitForEvent('download');
    await client.getByRole('button', { name: 'Save picture' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('Northwind routing - Lead routing.png');
    const small = pngSize(readFileSync(await file.path()));

    await client.getByRole('button', { name: 'Expand all' }).click();
    const again = client.waitForEvent('download');
    await client.getByRole('button', { name: 'Save picture' }).click();
    const big = pngSize(readFileSync(await (await again).path()));
    // The whole tree is taller than the one closed step.
    expect(big.height).toBeGreaterThan(small.height * 2);

    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
    await context.close();
  });
});
