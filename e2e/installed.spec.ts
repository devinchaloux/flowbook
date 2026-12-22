import { expect, nodes, sheetTab, test } from './fixtures';

test.describe('Installed app', () => {
  test('installs with an icon and a .flowbook file handler, then works with no internet', async ({
    browser,
  }) => {
    const context = await browser.newContext({ serviceWorkers: 'allow' });
    // Downloads, not the save dialog, so the test can read what was saved.
    await context.addInitScript(() => {
      delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
      delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
    });
    const page = await context.newPage();
    await page.goto('./');

    // What the browser reads to offer "Install Flowbook".
    const manifest = await page.evaluate(async () => {
      const href = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!.href;
      const data = await (await fetch(href)).json();
      const icons = await Promise.all(
        (data.icons as { src: string }[]).map(
          async (icon) => (await fetch(new URL(icon.src, href))).status,
        ),
      );
      return { data, icons };
    });
    expect(manifest.data).toMatchObject({ display: 'standalone', start_url: '/flowbook/' });
    expect(manifest.data.file_handlers[0].accept).toEqual({
      'application/x-flowbook+json': ['.flowbook'],
    });
    expect(manifest.icons.every((status: number) => status === 200)).toBe(true);

    // The service worker keeps a copy of the app, then takes charge of the page.
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

    // No internet: the app, templates, layout, PDF export and the viewer all still work.
    await context.setOffline(true);
    await page.reload();
    await page.getByRole('button', { name: /Lead routing/ }).click();
    await expect(sheetTab(page, 'Lead routing')).toBeVisible();
    await expect(nodes(page)).toHaveCount(17);
    // Adding a step lays the sheet out again (in the background layout worker).
    await nodes(page).filter({ hasText: 'Done' }).first().click();
    await page.keyboard.press('Tab');
    await page.keyboard.type('Offline step');
    await page.keyboard.press('Enter');
    await expect(nodes(page)).toHaveCount(18);

    await page.getByRole('button', { name: 'Export…' }).click();
    const exporting = page.getByRole('dialog', { name: 'Export' });
    await expect(exporting.getByText(/^Page 1 of/)).toBeVisible(); // the preview works offline too
    const download = page.waitForEvent('download');
    await exporting.getByRole('button', { name: 'Save PDF…' }).click();
    expect((await download).suggestedFilename()).toBe('Lead routing.pdf'); // not "Lead routing - Lead routing"
    await exporting.getByRole('button', { name: 'Done' }).click();

    await page.getByRole('button', { name: 'Share…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Share with a client' });
    await expect(dialog.getByRole('textbox', { name: 'View-only link' })).toBeVisible();

    const link = await dialog.getByRole('textbox', { name: 'View-only link' }).inputValue();
    const client = await context.newPage();
    await client.goto(link);
    await expect(client.getByRole('heading', { name: 'Lead routing' })).toBeVisible();
    await expect(nodes(client).first()).toBeVisible();
    await context.close();
  });
});
