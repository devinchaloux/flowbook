import type { Page } from '@playwright/test';
import { expect, largeWorkbook, node, nodes, openSample, shareLink, test } from './fixtures';

/**
 * Speed on big sheets (Phase 5: 300 or more steps). The limits are generous, so a slow CI
 * machine passes; they catch a step change, like layout freezing the page on every keystroke.
 */
const STEPS = 400;

/** The longest the page was busy without a break (a "long task"), since the last call. */
async function longestFreeze(page: Page): Promise<number> {
  return page.evaluate(() => {
    const w = window as unknown as { __long: number[] };
    return Math.max(0, ...w.__long.splice(0));
  });
}

test.describe('Large sheets', () => {
  test.setTimeout(120_000);

  test(`a ${STEPS}-step sheet stays quick to edit and to share`, async ({
    page,
    files,
    browser,
  }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __long: number[] };
      w.__long = [];
      new PerformanceObserver((list) =>
        list.getEntries().forEach((e) => w.__long.push(e.duration)),
      ).observe({ type: 'longtask', buffered: true });
    });
    await openSample(page, files, 'Large.flowbook', largeWorkbook(STEPS), 'Large flow');
    await expect(nodes(page)).toHaveCount(STEPS);

    // Adding a step and typing its label: the page never freezes while the sheet re-lays out.
    await node(page, 'Contact is created').click();
    await longestFreeze(page);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('textbox', { name: 'Step label' })).toBeFocused();
    const started = Date.now();
    await page.keyboard.type('Send the welcome email');
    expect(Date.now() - started).toBeLessThan(8_000);
    await page.keyboard.press('Enter');
    await expect(node(page, 'Send the welcome email')).toBeVisible();
    // The layout makes room for the longer label, without freezing the page.
    await expect(page.locator('.canvas')).toHaveAttribute('data-layout', 'idle');
    expect(await longestFreeze(page)).toBeLessThan(1_000);

    // Previewing and saving a PDF split over many pages leaves the page able to respond.
    await longestFreeze(page);
    await page.getByRole('button', { name: 'Export…' }).click();
    const exporting = page.getByRole('dialog', { name: 'Export' });
    await exporting.getByRole('button', { name: 'Save PDF…' }).click();
    await expect(exporting.getByRole('status')).toContainText('Saved “', { timeout: 30_000 });
    expect(await longestFreeze(page)).toBeLessThan(2_000);
    await exporting.getByRole('button', { name: 'Done' }).click();

    // Clients open it, close everything and still see where the flow starts.
    const client = await (await browser.newContext()).newPage();
    await client.goto(await shareLink(page));
    await expect(nodes(client)).toHaveCount(STEPS + 1, { timeout: 30_000 });
    await client.getByRole('button', { name: 'Collapse all' }).click();
    await expect(node(client, 'Contact is created')).toBeInViewport();
    await client.getByRole('button', { name: 'Expand all' }).click();
    await expect(nodes(client)).toHaveCount(STEPS + 1);
    await client.context().close();
  });
});
