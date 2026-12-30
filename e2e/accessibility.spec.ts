import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import {
  expect,
  manySheets,
  node,
  nodes,
  openDetails,
  openSample,
  openSettings,
  routingWorkbook,
  shareLink,
  stepToolbar,
  test,
  menu,
} from './fixtures';

/** Every rule axe checks (WCAG 2.2 A and AA, plus best practices), with no violations. */
async function expectAccessible(page: Page, where: string) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const found = violations.map(
    (v) => `${where}: ${v.id} on ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );
  expect(found).toEqual([]);
}

const focused = (page: Page) => page.locator(':focus');

test.describe('Accessibility', () => {
  test('many sheets and their list pass an automated check', async ({ page, files, browser }) => {
    await openSample(page, files, 'Many.flowbook', manySheets(), 'Lead capture');
    await page.getByRole('button', { name: '24 sheets' }).click();
    await page.keyboard.type('lead');
    await expectAccessible(page, 'list of sheets');
    await page.keyboard.press('Escape');
    const context = await browser.newContext();
    const client = await context.newPage();
    await client.goto(await shareLink(page));
    await client.getByRole('button', { name: '24 sheets' }).click();
    await expectAccessible(client, 'client’s list of sheets');
    await context.close();
  });

  test('collapsed branches in the editor pass an automated check', async ({ page, files }) => {
    await openSample(page, files, 'Routing.flowbook', routingWorkbook(), 'Lead routing');
    await node(page, 'EMEA queue').click();
    await page.keyboard.press('ControlOrMeta+.');
    await expect(page.getByRole('button', { name: /more steps? under EMEA queue/ })).toBeVisible();
    await expectAccessible(page, 'collapsed branch');
  });

  test('the editor, its dialogs and the viewer pass an automated check', async ({
    page,
    files,
    browser,
  }) => {
    await page.goto('./');
    await expectAccessible(page, 'start screen');

    // HubSpot steps, whose colored type tags must still read clearly.
    await openSample(page, files);
    await expectAccessible(page, 'HubSpot steps');

    await openSample(page, files, 'Routing.flowbook', routingWorkbook(), 'Lead routing');
    await expectAccessible(page, 'editor');
    await node(page, 'Which region?').click();
    await expectAccessible(page, 'selection toolbar');
    await stepToolbar(page).getByRole('button', { name: /^Type/ }).click();
    await expectAccessible(page, 'type menu');
    await page.keyboard.press('Escape');
    await openDetails(page);
    await expectAccessible(page, 'details panel');
    await page.keyboard.press('Escape');

    for (const tab of ['Workbook', 'Sheet', 'Branding'] as const) {
      await openSettings(page, tab);
      await expectAccessible(page, `${tab} settings`);
      await page.keyboard.press('Escape');
    }
    // Off the canvas: pointing at a step fades the toolbar on purpose.
    await page.mouse.move(700, 5);
    await page.keyboard.press('Control+f');
    await page.keyboard.type('queue');
    await expectAccessible(page, 'find');
    await page.keyboard.press('Escape');
    for (const name of ['File', 'Edit', 'View', 'Insert', 'Arrange', 'Help']) {
      await page.getByRole('menubar').getByRole('menuitem', { name, exact: true }).click();
      await expectAccessible(page, `${name} menu`);
      await page.keyboard.press('Escape');
    }
    await menu(page, 'Help', 'Keyboard shortcuts');
    await expectAccessible(page, 'keyboard shortcuts');
    await page.keyboard.press('Escape');
    await menu(page, 'Help', 'Diagnostics…');
    await expectAccessible(page, 'diagnostics');
    await page.keyboard.press('Escape');
    await node(page, 'Which region?').click({ button: 'right' });
    await expectAccessible(page, 'step menu');
    await page.keyboard.press('Escape');
    await menu(page, 'View', 'Show overview map');
    await menu(page, 'View', 'Preview color legend');
    await expectAccessible(page, 'editor with minimap and legend');
    await page.getByRole('button', { name: 'Share…' }).click();
    await expectAccessible(page, 'share dialog');
    await page.keyboard.press('Escape');

    // The viewer, with a brand-colored header and a route highlighted.
    const link = await shareLink(page);
    const client = await (await browser.newContext()).newPage();
    await client.goto(link);
    await expect(nodes(client)).toHaveCount(5);
    await expectAccessible(client, 'viewer');
    await node(client, 'EMEA queue').click();
    await expect(node(client, 'APAC queue')).toHaveClass(/dim/);
    await expectAccessible(client, 'viewer with details and a route');
    await client.context().close();
  });

  test('the start screen and the Export dialog pass an automated check', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('.template-picture img')).toHaveCount(6);
    await expectAccessible(page, 'start screen');
    await page.getByRole('button', { name: /Decision tree/ }).click();
    await page.getByRole('button', { name: 'Export…' }).click();
    await expect(page.getByText(/^Page 1 of/)).toBeVisible();
    await expectAccessible(page, 'export dialog');
  });

  test('clients can read and open a flow with the keyboard alone', async ({
    page,
    files,
    browser,
  }) => {
    await openSample(page, files, 'Routing.flowbook', routingWorkbook(), 'Lead routing');
    const client = await (await browser.newContext()).newPage();
    await client.goto(await shareLink(page));
    await expect(nodes(client)).toHaveCount(5);

    // Tab reaches the first step, which says what it is.
    await client.getByRole('searchbox', { name: 'Search this sheet' }).focus();
    for (let i = 0; i < 10; i++) {
      await client.keyboard.press('Tab');
      if (await focused(client).evaluate((el) => el.classList.contains('react-flow__node'))) break;
    }
    await expect(focused(client)).toHaveAttribute('aria-label', /^Start \/ end: Lead comes in/);

    // Arrows follow the picture: down to the decision, then down and across to a region.
    await client.keyboard.press('ArrowDown');
    await expect(focused(client)).toHaveAttribute('aria-label', /^Decision: Which region\?/);
    await client.keyboard.press('ArrowDown');
    await expect(focused(client)).toHaveAttribute('aria-label', /queue, \d more steps? hidden/);
    for (let i = 0; i < 3; i++) {
      const label = await focused(client).getAttribute('aria-label');
      if (label?.includes('North America')) break;
      await client.keyboard.press('ArrowLeft');
    }
    await expect(focused(client)).toHaveAttribute(
      'aria-label',
      /North America queue, 4 more steps hidden/,
    );

    // Space opens what comes next; the step keeps focus and stops saying steps are hidden.
    await client.keyboard.press(' ');
    await expect(nodes(client)).toHaveCount(9);
    await expect(focused(client)).toHaveAttribute('aria-label', /North America queue$/);
    // Enter shows the details; Escape closes them.
    await client.keyboard.press('Enter');
    const details = client.getByRole('complementary', { name: 'Step details' });
    await expect(details.getByRole('heading', { name: 'North America queue' })).toBeVisible();
    await client.keyboard.press('Escape');
    await expect(details).toBeHidden();
    await client.keyboard.press('ArrowUp');
    await expect(focused(client)).toHaveAttribute('aria-label', /^Decision: Which region\?/);
    await client.context().close();
  });

  test('viewer sheet tabs move with the arrow keys', async ({ page, files, browser }) => {
    await openSample(page, files);
    const client = await (await browser.newContext()).newPage();
    await client.goto(await shareLink(page));
    const first = client.getByRole('tab', { name: 'Inbound lead routing' });
    await first.focus();
    await client.keyboard.press('ArrowRight');
    const second = client.getByRole('tab', { name: 'SMB nurture' });
    await expect(second).toBeFocused();
    await expect(second).toHaveAttribute('aria-selected', 'true');
    await expect(client.getByRole('tabpanel', { name: 'SMB nurture' })).toBeVisible();
    await client.keyboard.press('End');
    await client.keyboard.press('Home');
    await expect(first).toHaveAttribute('aria-selected', 'true');
    await client.context().close();
  });
});
