import {
  autoArrange,
  expect,
  newWorkbook,
  node,
  nodeLabels,
  nodes,
  openDetails,
  openSample,
  openSettings,
  routingWorkbook,
  sheetTab,
  sheetTabs,
  test,
  typeLabel,
  useTool,
} from './fixtures';

test.describe('building with the keyboard', () => {
  test('Enter, Tab, typing and arrows build a decision tree', async ({ page }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Contact created', 'Tab');
    await typeLabel(page, 'Owner check');
    await page.keyboard.press('/');
    await page.keyboard.type('decision');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter'); // a decision with no branches gets Yes and No
    await typeLabel(page, 'Notify owner');
    await page.keyboard.press('ArrowRight');
    await typeLabel(page, 'Rotate to SDR team', 'Tab');
    await typeLabel(page, 'Create follow-up task');

    await expect(nodes(page)).toHaveCount(5);
    expect(await nodeLabels(page)).toEqual([
      'Contact created',
      'Owner check',
      'Notify owner',
      'Rotate to SDR team',
      'Create follow-up task',
    ]);
    await expect(page.getByTestId('edge-label')).toHaveText(['Yes', 'No']);
    await expect(node(page, 'Owner check')).toHaveAttribute('data-node-type', 'decision');
    await expect(node(page, 'Contact created')).toHaveAttribute('data-node-type', 'terminal');

    // Tidy layout: children sit below their parent, branches side by side.
    const box = async (label: string) => (await node(page, label).boundingBox())!;
    expect((await box('Owner check')).y).toBeGreaterThan((await box('Contact created')).y);
    expect((await box('Rotate to SDR team')).x).toBeGreaterThan((await box('Notify owner')).x);
    // Read both at once: the view may still be gliding to the new step.
    await expect
      .poll(async () =>
        Math.abs((await box('Rotate to SDR team')).y - (await box('Notify owner')).y),
      )
      .toBeLessThan(2);
  });

  test('Enter continues the flow, Tab adds a branch, Ctrl/⌘+arrow adds a step that way', async ({
    page,
  }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Form submitted');
    // Enter on a selected step: the next step, below it.
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Enrich the contact');
    // Back to the first step, and Tab: another branch from it.
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Tab');
    await typeLabel(page, 'Send to partner');
    // Ctrl/⌘+↓: the next step below this one.
    await page.keyboard.press('ControlOrMeta+ArrowDown');
    await typeLabel(page, 'Notify the partner manager');
    await expect(nodes(page)).toHaveCount(4);
    await expect(page.locator('.canvas')).toHaveAttribute('data-layout', 'idle');

    const box = async (label: string) => (await node(page, label).boundingBox())!;
    const form = await box('Form submitted');
    const enrich = await box('Enrich the contact');
    const partner = await box('Send to partner');
    const notify = await box('Notify the partner manager');
    expect(enrich.y).toBeGreaterThan(form.y + form.height);
    expect(Math.abs(partner.y - enrich.y)).toBeLessThan(2);
    expect(partner.x).toBeGreaterThan(enrich.x + enrich.width);
    expect(notify.y).toBeGreaterThan(partner.y + partner.height);

    // The "+" buttons say which key does the same.
    await node(page, 'Enrich the contact').hover();
    const plus = node(page, 'Enrich the contact').locator('xpath=..');
    await expect(plus.locator('[data-quick-add="next"]')).toHaveAttribute('data-tip', /\(Enter\)/);
    await expect(plus.locator('[data-quick-add="branch-after"]')).toHaveAttribute(
      'data-tip',
      'Branch from this step (Tab)\nor drag to connect',
    );
  });

  test('Escape on a new empty step removes it; on an existing step restores the label', async ({
    page,
  }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Start', 'Tab');
    await page.keyboard.press('Escape');
    await expect(nodes(page)).toHaveCount(1);

    await page.keyboard.press('F2');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('Changed');
    await page.keyboard.press('Escape');
    expect(await nodeLabels(page)).toEqual(['Start']);
  });

  test('undo and redo, one step per label edit', async ({ page }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Start', 'Tab');
    await typeLabel(page, 'Next');
    await expect(nodes(page)).toHaveCount(2);
    await page.keyboard.press('Control+z'); // the new step, with its label
    await expect(nodes(page)).toHaveCount(1);
    await page.keyboard.press('Control+Shift+z');
    expect(await nodeLabels(page)).toEqual(['Start', 'Next']);
  });

  test('delete closes the gap and selects the parent, as one undo step', async ({ page }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Start', 'Tab');
    await typeLabel(page, 'Middle', 'Tab');
    await typeLabel(page, 'End');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Delete');
    expect(await nodeLabels(page)).toEqual(['Start', 'End']);
    await expect(page.locator('.react-flow__edge')).toHaveCount(1);
    await expect(node(page, 'Start')).toHaveClass(/selected/);
    await expect(page.getByRole('button', { name: /^Delete (it|them) too$/ })).toHaveCount(0);

    await page.keyboard.press('Control+z');
    await expect(nodes(page)).toHaveCount(3);
    await expect(page.locator('.react-flow__edge')).toHaveCount(2);
    await page.keyboard.press('Control+Shift+z');
    await expect(nodes(page)).toHaveCount(2);
    await expect(page.locator('.react-flow__edge')).toHaveCount(1);
  });

  test('deleting a decision says its branches are unconnected, and can undo or delete them', async ({
    page,
    files,
  }) => {
    await openSample(page, files, 'Routing.flowbook', routingWorkbook(), 'Lead routing');
    const edges = page.locator('.react-flow__edge');
    const [steps, connectors] = [await nodes(page).count(), await edges.count()];
    const notice = page.getByRole('status').filter({ hasText: 'Deleted “Check language”.' });
    const remove = async () => {
      await node(page, 'Check language').click();
      await page.keyboard.press('Delete');
      await expect(notice).toContainText('2 branches are now unconnected.');
      await expect(nodes(page)).toHaveCount(steps - 1);
      await expect(edges).toHaveCount(connectors - 3);
    };

    await remove();
    await notice.getByRole('button', { name: 'Undo' }).click();
    await expect(notice).toHaveCount(0);
    await expect(nodes(page)).toHaveCount(steps);
    await expect(edges).toHaveCount(connectors);

    // The two teams go; the step they share with another branch stays.
    await remove();
    await notice.getByRole('button', { name: 'Delete them too' }).click();
    await expect(notice).toHaveCount(0);
    await expect(nodes(page)).toHaveCount(steps - 3);
    await expect(node(page, 'German team')).toHaveCount(0);
    await expect(node(page, 'Notify the owner')).toBeVisible();
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await expect(nodes(page)).toHaveCount(steps);
    await expect(edges).toHaveCount(connectors);

    // The next change makes the notice out of date.
    await remove();
    await node(page, 'APAC queue').click();
    await page.keyboard.press('Delete');
    await expect(notice).toHaveCount(0);
  });

  test('copy and paste steps with their connectors', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'A', 'Tab');
    await typeLabel(page, 'B');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+c');
    await page.keyboard.press('Control+v');
    await expect(nodes(page)).toHaveCount(4);
    await expect(page.locator('.react-flow__edge')).toHaveCount(2);
    await page.keyboard.press('Control+d');
    await expect(nodes(page)).toHaveCount(6);
  });

  test('connector labels can be edited by double-click', async ({ page }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Qualified?');
    await page.keyboard.press('/');
    await page.keyboard.type('decision');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Book a call');
    await page.getByTestId('edge-label').filter({ hasText: 'Yes' }).dblclick();
    await page.keyboard.press('Control+a');
    await typeLabel(page, 'Score 80+');
    await expect(page.getByTestId('edge-label')).toHaveText(['Score 80+', 'No']);
  });

  test('a 30-step tree built from the keyboard survives save and reopen', async ({
    page,
    files,
  }) => {
    const started = Date.now();
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Step 1', 'Tab');
    // Grow a tree: three children per step, then go down a level.
    for (let i = 2; i <= 30; i++) {
      await page.keyboard.type(`Step ${i}`);
      await page.keyboard.press(i % 3 === 1 ? 'Tab' : 'Enter');
      if (i % 3 === 1 || i === 30) continue;
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('Tab');
    }
    await page.keyboard.press('Escape');
    await expect(nodes(page)).toHaveCount(30);
    expect(Date.now() - started).toBeLessThan(5 * 60_000);

    const labels = await nodeLabels(page);
    expect(new Set(labels)).toEqual(new Set(Array.from({ length: 30 }, (_, i) => `Step ${i + 1}`)));

    await page.keyboard.press('Control+s');
    await expect(page.getByText(/^Saved /)).toBeVisible();
    const name = await files.lastSuggested();
    const saved = await files.json(name);
    expect(saved.sheets[0].nodes).toHaveLength(30);
    expect(saved.sheets[0].edges).toHaveLength(29);

    // A teammate reopens it from recent files and edits it.
    await page.reload();
    await page.getByRole('button', { name }).click();
    await expect(nodes(page)).toHaveCount(30);
    await node(page, 'Step 30').click();
    await page.keyboard.press('Tab');
    await typeLabel(page, 'Step 31');
    await page.keyboard.press('Control+s');
    await expect(page.getByText(/^Saved /)).toBeVisible();
    expect((await files.json(name)).sheets[0].nodes).toHaveLength(31);
  });
});

test.describe('sheets and details', () => {
  test('add, rename, duplicate and delete sheets', async ({ page }) => {
    await newWorkbook(page);
    await page.getByRole('button', { name: 'Add sheet' }).click();
    await page.getByRole('textbox', { name: 'Sheet name' }).fill('Lead routing');
    await page.keyboard.press('Enter');
    await expect(sheetTab(page, 'Lead routing')).toHaveAttribute('aria-current', 'page');

    await page.keyboard.press('Enter');
    await typeLabel(page, 'Router step');
    await page.getByRole('button', { name: 'More actions for Lead routing' }).click();
    await page.getByRole('menuitem', { name: 'Duplicate' }).click();
    await expect(sheetTab(page, 'Lead routing (copy)')).toHaveAttribute('aria-current', 'page');
    expect(await nodeLabels(page)).toEqual(['Router step']);

    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'More actions for Lead routing (copy)' }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(sheetTabs(page)).toHaveText(['Sheet 1', 'Lead routing']);
  });

  test('the toolbar styles steps, the details panel holds notes, Settings the sheet', async ({
    page,
  }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Set lifecycle stage');
    await useTool(page, /^Type/, 'Action');
    await useTool(page, /^Color/, 'Green');
    const step = node(page, 'Set lifecycle stage');
    await expect(step).toHaveAttribute('data-node-type', 'hubspot.action');
    await expect(step).toHaveClass(/color-green/);
    // None of that opened the side panel.
    await expect(page.getByRole('complementary', { name: 'Details' })).toHaveCount(0);

    const details = await openDetails(page);
    await expect(details.getByRole('textbox', { name: 'Notes', exact: true })).toBeFocused();
    await details
      .getByRole('textbox', { name: 'Notes', exact: true })
      .fill('Only for contacts from paid ads.');
    await details.getByLabel('Property').fill('lifecyclestage');
    await expect(step.getByText('Notes')).toBeVisible();
    // From inside the panel, Alt+Enter closes it.
    await page.keyboard.press('Alt+Enter');
    await expect(details).toHaveCount(0);

    await page.keyboard.press('Escape'); // nothing selected
    const settings = await openSettings(page, 'Sheet');
    await settings.getByLabel('Title').fill('Paid ads intake');
    await settings.getByLabel('Status').selectOption('live');
    await settings.getByLabel('Summary').fill('What happens to paid-ad leads.');
    await settings.getByLabel('Source link').fill('not a link');
    await expect(settings.getByText('Enter a full link')).toBeVisible();
    await settings.getByRole('button', { name: 'Done' }).click();
    const header = page.locator('.sheet-header');
    await expect(header.getByRole('heading')).toHaveText('Paid ads intake');
    await expect(header.getByText('Live')).toBeVisible();
    // The rest is for readers: here, it is in the settings.
    const again = await openSettings(page, 'Sheet');
    await expect(again.getByLabel('Summary')).toHaveValue('What happens to paid-ad leads.');
  });

  test('freeform sheets can be dragged and aligned', async ({ page }) => {
    await newWorkbook(page);
    await autoArrange(page).click();
    await page.locator('.react-flow__pane').click();
    await page.keyboard.press('Enter');
    await typeLabel(page, 'One', 'Tab');
    await typeLabel(page, 'Two');
    const two = node(page, 'Two');
    const before = (await two.boundingBox())!;
    await two.hover();
    await page.mouse.down();
    const cx = before.x + before.width / 2;
    const cy = before.y + before.height / 2;
    await page.mouse.move(cx + 240, cy + 40, { steps: 8 });
    await page.mouse.up();
    // Freeform snaps to a grid, so allow some slack.
    await expect.poll(async () => (await two.boundingBox())!.x).toBeGreaterThan(before.x + 150);

    await page.keyboard.press('Control+a');
    await page.getByRole('button', { name: 'Align left' }).click();
    const one = (await node(page, 'One').boundingBox())!;
    expect(Math.abs((await two.boundingBox())!.x - one.x)).toBeLessThan(2);
  });

  test('on a Freeform sheet, a dragged step snaps into line with the others and shows guides', async ({
    page,
    files,
  }) => {
    const step = (id: string, x: number, y: number) => ({
      id,
      type: 'process',
      label: id,
      details: '',
      position: { x, y },
    });
    const file = JSON.parse(routingWorkbook());
    Object.assign(file.sheets[0], {
      layoutMode: 'freeform',
      nodes: [step('One', 7, 3), step('Two', 260, 200), step('Three', 320, 400)],
      edges: [],
    });
    await openSample(page, files, 'Guides.flowbook', JSON.stringify(file), 'Lead routing');
    const box = async (label: string) => (await node(page, label).boundingBox())!;
    const guides = page.getByTestId('guides');
    // Opening moves the view once the steps are measured: wait until it stops.
    let last = '';
    await expect
      .poll(async () => {
        const now = JSON.stringify(await box('Two'));
        const still = now === last;
        last = now;
        return still;
      })
      .toBe(true);
    const [one, two] = [await box('One'), await box('Two')];

    // Bring Two to about under One: 4 pixels off, and off the grid. The first small move only
    // starts the drag.
    const at = { x: two.x + 20, y: two.y + 12 };
    const dx = one.x - two.x + 4;
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x - 5, at.y);
    await page.mouse.move(at.x - 5 + dx / 2, at.y + 10, { steps: 4 });
    await page.mouse.move(at.x - 5 + dx, at.y + 10, { steps: 4 });
    await expect(guides.locator('.line').first()).toBeAttached();
    await page.mouse.up();
    await expect(guides).toHaveCount(0);
    expect(Math.abs((await box('Two')).x - one.x)).toBeLessThan(0.6);

    // One Undo puts it back.
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => Math.abs((await box('Two')).x - two.x)).toBeLessThan(0.6);
  });

  test('workbook settings take a client logo', async ({ page }) => {
    await newWorkbook(page);
    const dialog = await openSettings(page, 'Workbook');
    await dialog.getByLabel('Title', { exact: true }).fill('Example Co. workflows');
    await dialog.getByLabel('Client', { exact: true }).fill('Example Co.');
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    await dialog
      .getByLabel('Client logo file')
      .setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: png });
    await expect(dialog.getByRole('img', { name: 'Client logo' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('button', { name: /Example Co\. workflows/ })).toBeVisible();
  });

  test('the shortcuts list opens with ?', async ({ page }) => {
    await newWorkbook(page);
    await page.keyboard.press('?');
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  });
});
