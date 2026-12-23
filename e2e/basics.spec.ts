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
  shareLink,
  stepToolbar,
  test,
  typeLabel,
} from './fixtures';

/** Find and replace, web links, pictures on the clipboard, and steps added on a connector. */

/** Three steps in a row, with nothing selected. */
async function chain(page: Page) {
  await newWorkbook(page);
  await page.keyboard.press('Enter');
  await typeLabel(page, 'First', 'Tab');
  await typeLabel(page, 'Second', 'Tab');
  await typeLabel(page, 'Third');
  await page.keyboard.press('Escape');
}

const pasteText = (page: Page, text: string) =>
  page.evaluate((t) => {
    const data = new DataTransfer();
    data.setData('text/plain', t);
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
  }, text);

const connectorTool = (page: Page, name: string) =>
  page.getByRole('toolbar', { name: 'Connector' }).getByRole('button', { name });

test('replaces one match, then every match, across sheets', async ({ page, files }) => {
  await openSample(page, files);
  await page.locator('.react-flow__pane').click();
  await page.keyboard.press('Control+h');
  const find = page.getByRole('textbox', { name: 'Find steps' });
  await expect(find).toBeFocused();
  const count = page.locator('#find-count');

  // Going to a match on another sheet keeps the search.
  await find.fill('case study');
  await page.keyboard.press('Enter');
  await expect(page.locator('.sheet-header').getByRole('heading')).toHaveText('SMB nurture');
  await expect(find).toHaveValue('case study');
  await expect(count).toHaveText('1 of 1');

  const to = page.getByRole('textbox', { name: 'Replace with' });
  await to.fill('webinar invite');
  await to.press('Enter');
  await expect(node(page, 'Send webinar invite')).toBeVisible();
  await expect(count).toHaveText('No matches');

  await find.fill('nurture');
  await to.fill('onboarding');
  await page.getByRole('button', { name: 'Replace all' }).click();
  await expect(count).toHaveText(/^Replaced in \d+ steps?/);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('search', { name: 'Find' })).toHaveCount(0);

  await page.getByRole('navigation', { name: 'Sheets' }).getByText('Inbound lead routing').click();
  await expect(node(page, 'Enroll in SMB onboarding')).toBeVisible();
  // Everything replaced at once comes back at once.
  await page.locator('.canvas').focus();
  await page.keyboard.press('Control+z');
  await expect(node(page, 'Enroll in SMB nurture')).toBeVisible();
});

test('a web link pasted on a step opens for clients', async ({ page, browser }) => {
  await chain(page);
  await node(page, 'Second').click();
  await pasteText(page, 'https://app.hubspot.com/workflows/123/edit');
  const link = node(page, 'Second').getByRole('link');
  await expect(link).toHaveText('↗ HubSpot');
  await expect(nodes(page)).toHaveCount(3);

  // The same link in the details; half an address isn't saved.
  const details = await openDetails(page);
  const field = details.getByRole('textbox', { name: /^Web link/ });
  await expect(field).toHaveValue('https://app.hubspot.com/workflows/123/edit');
  await field.fill('example.com/spec');
  await expect(details.getByText('Enter a full link starting with https://')).toBeVisible();
  await expect(link).toHaveAttribute('href', 'https://app.hubspot.com/workflows/123/edit');
  await field.fill('https://www.example.com/spec');
  await expect(link).toHaveText('↗ example.com');

  const client = await browser.newPage();
  await client.goto(await shareLink(page));
  await expect(node(client, 'Second').getByRole('link')).toHaveAttribute(
    'href',
    'https://www.example.com/spec',
  );
  await node(client, 'Second').locator('.shape-label').click();
  await expect(
    client
      .getByRole('complementary', { name: 'Step details' })
      .getByRole('link', { name: 'Open in example.com' }),
  ).toHaveAttribute('rel', 'noreferrer noopener');
  await client.close();
});

test('copies the selected steps, or the sheet, as a picture', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await chain(page);
  const copied = () =>
    page.evaluate(async () => {
      const [item] = await navigator.clipboard.read();
      if (!item?.types.includes('image/png')) return null;
      const picture = await createImageBitmap(await item.getType('image/png'));
      return { width: picture.width, height: picture.height };
    });

  await page.keyboard.press('Control+Shift+c');
  await expect(page.getByText('Picture copied.')).toBeVisible();
  const sheet = (await copied())!;

  await node(page, 'Second').click();
  await menu(page, 'Edit', 'Copy as picture');
  // Reading fails while the new picture is still being written, so try until it's there.
  await expect(async () => {
    expect((await copied())!.height).toBeLessThan(sheet.height);
  }).toPass();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('adds a step on a connector, keeping its label and the order of branches', async ({
  page,
}) => {
  await newWorkbook(page);
  await page.keyboard.press('Enter');
  await typeLabel(page, 'Start', 'Tab');
  await typeLabel(page, 'Is it a lead?');
  await expect(nodes(page)).toHaveCount(4);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  await page.getByText('Yes', { exact: true }).click();
  await connectorTool(page, 'Add step').click();
  await typeLabel(page, 'Check the owner');
  await expect(nodes(page)).toHaveCount(5);
  await expect(page.locator('.react-flow__edge')).toHaveCount(4);
  await expect(page.getByText('Yes', { exact: true })).toBeVisible();
  const x = async (text: string) => (await page.getByText(text, { exact: true }).boundingBox())!.x;
  await expect(page.locator('.canvas')).toHaveAttribute('data-layout', 'idle');
  expect(await x('Yes')).toBeLessThan(await x('No'));

  // The Insert menu puts a chosen type there too. Undo takes back the step and its label.
  await page.keyboard.press('Escape');
  await page.getByText('No', { exact: true }).click();
  await menu(page, 'Insert', 'Note');
  await typeLabel(page, 'Closed');
  await expect(nodes(page)).toHaveCount(6);
  expect(await nodeLabels(page)).toContain('Closed');
  await expect(stepToolbar(page)).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(nodes(page)).toHaveCount(5);
});

test('a sheet that was closed during a replace is laid out when opened', async ({
  page,
  files,
}) => {
  await openSample(page, files);
  await page.locator('.react-flow__pane').click();
  await page.keyboard.press('Control+h');
  await page.getByRole('textbox', { name: 'Find steps' }).fill('case study');
  await page.getByRole('textbox', { name: 'Replace with' }).fill('a long line of text '.repeat(12));
  await page.getByRole('button', { name: 'Replace all' }).click();
  await expect(page.locator('#find-count')).toHaveText('Replaced in 1 step');
  await page.getByRole('navigation', { name: 'Sheets' }).getByText('SMB nurture').click();

  const boxes = () =>
    nodes(page).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON() as DOMRect));
  await expect
    .poll(async () => {
      const all = await boxes();
      return all.some((a, i) =>
        all
          .slice(i + 1)
          .some(
            (b) =>
              a.left < b.right && b.left < a.right && a.top < b.bottom - 1 && b.top < a.bottom - 1,
          ),
      );
    })
    .toBe(false);
});
