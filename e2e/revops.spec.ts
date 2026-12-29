import type { Locator, Page } from '@playwright/test';
import {
  autoArrange,
  expect,
  newWorkbook,
  node,
  nodeLabels,
  nodes,
  openSample,
  routingWorkbook,
  sample,
  shareLink,
  sheetTab,
  still,
  test,
  typeLabel,
  openDetails,
  openSettings,
  useTool,
  menu,
} from './fixtures';

const details = (page: Page) => page.getByRole('complementary', { name: 'Details' });

/**
 * Select a group by its header and open its details. The selected step's toolbar can float
 * over the header, so clear the selection first (Esc closes the details, Esc again deselects).
 */
async function selectGroup(group: Locator) {
  const page = group.page();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await still(page);
  await group.locator('.container-header').click();
  return ensureDetails(page);
}

/** The details panel for the selected step, opened if it isn't already. */
async function ensureDetails(page: Page) {
  if ((await details(page).count()) === 0) await openDetails(page);
  return details(page);
}

async function fromTemplate(page: Page, name: RegExp) {
  await page.goto('./');
  await page.getByRole('button', { name }).click();
  // Until then the diagram is out of sight, so nobody could click a step.
  await expect(nodes(page).first()).toBeVisible();
  await still(page);
}

/** Paste text onto the canvas, as Ctrl/⌘+V does. */
async function paste(page: Page, text: string) {
  await page.evaluate((t) => {
    const data = new DataTransfer();
    data.setData('text/plain', t);
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
  }, text);
}

test.describe('RevOps kit and faster building', () => {
  test('a lead routing workflow from a template grows to 25 steps from the keyboard and an outline', async ({
    page,
  }) => {
    await fromTemplate(page, /Lead routing/);
    await expect(sheetTab(page, 'Lead routing')).toBeVisible();
    await expect(page.getByText('Not saved yet')).toBeVisible();
    const start = await nodes(page).count();
    expect(start).toBe(17);

    // HubSpot steps carry their type, an icon and structured fields.
    const rotate = node(page, 'Rotate owner among SMB reps');
    await expect(rotate.locator('.shape-tag')).toContainText('Action');
    await expect(rotate.locator('.shape-tag svg')).toHaveCount(1);
    await node(page, '1 business day').click();
    await ensureDetails(page);
    await expect(details(page).getByLabel('Wait')).toHaveValue('fixed');
    await expect(details(page).getByLabel('How long')).toHaveValue('1 business day');

    // Keyboard building: Tab adds the next step.
    await node(page, 'Add to list: International leads').click();
    await page.keyboard.press('Tab');
    await typeLabel(page, 'Notify the partner team', 'Tab');
    await typeLabel(page, 'Log the hand-off');
    await expect(nodes(page)).toHaveCount(start + 2);
    await details(page).getByRole('combobox', { name: 'Action', exact: true }).fill('Webhook');
    await expect(node(page, 'Log the hand-off').locator('.shape-tag')).toContainText('Webhook');

    // An outline under the selected step (once the steps have settled after that change).
    await expect(page.locator('.canvas')).toHaveAttribute('data-layout', 'idle');
    await node(page, 'Send internal notification to the SMB manager').click();
    await menu(page, 'Insert', 'Steps from a list…');
    const dialog = page.getByRole('dialog', { name: 'Steps from a list' });
    await dialog
      .getByLabel('List')
      .fill(
        '[Delay] 2 days\n  ? Owner responded\n    Yes: [End] Done\n    No: Rotate owner to the backup queue\n    > Backup queue is the team lead',
      );
    await expect(dialog.getByRole('status', { name: 'Steps to add' })).toHaveText(
      '4 steps, 1 decision, under “Send internal notification to the SMB manager”',
    );
    await dialog.getByRole('button', { name: 'Add steps' }).click();
    await expect(nodes(page)).toHaveCount(start + 6);
    await expect(node(page, '2 days')).toHaveAttribute('data-node-type', 'hubspot.delay');
    await expect(node(page, 'Owner responded')).toHaveAttribute('data-node-type', 'hubspot.branch');
    await node(page, 'Rotate owner to the backup queue').click();
    await ensureDetails(page);
    await expect(details(page).getByRole('textbox', { name: 'Notes', exact: true })).toHaveValue(
      'Backup queue is the team lead',
    );
    await expect(details(page).getByRole('combobox', { name: 'Action', exact: true })).toHaveValue(
      'Rotate owner',
    );

    // Two more and it's a 25-step workflow. (Esc closes the details and returns to the step.)
    await page.keyboard.press('Escape');
    await page.keyboard.press('Tab');
    await typeLabel(page, 'Create task: Call within 4 hours', 'Tab');
    await typeLabel(page, 'Send email: Intro from the new owner');
    await expect(nodes(page)).toHaveCount(25);
  });

  test('instructions for an AI assistant copy, and the list it writes comes back as steps', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await newWorkbook(page);
    await page.getByRole('button', { name: 'Paste a list…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Steps from a list' });
    await dialog.getByRole('button', { name: 'Copy instructions' }).click();
    await expect(dialog.getByRole('status', { name: 'Copying' })).toHaveText('Copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
      'reads as a diagram',
    );

    // The assistant's whole reply can be pasted: only its code block is read.
    await dialog
      .getByRole('textbox', { name: 'List', exact: true })
      .fill(
        'Here is the list:\n\n```\nTrigger: Form comes in\nRotate owner among free reps\n> Question: Who counts as free?\n```\n\nAnything else?',
      );
    await expect(dialog.getByRole('status', { name: 'Steps to add' })).toHaveText('2 steps');
    await dialog.getByRole('button', { name: 'Add steps' }).click();
    await expect(nodes(page)).toHaveCount(2);
    await expect(
      node(page, 'Rotate owner among free reps').getByTitle('Open question: Who counts as free?'),
    ).toBeVisible();
  });

  test('pasting a bulleted list onto the canvas builds the tree', async ({ page }) => {
    await newWorkbook(page);
    await paste(
      page,
      [
        '● Is the lead in a sales territory?',
        '○ Yes: Assign by territory',
        '○ No: Send to the partner team',
        '■ Notify the partner manager',
      ].join('\n'),
    );
    await expect(nodes(page)).toHaveCount(4);
    await expect(node(page, 'Is the lead in a sales territory?')).toHaveAttribute(
      'data-node-type',
      'decision',
    );
    await expect(page.getByTestId('edge-label')).toHaveText(['Yes', 'No']);
    // Undo removes the whole paste.
    await page.keyboard.press('Control+z');
    await expect(nodes(page)).toHaveCount(0);
  });

  test('steps link to other sheets, in the editor and for clients', async ({ page, browser }) => {
    await fromTemplate(page, /Lead routing/);
    await node(page, 'Send internal notification to the account executive').click();
    await page.keyboard.press('Tab');
    await typeLabel(page, 'Enroll in Enterprise nurture');
    await useTool(page, /^Link/, 'New sheet “Enterprise nurture”');
    await expect(sheetTab(page, 'Enterprise nurture')).toBeVisible();

    const chip = page.getByRole('button', { name: '→ Enterprise nurture' });
    await expect(page.locator('.canvas')).toHaveAttribute('data-layout', 'idle');
    await chip.click();
    await expect(page.getByRole('heading', { name: 'Enterprise nurture' })).toBeVisible();
    await page.getByRole('button', { name: '← Back to Lead routing' }).click();
    await expect(page.getByRole('heading', { name: 'Lead routing' })).toBeVisible();
    // Back where you left: the step that links there is selected.
    await expect(node(page, 'Enroll in Enterprise nurture').locator('xpath=..')).toHaveClass(
      /selected/,
    );

    const client = await (await browser.newContext()).newPage();
    await client.goto(await shareLink(page));
    await client.getByRole('button', { name: '→ Enterprise nurture' }).click();
    await expect(client.getByRole('tab', { name: 'Enterprise nurture' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await client.getByRole('button', { name: '← Back to Lead routing' }).click();
    await expect(client.getByRole('tab', { name: 'Lead routing' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(client.getByRole('complementary', { name: 'Step details' })).toContainText(
      'Enroll in Enterprise nurture',
    );
    await client.context().close();
  });

  test('groups and swimlanes, closed into one step for clients', async ({
    page,
    files,
    browser,
  }) => {
    await openSample(page, files, 'Routing.flowbook', routingWorkbook(), 'Lead routing');
    await node(page, 'German team').click();
    await still(page);
    await node(page, 'English team').click({ modifiers: ['ControlOrMeta'] });
    await page.keyboard.press('ControlOrMeta+g');
    await typeLabel(page, 'EMEA teams');
    const group = page.getByTestId('container').filter({ hasText: 'EMEA teams' });
    await expect(group).toBeVisible();
    await ensureDetails(page);
    await expect(details(page).getByRole('heading', { name: 'Group' })).toBeVisible();
    await expect(details(page)).toContainText('2 steps inside');

    // Move another step in from the details panel, and undo it.
    await still(page);
    await node(page, 'Check language').click();
    await details(page)
      .getByRole('combobox', { name: 'In group or swimlane', exact: true })
      .selectOption({ label: 'EMEA teams' });
    await selectGroup(group);
    await expect(details(page)).toContainText('3 steps inside');
    await page.getByRole('button', { name: 'Undo' }).click();
    await selectGroup(group);
    await expect(details(page)).toContainText('2 steps inside');

    // The group's steps sit inside its box, once Undo's fresh layout has landed.
    await expect(page.locator('.canvas')).toHaveAttribute('data-layout', 'idle');
    const inside = async () => {
      const box = (await group.boundingBox())!;
      for (const label of ['German team', 'English team']) {
        const step = (await node(page, label).boundingBox())!;
        if (
          step.x <= box.x ||
          step.y <= box.y ||
          step.x + step.width >= box.x + box.width ||
          step.y + step.height >= box.y + box.height
        )
          return false;
      }
      return true;
    };
    await expect.poll(inside).toBe(true);
    // The branch labels above the group leave its title readable.
    const title = (await group.locator('.container-header').boundingBox())!;
    for (const label of await page.getByTestId('edge-label').all()) {
      const box = (await label.boundingBox())!;
      const clear =
        box.x >= title.x + title.width ||
        box.x + box.width <= title.x ||
        box.y >= title.y + title.height ||
        box.y + box.height <= title.y;
      expect(clear, (await label.textContent())!).toBe(true);
    }

    await selectGroup(group);
    await (await ensureDetails(page)).getByLabel('Show this closed until clients open it').check();
    const client = await (await browser.newContext()).newPage();
    await client.goto(await shareLink(page));
    await client.getByRole('button', { name: 'Expand all' }).click();
    await client.getByRole('button', { name: 'Collapse all' }).click();
    await client.getByRole('button', { name: 'Expand all' }).click();
    // Expand all opens everything, groups included.
    await expect(node(client, 'German team')).toBeVisible();
    await client.getByRole('button', { name: 'Close EMEA teams into one step' }).click();
    await expect(node(client, 'German team')).toHaveCount(0);
    const summary = client.getByTestId('node').filter({ hasText: 'EMEA teams' });
    await expect(summary).toContainText('2 steps inside');
    // The flow still runs through the closed group.
    await expect(node(client, 'Notify the owner')).toBeVisible();
    // Search finds steps inside a closed group and opens it.
    await client.getByRole('searchbox', { name: 'Search this sheet' }).fill('English');
    await expect(node(client, 'English team')).toBeVisible();
    await client.context().close();

    // A swimlane, then ungroup.
    await selectGroup(group);
    await (await ensureDetails(page)).getByLabel('Style').selectOption('lane');
    await expect(page.locator('.container-lane')).toHaveCount(1);
    const count = await nodes(page).count();
    await page.keyboard.press('Escape'); // close the details, back to the group
    await page.keyboard.press('ControlOrMeta+Shift+g');
    await expect(page.getByTestId('container')).toHaveCount(0);
    await expect(nodes(page)).toHaveCount(count);
  });

  test('on a Freeform sheet, steps join and leave a group by dragging', async ({ page }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Inside');
    await page.getByRole('button', { name: 'Separate flow' }).click();
    await typeLabel(page, 'Outside');
    await page.keyboard.press('Escape');
    await autoArrange(page).click();
    await node(page, 'Inside').click();
    await page.keyboard.press('ControlOrMeta+g');
    await typeLabel(page, 'Team');
    const group = page.getByTestId('container');

    const drag = async (label: string, to: { x: number; y: number }) => {
      const from = (await node(page, label).boundingBox())!;
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 8 });
      await page.mouse.up();
    };
    await expect(page.locator('.canvas')).toHaveAttribute('data-layout', 'idle');
    const box = (await group.boundingBox())!;
    await drag('Outside', { x: box.x + box.width - 30, y: box.y + box.height - 20 });
    await node(page, 'Outside').click();
    await ensureDetails(page);
    await expect(
      details(page).getByRole('combobox', { name: 'In group or swimlane', exact: true }),
    ).toHaveValue(/.+/);
    await selectGroup(group);
    await expect(details(page)).toContainText('2 steps inside');

    const grown = (await group.boundingBox())!;
    // Down and to the left, clear of the overview map in the corner.
    await drag('Outside', { x: grown.x - 150, y: grown.y + grown.height + 120 });
    await node(page, 'Outside').click();
    await ensureDetails(page);
    await expect(
      details(page).getByRole('combobox', { name: 'In group or swimlane', exact: true }),
    ).toHaveValue('');
  });

  test('the legend names colors after their steps, and authors can rename or hide it', async ({
    page,
    browser,
  }) => {
    await fromTemplate(page, /Decision tree/);
    const legend = page.getByRole('group', { name: 'Legend' });
    // Off while editing, until previewed from View.
    await expect(legend).toHaveCount(0);
    await menu(page, 'View', 'Preview color legend');
    await expect(legend).toContainText('Decision');
    await expect(legend).toContainText('Process step');

    const settings = await openSettings(page, 'Sheet');
    await settings.getByLabel('Legend name for Purple').fill('Question');
    await settings.getByRole('button', { name: 'Done' }).click();
    await expect(legend).toContainText('Question');

    const client = await (await browser.newContext()).newPage();
    await client.goto(await shareLink(page));
    await expect(client.getByRole('group', { name: 'Legend' })).toContainText('Question');
    await client.context().close();

    await (await openSettings(page, 'Sheet')).getByLabel('Show the color legend').uncheck();
    await expect(legend).toHaveCount(0);
  });

  test('templates show a picture of what they make, on the start screen and in the dialog', async ({
    page,
  }) => {
    await page.goto('./');
    const pictures = page.locator('.template-picture img');
    await expect(pictures).toHaveCount(6);
    for (const img of await pictures.all())
      expect(await img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
    await page.getByRole('button', { name: /Decision tree/ }).click();
    await page.getByRole('button', { name: 'From template…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add a sheet from a template' });
    await expect(dialog.locator('.template-picture img')).toHaveCount(6);
  });

  test('a team template opens as a new copy and never changes', async ({ page, files }) => {
    await page.goto('./');
    await files.write('Team template.flowbook', sample);
    await files.pick('Team template.flowbook');
    await page.getByRole('button', { name: 'Open a team template…' }).click();
    await expect(sheetTab(page, 'Inbound lead routing')).toBeVisible();
    await expect(page.getByText('Not saved yet')).toBeVisible();

    await node(page, 'Rotate to Enterprise team').click();
    await typeLabel(page, 'Rotate to the Enterprise pod');
    await page.keyboard.press('ControlOrMeta+s');
    await expect(page.getByText(/^Saved/)).toBeVisible();
    expect(await files.lastSuggested()).toBe('Example Co. RevOps workflows.flowbook');
    expect(await files.read('Team template.flowbook')).toBe(sample);
    const saved = await files.json('Example Co. RevOps workflows.flowbook');
    expect(saved.workbook.id).not.toBe(JSON.parse(sample).workbook.id);

    // Built-in templates also add sheets to an open workbook.
    await page.getByRole('button', { name: 'From template…' }).click();
    await page.getByRole('button', { name: /Deal stage automation/ }).click();
    await expect(sheetTab(page, 'Deal stage automation')).toBeVisible();
    expect(await nodeLabels(page)).toContain('Deal stage changes');
  });
});
