import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import type { Page } from '@playwright/test';
import {
  expect,
  node,
  nodeLabels,
  nodes,
  openSample,
  routingWorkbook,
  shareLink,
  test,
  openSettings,
  menu,
} from './fixtures';

const viewerLabels = nodeLabels;

/** Steps that can't be edited: no text boxes, no added steps, no Share or Save. */
async function expectReadOnly(page: Page) {
  const before = await nodes(page).count();
  await nodes(page).first().click();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.type('x');
  await page.keyboard.press('Delete');
  await expect(nodes(page)).toHaveCount(before);
  await expect(page.locator('textarea')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^(Save|Save as…|Share…|Undo)$/ })).toHaveCount(0);
}

test.describe('sharing with clients', () => {
  test('a one-sheet link opens read-only in a fresh browser, with only that sheet', async ({
    page,
    files,
    browser,
  }) => {
    await openSample(page, files);
    const link = await shareLink(page, 'This sheet only');

    // A client with no Flowbook access, nothing stored and no login.
    const client = await (await browser.newContext()).newPage();
    await client.goto(link);
    await expect(client.getByText('Example Co. RevOps workflows')).toBeVisible();
    await expect(client.getByRole('heading', { name: 'Inbound lead routing' })).toBeVisible();
    await expect(client.getByRole('tab')).toHaveCount(0); // one sheet: no tabs
    await expect(nodes(client)).toHaveCount(4);
    // The link to the sheet that was left out is gone.
    await expect(node(client, 'Enroll in SMB nurture')).not.toContainText('SMB nurture →');
    await expect(client.getByText('→ SMB nurture')).toHaveCount(0);

    await node(client, 'Company size?').click();
    const details = client.getByRole('complementary', { name: 'Step details' });
    await expect(details).toContainText('Company size?');
    await expectReadOnly(client);
    await client.context().close();
  });

  test('a two-sheet HTML file opens offline from disk and never touches the network', async ({
    page,
    files,
    browser,
  }, testInfo) => {
    await openSample(page, files);
    await page.getByRole('button', { name: 'Share…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Share with a client' });
    await dialog.getByRole('button', { name: 'Save HTML file…' }).click();
    await expect(dialog.getByRole('status')).toContainText(
      'Saved “Example Co. RevOps workflows.html”',
    );
    const html = await files.read(await files.lastSuggested());
    expect(html.length).toBeGreaterThan(500_000); // the viewer is inside
    const path = testInfo.outputPath('export.html');
    writeFileSync(path, html);

    // A different machine: offline, no Flowbook, no storage.
    const context = await browser.newContext({ offline: true });
    const requests: string[] = [];
    context.on('request', (r) => {
      if (!/^(file|data|blob):/.test(r.url())) requests.push(r.url());
    });
    const client = await context.newPage();
    const errors: string[] = [];
    client.on('pageerror', (e) => errors.push(e.message));
    await client.goto(pathToFileURL(path).href);
    await expect(client.getByRole('tab')).toHaveText(['Inbound lead routing', 'SMB nurture']);
    await expect(nodes(client)).toHaveCount(4);

    // A step that links to the other sheet opens it.
    await node(client, 'Enroll in SMB nurture').click();
    await client.getByRole('button', { name: 'Open “SMB nurture”' }).click();
    await expect(client.getByRole('tab', { name: 'SMB nurture' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(await viewerLabels(client)).toContain('Opened last email?');
    // Back works in the file too, with no website behind it.
    await client.goBack();
    await expect(client.getByRole('tab', { name: 'Inbound lead routing' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(nodes(client)).toHaveCount(4);

    await expectReadOnly(client);
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
    await context.close();
  });

  test('clients open and close branches, search, and follow the route to a step', async ({
    page,
    files,
    browser,
  }) => {
    await openSample(page, files, 'Routing.flowbook', routingWorkbook(), 'Lead routing');
    const link = await shareLink(page);
    const client = await (await browser.newContext()).newPage();
    await client.goto(link);

    // The author chose "closed after level 3": regions show, with what's under each.
    await expect
      .poll(() => viewerLabels(client))
      .toEqual([
        'Lead comes in',
        'Which region?',
        'North America queue',
        'EMEA queue',
        'APAC queue',
      ]);
    await expect(client.locator('.branch-toggle.closed')).toHaveText([
      '4 more',
      '4 more',
      '1 more',
    ]);
    await expect(client.locator('.viewer-header')).toContainText('Studio North');
    await expect(client.locator('.viewer-header')).toContainText('Northwind Traders');

    // Opening one region shows its whole branch, including the shared last step.
    await client
      .getByRole('button', { name: 'Show 4 more steps under North America queue' })
      .click();
    await expect(nodes(client)).toHaveCount(9);
    expect(await viewerLabels(client)).toContain('Notify the owner');
    // ...and laid out without gaps: nothing overlaps.
    // Steps appear beside the one that was opened, then move once the layout lands.
    const overlaps = async () => {
      const boxes = await Promise.all((await nodes(client).all()).map((n) => n.boundingBox()));
      return boxes.flatMap((a, i) =>
        boxes
          .slice(i + 1)
          .filter(
            (b) =>
              a!.x + a!.width > b!.x &&
              b!.x + b!.width > a!.x &&
              a!.y + a!.height > b!.y &&
              b!.y + b!.height > a!.y,
          ),
      ).length;
    };
    await expect.poll(overlaps).toBe(0);

    // Search finds a hidden step and opens the branch it's in.
    await client.getByRole('searchbox', { name: 'Search this sheet' }).fill('german');
    await expect(client.getByText('1 of 1')).toBeVisible();
    await expect(node(client, 'German team')).toHaveClass(/match/);
    await expect(node(client, 'German team')).toHaveClass(/selected/);

    // Clicking a step highlights every route from the start to it.
    await client.getByRole('searchbox', { name: 'Search this sheet' }).fill('');
    await node(client, 'Notify the owner').click();
    await expect(node(client, 'Lead comes in')).not.toHaveClass(/dim/);
    await expect(node(client, 'SMB rep')).not.toHaveClass(/dim/);
    await expect(node(client, 'German team')).not.toHaveClass(/dim/);
    await expect(node(client, 'Enterprise AE')).toHaveClass(/dim/);
    await expect(node(client, 'APAC queue')).toHaveClass(/dim/);

    await client.getByRole('button', { name: 'Expand all' }).click();
    await expect(nodes(client)).toHaveCount(13);
    await client.getByRole('button', { name: 'Collapse all' }).click();
    await expect.poll(() => viewerLabels(client)).toEqual(['Lead comes in']);
    await client.context().close();
  });

  test('the browser’s Back returns to the previous sheet, and a link can open on one', async ({
    page,
    files,
    browser,
  }) => {
    await openSample(page, files);
    const link = await shareLink(page);
    const client = await (await browser.newContext()).newPage();
    const tab = (name: string) => client.getByRole('tab', { name });
    const open = (name: string) => expect(tab(name)).toHaveAttribute('aria-selected', 'true');
    await client.goto('about:blank');
    await client.goto(link);
    await open('Inbound lead routing');

    // Follow a step's link, then press Back: the same sheet, on the step they left.
    await node(client, 'Enroll in SMB nurture').click();
    await client.getByRole('button', { name: 'Open “SMB nurture”' }).click();
    await open('SMB nurture');
    const nurture = client.url();
    await client.goBack();
    await open('Inbound lead routing');
    await expect(node(client, 'Enroll in SMB nurture')).toHaveClass(/selected/);
    await client.goForward();
    await open('SMB nurture');

    // The page's own Back button does the same, without piling up history.
    await client.getByRole('button', { name: /Inbound lead routing/ }).click();
    await open('Inbound lead routing');
    await client.goForward();
    await open('SMB nurture');
    await client.goBack();

    // Tabs count too, and Back from the first sheet leaves, as anywhere.
    await tab('SMB nurture').click();
    await client.goBack();
    await open('Inbound lead routing');
    await client.goBack();
    expect(client.url()).toBe('about:blank');

    // The address of a sheet opens the document there.
    const other = await (await browser.newContext()).newPage();
    await other.goto(nurture);
    await expect(other.getByRole('tab', { name: 'SMB nurture' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await other.context().close();
    await client.context().close();
  });

  test('on a phone, details slide up from the bottom', async ({ page, files, browser }) => {
    await openSample(page, files);
    const link = await shareLink(page);
    const phone = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const client = await phone.newPage();
    await client.goto(link);
    await node(client, 'Company size?').tap();
    const details = client.getByRole('complementary', { name: 'Step details' });
    await expect(details).toBeVisible();
    const box = (await details.boundingBox())!;
    expect(box.width).toBe(390);
    expect(box.y + box.height).toBeCloseTo(844, 0);
    await details.getByRole('button', { name: 'Close details' }).tap();
    await expect(details).toBeHidden();
    await phone.close();
  });

  test('a link that was cut short explains itself', async ({ page }) => {
    await page.goto('./view/#d=abc');
    await expect(page.getByText('This link is incomplete or damaged')).toBeVisible();
    await page.goto('./view/');
    await expect(page.getByText('Nothing to show')).toBeVisible();
  });

  test('your branding carries into new workbooks and the client view', async ({
    page,
    files,
    browser,
  }) => {
    await openSample(page, files);
    const settings = await openSettings(page, 'Branding');
    await settings.getByLabel('Name', { exact: true }).fill('Harbor Consulting');
    await settings.getByRole('combobox', { name: 'Header' }).selectOption('brand');
    await settings.getByRole('button', { name: 'Use for my new workbooks' }).click();
    await expect(settings.getByText('New workbooks will start with this branding.')).toBeVisible();
    await settings.getByRole('button', { name: 'Done' }).click();

    const link = await shareLink(page);
    const client = await (await browser.newContext()).newPage();
    await client.goto(link);
    await expect(client.locator('.viewer-header.brand')).toContainText('Harbor Consulting');
    await client.context().close();

    // The change is saved to the file on the way out.
    await menu(page, 'File', 'New workbook');
    await openSettings(page, 'Branding');
    await expect(settings.getByLabel('Name', { exact: true })).toHaveValue('Harbor Consulting');
  });
});
