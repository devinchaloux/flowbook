import {
  autoArrange,
  expect,
  newWorkbook,
  node,
  nodes,
  openSample,
  routingWorkbook,
  still,
  test,
  typeLabel,
} from './fixtures';
import type { Page } from '@playwright/test';

/** What dragging does: steps, with Auto-arrange on or off, and the empty canvas. */

const plus = (page: Page, label: string, action: string) =>
  node(page, label).locator('xpath=..').locator(`[data-quick-add="${action}"]`);

const box = async (page: Page, label: string) => (await node(page, label).boundingBox())!;

/** Trigger > Enrich > Notify, on a HubSpot sheet, with nothing selected. */
async function shortWorkflow(page: Page) {
  await newWorkbook(page);
  await page.getByRole('button', { name: /^A HubSpot workflow/ }).click();
  await typeLabel(page, 'Form filled', 'Tab');
  await typeLabel(page, 'Enrich', 'Tab');
  await typeLabel(page, 'Notify');
  await page.keyboard.press('Escape');
  await still(page);
}

async function drag(
  page: Page,
  from: { x: number; y: number },
  by: { x: number; y: number },
  steps = 8,
) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps });
  await page.mouse.up();
}

async function dragStep(page: Page, label: string, by: { x: number; y: number }) {
  const b = await box(page, label);
  await drag(page, { x: b.x + b.width / 2, y: b.y + 8 }, by);
  await still(page);
}

/** Fonts leave steps on part pixels, so allow for rounding. */
function expectSame(now: number[][], then: number[][]) {
  expect(now).toHaveLength(then.length);
  now.forEach(([x, y], i) =>
    expect(Math.hypot(x! - then[i]![0]!, y! - then[i]![1]!)).toBeLessThan(2.5),
  );
}

const places = (page: Page) =>
  nodes(page).evaluateAll((els) =>
    els.map((el) => {
      const { x, y } = el.getBoundingClientRect();
      return [Math.round(x), Math.round(y)];
    }),
  );

test('Auto-arrange off: nothing moves, and steps stay where they are put; on again, Undo brings them back', async ({
  page,
}) => {
  await shortWorkflow(page);
  await expect(autoArrange(page)).toBeChecked();
  const arranged = await places(page);
  await dragStep(page, 'Notify', { x: 260, y: 40 });
  expectSame(await places(page), arranged);
  await expect(page.getByText(/Auto-arrange put it back/)).toBeVisible();

  await autoArrange(page).click();
  await expect(autoArrange(page)).not.toBeChecked();
  await still(page);
  expectSame(await places(page), arranged);
  await dragStep(page, 'Notify', { x: 260, y: 40 });
  const placed = await places(page);
  expect(placed[2]![0]).toBeGreaterThan(arranged[2]![0]! + 200);
  expectSame(placed.slice(0, 2), arranged.slice(0, 2));

  await autoArrange(page).click();
  await still(page);
  expectSame(await places(page), arranged);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(autoArrange(page)).not.toBeChecked();
  await still(page);
  expectSame(await places(page), placed);
});

test('turning Auto-arrange off with a branch collapsed keeps the selected step still', async ({
  page,
  files,
}) => {
  await openSample(page, files, 'Routing.flowbook', routingWorkbook(), 'Lead routing');
  await still(page);
  await node(page, 'North America queue').click();
  await page.keyboard.press('ControlOrMeta+.');
  await still(page);
  const before = await box(page, 'North America queue');
  await autoArrange(page).click();
  await still(page);
  const after = await box(page, 'North America queue');
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(2);
});

test('dragging the empty canvas moves the view; Select or Shift draws a box instead', async ({
  page,
}) => {
  await shortWorkflow(page);
  const selected = page.locator('.react-flow__node.selected');
  const all = async () => {
    const top = await box(page, 'Form filled');
    return { x: top.x - 60, y: top.y - 20 };
  };
  const across = { x: 400, y: 330 };

  const before = await places(page);
  await drag(page, await all(), { x: 120, y: 60 });
  const moved = await places(page);
  expectSame(
    moved,
    before.map(([x, y]) => [x! + 120, y! + 60]),
  );
  await expect(selected).toHaveCount(0);

  // A click that wobbles still clears the selection.
  await node(page, 'Notify').click();
  await expect(selected).toHaveCount(1);
  await drag(page, await all(), { x: 2, y: 1 }, 2);
  await expect(selected).toHaveCount(0);

  await page.keyboard.down('Shift');
  await drag(page, await all(), across);
  await page.keyboard.up('Shift');
  await expect(selected).toHaveCount(3);
  await page.keyboard.press('Escape');
  // Shift+click still adds a step to the selection.
  await node(page, 'Enrich').click();
  await node(page, 'Notify').click({ modifiers: ['Shift'] });
  await expect(selected).toHaveCount(2);
  await page.keyboard.press('Escape');

  const modes = page.getByRole('group', { name: 'Dragging on empty canvas' });
  await modes.getByRole('button', { name: 'Select' }).click();
  const still1 = await places(page);
  await drag(page, await all(), across);
  await expect(selected).toHaveCount(3);
  expectSame(await places(page), still1);
  await page.keyboard.press('Escape');
  await page.keyboard.down('Space');
  await drag(page, await all(), { x: -100, y: 0 });
  await page.keyboard.up('Space');
  expectSame(
    await places(page),
    still1.map(([x, y]) => [x! - 100, y]),
  );

  // The choice is kept for next time.
  const later = await page.context().newPage();
  await newWorkbook(later);
  await expect(later.getByRole('button', { name: 'Select', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('the "+" at a side branches from that step, a trigger too, and nothing goes above a trigger', async ({
  page,
}) => {
  await shortWorkflow(page);
  await node(page, 'Form filled').click();
  await expect(plus(page, 'Form filled', 'before')).toHaveCount(0);
  await plus(page, 'Form filled', 'branch-after').click();
  await typeLabel(page, 'Right');
  await still(page);
  await node(page, 'Form filled').click();
  await plus(page, 'Form filled', 'branch-before').click();
  await typeLabel(page, 'Left');
  await still(page);
  const [left, enrich, right] = [
    await box(page, 'Left'),
    await box(page, 'Enrich'),
    await box(page, 'Right'),
  ];
  expect(left.x).toBeLessThan(enrich.x);
  expect(right.x).toBeGreaterThan(enrich.x);
  expect(Math.abs(left.y - right.y)).toBeLessThan(2);

  // Connecting to a trigger is refused, with the reason.
  await node(page, 'Notify').click();
  const from = (await plus(page, 'Notify', 'next').boundingBox())!;
  const to = await box(page, 'Form filled');
  await drag(
    page,
    { x: from.x + from.width / 2, y: from.y + from.height / 2 },
    { x: to.x + to.width / 2 - from.x, y: to.y + to.height / 2 - from.y },
  );
  await expect(page.getByText('nothing goes before it')).toBeVisible();
  await expect(page.locator('.react-flow__edge')).toHaveCount(4);

  // Nor can a step with others before it become one.
  await node(page, 'Notify').click();
  await page.keyboard.press('/');
  await page.keyboard.type('Trigger');
  await page.keyboard.press('Enter');
  await expect(
    node(page, 'Notify').and(page.locator('[data-node-type="hubspot.trigger"]')),
  ).toHaveCount(0);
});
