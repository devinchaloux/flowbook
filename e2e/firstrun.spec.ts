import type { Page } from '@playwright/test';
import { expect, newWorkbook, node, nodes, sheetTab, test, typeLabel } from './fixtures';

const settled = (page: Page) =>
  expect(page.locator('.canvas')).toHaveAttribute('data-layout', 'idle');

/** Open the client copy of the open workbook through Share, Preview. */
async function preview(page: Page): Promise<Page> {
  await page.getByRole('button', { name: 'Share…' }).click();
  const [client] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('button', { name: 'Preview', exact: true }).click(),
  ]);
  await expect(client.locator('.react-flow__node').first()).toBeVisible();
  return client;
}

/** The step lies inside the canvas, and nothing else is on top of its middle. */
async function expectInSight(page: Page, label: string) {
  const step = page.locator('.react-flow__node').filter({ hasText: label });
  await expect
    .poll(() =>
      step.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const at = [
          [r.left + r.width / 2, r.top + 4],
          [r.left + r.width / 2, r.bottom - 4],
          [r.left + r.width / 2, r.top + r.height / 2],
        ];
        return at.every(([x, y]) => {
          const top = document.elementFromPoint(x!, y!);
          return !!top?.closest('.react-flow__pane, .react-flow__node');
        });
      }),
    )
    .toBe(true);
}

test.describe('A first visit', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('the example opens, teaches, links to a finished workflow, and is not unsaved work', async ({
    page,
  }) => {
    await page.goto('./');
    await expect(page.getByRole('heading', { name: 'Welcome to Flowbook' })).toBeVisible();
    await page.getByRole('button', { name: 'Explore an example' }).click();
    await settled(page);
    await expect(page.getByText('No changes')).toBeVisible();

    await node(page, 'Click this step and press Enter').click();
    await page.keyboard.press('Enter');
    await typeLabel(page, 'My first step');
    await expect(node(page, 'My first step')).toBeVisible();
    await page.keyboard.press('Control+z');

    await sheetTab(page, 'Lead routing').click();
    await expect(page.locator('.sheet-header').getByText('Proposed')).toBeVisible();
  });

  test('a sheet of the example shared before it was opened is laid out for clients', async ({
    page,
  }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Explore an example' }).click();
    await settled(page);
    const client = await preview(page);
    await client.getByRole('tab', { name: 'Lead routing' }).click();
    const steps = client.locator('.react-flow__node');
    await expect(steps).toHaveCount(17);
    const boxes = await steps.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()));
    for (const [i, a] of boxes.entries())
      for (const b of boxes.slice(i + 1))
        expect(a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom).toBe(
          false,
        );
  });

  test('someone with recent files gets those instead of a welcome', async ({
    page,
    files: _files,
  }) => {
    void _files; // swaps the save dialog for private storage
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Start');
    await page.keyboard.press('Control+s');
    await expect(page.getByText(/^Saved /)).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Recent files' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Welcome to Flowbook' })).toBeHidden();
  });

  test('saving an unnamed workbook under a name gives it that name, and Undo keeps it', async ({
    page,
    files,
  }) => {
    await page.addInitScript(() => {
      (window as unknown as Record<string, unknown>).showSaveFilePicker = async () =>
        (await navigator.storage.getDirectory()).getFileHandle('Acme routing.flowbook', {
          create: true,
        });
    });
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Start');
    await page.getByRole('button', { name: 'Save to computer' }).click();
    await expect(page.locator('.workbook-name')).toHaveText('Acme routing');
    await expect(page.getByText(/^Saved /)).toBeVisible();
    expect((await files.json('Acme routing.flowbook')).workbook.title).toBe('Acme routing');
    await page.keyboard.press('Control+z');
    await expect(nodes(page)).toHaveCount(0);
    await expect(page.locator('.workbook-name')).toHaveText('Acme routing');
  });

  test('labels set the type: a wait is a delay, and a question shows its branches', async ({
    page,
  }) => {
    await newWorkbook(page);
    await page.getByRole('button', { name: 'Start with a trigger' }).click();
    await typeLabel(page, 'Contact fills in a form');
    for (const label of ['Wait 2 days', 'Set property: Tier = A', 'More than 200 people?']) {
      await page.keyboard.press('Enter');
      await typeLabel(page, label);
      await settled(page);
    }
    await expect(node(page, 'Wait 2 days')).toContainText('Delay');
    // Both new branches are on screen, not below the fold.
    const canvas = (await page.locator('.canvas').boundingBox())!;
    for (const branch of await nodes(page).filter({ hasText: 'Untitled' }).all())
      await expect
        .poll(async () => {
          const b = (await branch.boundingBox())!;
          return b.y + b.height;
        })
        .toBeLessThan(canvas.y + canvas.height);
  });
});

test.describe('What a client sees first', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('a hint until they open a step, the legend on request, and the step kept in sight', async ({
    page,
  }) => {
    await page.goto('./');
    await page.getByRole('button', { name: /^Lead routing/ }).click();
    await settled(page);
    const client = await preview(page);
    // One sheet named like its workbook: the name shows once.
    await expect(client.getByText('Lead routing', { exact: true })).toHaveCount(1);

    const hint = client.getByText('Click a step for its details');
    await expect(hint).toBeVisible();
    const legend = client.getByRole('group', { name: 'Legend' });
    await expect(legend).toHaveCount(0);
    await client.getByRole('button', { name: 'Legend' }).click();
    await expect(legend).toContainText('Enrollment trigger');
    await client.getByRole('button', { name: 'Legend' }).click();
    await expect(legend).toHaveCount(0);

    await client.locator('.react-flow__node').filter({ hasText: 'Contact submits' }).click();
    await expect(client.getByRole('complementary', { name: 'Step details' })).toBeVisible();
    await expect(client.getByText('Nothing more is noted on this step.')).toBeVisible();
    await expect(hint).toBeHidden();
    await expectInSight(client, 'Contact submits');
  });

  test('opening a branch brings its first steps into view', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: /^Lead routing/ }).click();
    await settled(page);
    const client = await preview(page);
    await client.getByRole('button', { name: 'Collapse all' }).click();
    for (let i = 0; i < 4; i++) {
      await client.locator('.branch-toggle.closed').first().click();
      await client.waitForTimeout(500);
    }
    await expectInSight(client, 'Rotate owner among SMB reps');
    await expectInSight(client, 'Rotate owner among Enterprise reps');
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 664 }, hasTouch: true });

    test('the buttons take one row, and details never cover the step', async ({ page }) => {
      await page.goto('./');
      await page.getByRole('button', { name: /^Lead routing/ }).click();
      await settled(page);
      await page.getByRole('button', { name: 'Share…' }).click();
      const url = await page.getByLabel('View-only link').inputValue();
      await page.goto('about:blank');
      await page.goto(url);
      const tools = await page.locator('.viewer-toolbar .tools').boundingBox();
      expect(tools!.height).toBeLessThan(50);
      await expect(page.locator('.reader-hint')).toBeHidden();
      await page.locator('.react-flow__node').filter({ hasText: 'Country is in' }).tap();
      await expectInSight(page, 'Country is in');
    });
  });
});
