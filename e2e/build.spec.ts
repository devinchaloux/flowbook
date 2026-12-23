import type { Page } from '@playwright/test';
import { expect, menu, newWorkbook, node, nodes, openSettings, test, typeLabel } from './fixtures';

/** Building a HubSpot workflow from an empty workbook, by keyboard, mouse and list. */

const edges = (page: Page) => page.locator('.react-flow__edge');
const plus = (page: Page, label: string, action: string) =>
  node(page, label).locator('xpath=..').locator(`[data-quick-add="${action}"]`);
const type = (page: Page, label: string) => expect(node(page, label));

async function settled(page: Page) {
  await expect(page.locator('.canvas')).toHaveAttribute('data-layout', 'idle');
}

/** Name the selected step's next step, as someone building with Enter does. */
async function next(page: Page, label: string) {
  await page.keyboard.press('Enter');
  await typeLabel(page, label);
  await settled(page);
}

async function paste(page: Page, text: string) {
  await page.evaluate((t) => {
    const data = new DataTransfer();
    data.setData('text/plain', t);
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
  }, text);
}

const middle = async (page: Page, label: string) => {
  const box = (await node(page, label).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, top: box.y, h: box.height };
};

test.describe('Building a workflow from an empty sheet', () => {
  test('by keyboard: steps stay HubSpot steps after a question, and blanks are named first', async ({
    page,
  }) => {
    await newWorkbook(page);
    await page.getByRole('button', { name: /^A HubSpot workflow/ }).click();
    await typeLabel(page, 'Form sent');
    await next(page, 'In the US?');
    await expect(nodes(page)).toHaveCount(4);

    // Enter names the blank Yes, and Tab goes on to the blank No: no extra branches.
    await next(page, 'Rotate owner among US reps');
    await page.keyboard.press('Tab');
    await typeLabel(page, 'Rotate owner among partner reps');
    await expect(nodes(page)).toHaveCount(4);

    // Down from a question goes to its Yes.
    await page.keyboard.press('ArrowUp');
    await expect(node(page, 'In the US?').locator('xpath=..')).toHaveClass(/selected/);
    await page.keyboard.press('ArrowDown');
    await next(page, 'Wait 3 business days');
    await next(page, 'Did they reply?');
    await next(page, 'End');

    await type(page, 'Rotate owner among US reps').toHaveAttribute(
      'data-node-type',
      'hubspot.action',
    );
    await type(page, 'Wait 3 business days').toHaveAttribute('data-node-type', 'hubspot.delay');
    await type(page, 'Did they reply?').toHaveAttribute('data-node-type', 'hubspot.branch');
    await expect(nodes(page).filter({ hasText: /^EndEnd/ })).toHaveAttribute(
      'data-node-type',
      'hubspot.end',
    );
    await expect(edges(page)).toHaveCount(7);
  });

  test('a new step goes between two connected steps, in Tidy and in Freeform', async ({ page }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'First', 'Tab');
    await typeLabel(page, 'Last');
    await settled(page);
    await node(page, 'First').click();
    await next(page, 'Second');
    await expect(edges(page)).toHaveCount(2);

    const settings = await openSettings(page, 'Sheet');
    await settings.getByLabel('Layout').selectOption('freeform');
    await settings.getByRole('button', { name: 'Done' }).click();
    await node(page, 'Second').click();
    await plus(page, 'Second', 'next').click();
    await typeLabel(page, 'Third');
    await settled(page);
    await expect(edges(page)).toHaveCount(3);
    // Each clear of the one before it.
    const order = [];
    for (const label of ['First', 'Second', 'Third', 'Last']) order.push(await middle(page, label));
    for (let i = 1; i < order.length; i++)
      expect(order[i]!.top).toBeGreaterThan(order[i - 1]!.top + order[i - 1]!.h + 15);
  });

  test('a plain numbered list with a trigger becomes a connected HubSpot workflow', async ({
    page,
  }) => {
    await newWorkbook(page);
    await paste(
      page,
      [
        'Trigger: Contact fills out the form',
        '1. Set property: Lead status = New',
        '2. If country is US',
        '   - Yes',
        '     - Rotate owner among US reps',
        '     - Wait 3 days',
        '   - No',
        '     - Send email: Partner intro',
        '3. Add to list: Demo requests',
        '4. End',
      ].join('\n'),
    );
    await expect(nodes(page)).toHaveCount(8);
    await expect(edges(page)).toHaveCount(8);
    await settled(page);
    await type(page, 'If country is US').toHaveAttribute('data-node-type', 'hubspot.branch');
    await type(page, 'Wait 3 days').toHaveAttribute('data-node-type', 'hubspot.delay');
    await expect(page.getByTestId('edge-label')).toHaveText(['Yes', 'No']);
    const y = async (label: string) => (await middle(page, label)).y;
    expect(await y('Add to list: Demo requests')).toBeGreaterThan(await y('Wait 3 days'));
    expect(await y('Add to list: Demo requests')).toBeGreaterThan(
      await y('Send email: Partner intro'),
    );

    // With everything just pasted still selected, the "+" buttons stay out of the way.
    await expect(plus(page, 'Set property: Lead status = New', 'next')).toHaveCSS('opacity', '0');
    await page.keyboard.press('Control+z');
    await expect(nodes(page)).toHaveCount(0);
  });

  test('a dragged step passes over the others, and a trigger stays first', async ({ page }) => {
    await newWorkbook(page);
    await page.getByRole('button', { name: /^A HubSpot workflow/ }).click();
    await typeLabel(page, 'First', 'Tab');
    await typeLabel(page, 'Second');
    await settled(page);
    const from = await middle(page, 'First');
    const to = await middle(page, 'Second');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x + 20, to.y, { steps: 8 });
    const over = await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.closest('.react-flow__node')?.textContent,
      to,
    );
    expect(over).toContain('First');
    await expect(page.locator('[data-drop-target]')).toHaveCount(0);
    await page.mouse.up();
    await settled(page);
    await expect.poll(async () => (await middle(page, 'First')).y).toBeLessThan(to.y - 40);
  });

  test('two workflows on one sheet, each in a named box', async ({ page }) => {
    await newWorkbook(page);
    await page.getByRole('button', { name: /^A HubSpot workflow/ }).click();
    await typeLabel(page, 'Contact created');
    // The half-typed label reads as "Create record"; the finished one is a task.
    await next(page, 'Create task: Call');
    await expect(node(page, 'Create task: Call').locator('.shape-tag')).not.toContainText('record');

    // Nothing goes before or beside a trigger. Another workflow has a button of its own.
    await node(page, 'Contact created').click();
    await expect(plus(page, 'Contact created', 'before')).toHaveCount(0);
    await expect(plus(page, 'Contact created', 'beside-after')).toHaveCount(0);
    await expect(plus(page, 'Contact created', 'beside-before')).toHaveCount(0);
    await page.keyboard.press('Tab');
    await expect(page.getByText(/no branch beside it/)).toBeVisible();
    await expect(nodes(page)).toHaveCount(2);
    await page.getByRole('button', { name: 'Separate workflow' }).click();
    await typeLabel(page, 'Company created');
    await next(page, 'Send email: Hello');
    await expect(edges(page)).toHaveCount(2);

    for (const [trigger, name] of [
      ['Contact created', 'Contacts'],
      ['Company created', 'Companies'],
    ] as const) {
      await node(page, trigger).click();
      await menu(page, 'Arrange', 'Box the whole flow');
      await typeLabel(page, name);
      await settled(page);
    }
    await expect(page.locator('.react-flow__node-container')).toHaveCount(2);
    const contact = await middle(page, 'Contact created');
    const company = await middle(page, 'Company created');
    expect(contact.x).toBeLessThan(company.x);
    expect(Math.abs(contact.y - company.y)).toBeLessThan(3);

    // A boxed flow can't be boxed again.
    await node(page, 'Contact created').click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Group', exact: true })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Box the whole flow' })).toHaveCount(0);
  });
});
