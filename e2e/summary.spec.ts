import AxeBuilder from '@axe-core/playwright';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import type { Page } from '@playwright/test';
import { expect, menu, node, openDetails, openSample, shareLink, sheetTab, test } from './fixtures';

const summary = (page: Page) => page.getByRole('dialog', { name: 'Workbook summary' });

async function expectAccessible(page: Page, part: string) {
  const { violations } = await new AxeBuilder({ page }).include(part).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join()}`)).toEqual([]);
}

/** Mark the sample's branch with a question for the client and a note for the team. */
async function annotate(page: Page) {
  await node(page, 'Company size?').click();
  const details = await openDetails(page);
  await details.getByLabel('Open question').fill('Is 200 still the cutoff?');
  await details.getByLabel('Internal notes').fill('Their ops lead disagrees with sales');
  await page.keyboard.press('Escape');
}

test.describe('open questions, internal notes and the summary', () => {
  test('clients see the question, and never the internal note', async ({
    page,
    files,
    browser,
  }, testInfo) => {
    await openSample(page, files);
    await annotate(page);
    await expect(node(page, 'Company size?').locator('.flag-question')).toBeVisible();
    await expect(node(page, 'Company size?').locator('.flag-internal')).toBeVisible();

    const link = await shareLink(page);
    const client = await (await browser.newContext()).newPage();
    await client.goto(link);
    await expect(node(client, 'Company size?').locator('.flag-question')).toBeVisible();
    await expect(client.locator('.flag-internal')).toHaveCount(0);
    await node(client, 'Company size?').click();
    const details = client.getByRole('complementary', { name: 'Step details' });
    await expect(details).toContainText('Is 200 still the cutoff?');
    await expect(details).not.toContainText('disagrees');
    await expectAccessible(client, '.viewer-details');
    await client.context().close();

    // The HTML file and the picture hold no trace of it either.
    await page.getByRole('button', { name: 'Share…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Share with a client' });
    await dialog.getByRole('button', { name: 'Save HTML file…' }).click();
    await expect(dialog.getByRole('status')).toContainText('Saved');
    const html = await files.read(await files.lastSuggested());
    expect(html).toContain('Is 200 still the cutoff?');
    expect(html).not.toContain('disagrees');
    await dialog.getByRole('button', { name: /Export a PDF or picture/ }).click();
    const exporting = page.getByRole('dialog', { name: 'Export' });
    await exporting.getByRole('radio', { name: 'SVG' }).check();
    await exporting.getByRole('button', { name: 'Save SVG…' }).click();
    await expect(exporting.getByRole('status')).toContainText('.svg');
    const svg = await files.read(await files.lastSuggested());
    expect(svg).toMatch(/>\s*\?\s*</);
    expect(svg).not.toMatch(/internal|disagrees/i);

    // The summary works in the file, offline from disk, and goes to a step on another sheet.
    const path = testInfo.outputPath('export.html');
    writeFileSync(path, html);
    const offline = await (await browser.newContext({ offline: true })).newPage();
    await offline.goto(pathToFileURL(path).href);
    await offline.getByRole('tab', { name: 'SMB nurture' }).click();
    await offline.getByRole('button', { name: 'Summary' }).click();
    await expectAccessible(offline, 'dialog[open]');
    // What's still to fill in is for the team.
    await expect(summary(offline)).not.toContainText('Steps to fill in');
    await summary(offline).getByRole('button', { name: 'Company size?' }).first().click();
    await expect(summary(offline)).toBeHidden();
    await expect(offline.getByRole('heading', { name: 'Inbound lead routing' })).toBeVisible();
    await expect(offline.getByRole('complementary', { name: 'Step details' })).toContainText(
      'Is 200 still the cutoff?',
    );
    await offline.context().close();
  });

  test('the summary lists sheets and properties, goes to a step, and copies as a table', async ({
    page,
    files,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openSample(page, files);
    await annotate(page);
    await sheetTab(page, 'SMB nurture').click();
    await menu(page, 'View', 'Workbook summary…');
    const dialog = summary(page);
    await expect(dialog.getByRole('row', { name: /Inbound lead routing.*Live/ })).toContainText(
      'Contact created from demo form',
    );
    await expect(dialog.getByRole('row', { name: /numberofemployees/ })).toContainText('Checked');
    await expectAccessible(page, 'dialog[open]');

    // What it couldn't read is said out loud, not left out in silence.
    await expect(dialog.getByRole('heading', { name: /Steps to fill in/ })).toBeVisible();
    await expect(
      dialog.getByRole('row', { name: /Rotate to Enterprise team.*What it uses/ }),
    ).toBeVisible();

    await dialog.getByRole('button', { name: 'Copy table: Properties and assets' }).click();
    await expect(dialog.getByRole('status')).toContainText('Copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      'Type\tName\tHow it’s used\tStep\tSheet\n' +
        'Properties\tnumberofemployees\tChecked\tCompany size?\tInbound lead routing\n' +
        'Workflows enrolled in\tSMB nurture\tEnrolled in\tEnroll in SMB nurture\tInbound lead routing',
    );

    await dialog.getByRole('button', { name: 'Company size?' }).first().click();
    await expect(dialog).toBeHidden();
    await expect(node(page, 'Company size?')).toHaveClass(/selected/);
  });
});
