import {
  autoArrange,
  expect,
  menu,
  newWorkbook,
  node,
  nodes,
  still,
  test,
  typeLabel,
} from './fixtures';
import type { Locator, Page } from '@playwright/test';

/** Groups move by their title, and Alt+drag leaves the original and drags a copy. */

const middle = async (of: Locator) => {
  const b = (await of.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

/** Drag by a distance. Says how far it really went, as the first few pixels don't count. */
async function drag(page: Page, what: Locator, by: { x: number; y: number }, moves = what) {
  const from = await middle(what);
  const was = await middle(moves);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 8 });
  // While copying there are two, with the dragged one last.
  const now = await middle(moves.last());
  await page.mouse.up();
  await still(page);
  return { x: now.x - was.x, y: now.y - was.y };
}

const near = (a: { x: number; y: number }, b: { x: number; y: number }, within = 3) => {
  expect(Math.abs(a.x - b.x)).toBeLessThan(within);
  expect(Math.abs(a.y - b.y)).toBeLessThan(within);
};

async function shortProcess(page: Page) {
  await newWorkbook(page);
  await page.getByRole('button', { name: /^A process/ }).click();
  await typeLabel(page, 'Start', 'Tab');
  await typeLabel(page, 'Check', 'Tab');
  await typeLabel(page, 'Done');
  await page.keyboard.press('Escape');
  await still(page);
}

const connectors = (page: Page) => page.locator('.react-flow__edge');

test('with Auto-arrange on, a group moves by its title and its flow comes along', async ({
  page,
}) => {
  await shortProcess(page);
  await node(page, 'Check').click();
  await page.keyboard.press('ControlOrMeta+g');
  await typeLabel(page, 'Team');
  await page.keyboard.press('Escape');
  await still(page);
  const before = await Promise.all(['Start', 'Check', 'Done'].map((l) => middle(node(page, l))));
  const by = await drag(
    page,
    page.locator('.container-header'),
    { x: 220, y: 30 },
    page.getByTestId('container'),
  );
  expect(by.x).toBeGreaterThan(150);
  const after = await Promise.all(['Start', 'Check', 'Done'].map((l) => middle(node(page, l))));
  after.forEach((p, i) => near(p, { x: before[i]!.x + by.x, y: before[i]!.y + by.y }));
  await expect(page.getByText('Auto-arrange put it back')).toHaveCount(0);

  await page.keyboard.press('Control+z');
  await still(page);
  near(await middle(node(page, 'Check')), before[1]!);
});

test('with Auto-arrange on, dragging one swimlane past another changes their order', async ({
  page,
}) => {
  await shortProcess(page);
  for (const [step, lane] of [
    ['Start', 'Sales'],
    ['Check', 'Ops'],
  ] as const) {
    await node(page, step).click();
    await menu(page, 'Arrange', 'Put in a swimlane');
    await typeLabel(page, lane);
    await page.keyboard.press('Escape');
    await still(page);
  }
  const lane = (name: string) => page.getByTestId('container').filter({ hasText: name });
  const x = async (name: string) => (await middle(lane(name))).x;
  const [first, second] =
    (await x('Sales')) < (await x('Ops')) ? ['Sales', 'Ops'] : ['Ops', 'Sales'];
  const gap = (await x(second!)) - (await x(first!));
  await drag(page, lane(first!).locator('.container-header'), { x: gap * 1.4, y: 0 });
  expect(await x(first!)).toBeGreaterThan(await x(second!));
});

for (const arranged of [true, false]) {
  test(`Alt+drag copies a step, with Auto-arrange ${arranged ? 'on' : 'off'}`, async ({ page }) => {
    await shortProcess(page);
    if (!arranged) await autoArrange(page).click();
    const was = await middle(node(page, 'Check'));
    await page.keyboard.down('Alt');
    await drag(page, node(page, 'Check'), { x: 320, y: 20 });
    await page.keyboard.up('Alt');

    await expect(nodes(page)).toHaveCount(4);
    await expect(connectors(page)).toHaveCount(2);
    const both = node(page, 'Check');
    await expect(both).toHaveCount(2);
    const at = [await middle(both.first()), await middle(both.last())].sort((a, b) => a.x - b.x);
    near(at[0]!, was);
    expect(at[1]!.x).toBeGreaterThan(was.x + 250);
    // The copy is the one selected.
    await expect(page.locator('.shape.selected')).toHaveCount(1);
    expect((await middle(page.locator('.shape.selected'))).x).toBeGreaterThan(was.x + 250);

    // One Undo takes it away.
    await page.keyboard.press('Control+z');
    await expect(nodes(page)).toHaveCount(3);
    await still(page);
    near(await middle(node(page, 'Check')), was);
  });
}

test('Alt+drag copies a group with its steps, and a copied step can go into the flow', async ({
  page,
}) => {
  await shortProcess(page);
  await node(page, 'Check').click();
  await page.keyboard.press('ControlOrMeta+g');
  await typeLabel(page, 'Team');
  await page.keyboard.press('Escape');
  await still(page);
  await page.keyboard.down('Alt');
  await drag(page, page.locator('.container-header'), { x: 380, y: 0 });
  await page.keyboard.up('Alt');
  await expect(page.getByTestId('container')).toHaveCount(2);
  await expect(node(page, 'Check')).toHaveCount(2);
  await expect(connectors(page)).toHaveCount(2);

  // A copy dropped on a step goes after it.
  const start = await middle(node(page, 'Start'));
  const done = await middle(node(page, 'Done'));
  await page.keyboard.down('Alt');
  await drag(page, node(page, 'Start'), { x: done.x - start.x, y: done.y - start.y });
  await page.keyboard.up('Alt');
  await expect(node(page, 'Start')).toHaveCount(2);
  await expect(connectors(page)).toHaveCount(3);
  near(await middle(node(page, 'Done')), done);
});
