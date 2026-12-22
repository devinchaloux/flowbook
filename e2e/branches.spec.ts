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
  typeLabel,
  type Files,
} from './fixtures';

/** Collapsing branches in the editor: a view of your own that never touches the file. */

const ALL = 13;
const settled = (page: Page) =>
  expect(page.locator('.canvas')).toHaveAttribute('data-layout', 'idle');

async function openRouting(page: Page, files: Files, text = routingWorkbook()) {
  await openSample(page, files, 'Routing.flowbook', text, 'Lead routing');
  await expect(nodes(page)).toHaveCount(ALL);
  await settled(page);
}
const collapse = async (page: Page, label: string) => {
  await node(page, label).hover();
  await page.getByRole('button', { name: `Hide the steps under ${label}` }).click();
  await settled(page);
};
const box = async (page: Page, label: string) => (await node(page, label).boundingBox())!;

/** No two steps on screen cover each other. */
async function expectNoOverlap(page: Page) {
  const boxes = await nodes(page).evaluateAll((els) =>
    els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect),
  );
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(i + 1))
      expect(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top).toBe(
        true,
      );
}

test('collapse and expand a branch without moving the step or changing the file', async ({
  page,
  files,
}) => {
  await openRouting(page, files);
  const before = await files.read('Routing.flowbook');
  await node(page, 'North America queue').hover();
  const start = await box(page, 'North America queue');

  await collapse(page, 'North America queue');
  // The other branches also lead to "Notify the owner", so it stays.
  await expect(nodes(page)).toHaveCount(ALL - 3);
  await expect(node(page, 'Notify the owner')).toBeVisible();
  await expectNoOverlap(page);
  const closed = await box(page, 'North America queue');
  expect(Math.abs(closed.x - start.x)).toBeLessThan(2);
  expect(Math.abs(closed.y - start.y)).toBeLessThan(2);

  await page.getByRole('button', { name: 'Show 3 more steps under North America queue' }).click();
  await expect(nodes(page)).toHaveCount(ALL);
  await settled(page);
  await expectNoOverlap(page);
  const open = await box(page, 'North America queue');
  expect(Math.abs(open.x - start.x)).toBeLessThan(2);
  expect(Math.abs(open.y - start.y)).toBeLessThan(2);

  // Nothing to save, nothing to undo.
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await expect(page.getByRole('menuitem', { name: /^Undo/ })).toBeDisabled();
  await page.keyboard.press('Escape');
  expect(await files.read('Routing.flowbook')).toBe(before);
});

test('the shortcut, the menus, and collapsing everything', async ({ page, files }) => {
  await openRouting(page, files);
  await node(page, 'Check language').click();
  // Collapsing above the selected step hands the selection to the step it is now under.
  await collapse(page, 'EMEA queue');
  await expect(page.locator('.react-flow__node.selected')).toContainText('EMEA queue');
  await page.keyboard.press('ControlOrMeta+.');
  await expect(node(page, 'Check language')).toBeVisible();

  await page.getByRole('menuitem', { name: 'View' }).click();
  await page.getByRole('menuitem', { name: 'Collapse all branches' }).click();
  await expect(nodes(page)).toHaveCount(1);
  await settled(page);
  await expect(node(page, 'Lead comes in')).toBeInViewport();
  await node(page, 'Lead comes in').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Expand branch' }).click();
  await expect(nodes(page)).toHaveCount(2);

  await page.getByRole('menuitem', { name: 'View' }).click();
  await page.getByRole('menuitem', { name: 'Expand all branches' }).click();
  await expect(nodes(page)).toHaveCount(ALL);
  await settled(page);
  await expectNoOverlap(page);
});

test('editing around a collapsed branch keeps every step', async ({ page, files }) => {
  await openRouting(page, files);
  await collapse(page, 'EMEA queue');
  await collapse(page, 'North America queue');
  // "Notify the owner" is only reached through those two.
  await expect(nodes(page)).toHaveCount(6);

  // Add a step elsewhere: it lands clear of the others.
  await node(page, 'Partner hand-off').click();
  await page.keyboard.press('Enter');
  await typeLabel(page, 'Send the partner a summary of the lead');
  await settled(page);
  await expectNoOverlap(page);

  // Adding after a collapsed step opens it.
  await node(page, 'EMEA queue').click();
  await page.keyboard.press('Enter');
  await typeLabel(page, 'Log the language');
  await settled(page);
  await expect(node(page, 'Check language')).toBeVisible();

  // Select all takes only what is on screen, so nothing is deleted unseen.
  await page.keyboard.press('ControlOrMeta+a');
  expect(await nodeLabels(page)).not.toContain('Enterprise AE');
  await page.keyboard.press('Delete');
  await expect(node(page, 'Enterprise AE')).toBeVisible();
  // Undo brings the steps back where they can be seen.
  await page.keyboard.press('ControlOrMeta+z');
  await expect(node(page, 'Log the language')).toBeVisible();
  await settled(page);

  // The saved file holds the layout with everything open, and clients see their own default.
  await page.keyboard.press('ControlOrMeta+s');
  await expect
    .poll(async () => (await files.json('Routing.flowbook')).sheets[0].nodes.length)
    .toBe(ALL + 2);
  const [sheet] = (await files.json('Routing.flowbook')).sheets;
  const places = sheet.nodes.map(
    (n: { position: { x: number; y: number } }) => `${n.position.x},${n.position.y}`,
  );
  expect(new Set(places).size).toBe(places.length);
  expect(JSON.stringify(sheet)).not.toContain('defaultCollapsed');
});

test('find opens the branch a match is in', async ({ page, files }) => {
  await openRouting(page, files);
  await collapse(page, 'North America queue');
  await collapse(page, 'Which region?');
  await expect(nodes(page)).toHaveCount(2);
  await page.keyboard.press('ControlOrMeta+f');
  await page.getByRole('textbox', { name: 'Find steps' }).fill('German');
  await expect(node(page, 'German team')).toBeInViewport();
  // The branch that isn't in the way stays collapsed.
  await expect(node(page, 'Enterprise AE')).toHaveCount(0);
});

test('dragging works among collapsed branches', async ({ page, files }) => {
  await openRouting(page, files);
  await collapse(page, 'EMEA queue');
  await collapse(page, 'North America queue');
  const drag = async (from: string, to: { x: number; y: number }) => {
    const a = await box(page, from);
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
    await settled(page);
  };
  // Along the row: APAC goes first.
  const first = await box(page, 'North America queue');
  await drag('APAC queue', { x: first.x - 30, y: first.y + first.height / 2 });
  expect((await box(page, 'APAC queue')).x).toBeLessThan(
    (await box(page, 'North America queue')).x,
  );
  await expect(nodes(page)).toHaveCount(6);
  // Onto a collapsed step: it opens, so the moved step stays in sight.
  const emea = await box(page, 'EMEA queue');
  await drag('Partner hand-off', { x: emea.x + emea.width / 2, y: emea.y + emea.height / 2 });
  await expect(node(page, 'Partner hand-off')).toBeVisible();
  await expect(node(page, 'Check language')).toBeVisible();
  await expectNoOverlap(page);
});

test('on a Freeform sheet, a collapsed step brings its hidden steps along', async ({
  page,
  files,
}) => {
  const text = routingWorkbook().replace('"layoutMode":"tidy"', '"layoutMode":"freeform"');
  await openRouting(page, files, text);
  const gap = async () => {
    const [a, b] = [await box(page, 'APAC queue'), await box(page, 'Partner hand-off')];
    return [Math.round(b.x - a.x), Math.round(b.y - a.y)];
  };
  const before = await gap();
  await collapse(page, 'APAC queue');
  await expect(node(page, 'Partner hand-off')).toHaveCount(0);
  const a = await box(page, 'APAC queue');
  await page.mouse.move(a.x + 20, a.y + 20);
  await page.mouse.down();
  await page.mouse.move(a.x + 140, a.y + 20, { steps: 8 });
  await page.mouse.up();
  expect((await box(page, 'APAC queue')).x).toBeGreaterThan(a.x + 50);
  await page.getByRole('button', { name: 'Show 1 more step under APAC queue' }).click();
  expect(await gap()).toEqual(before);
});

test('collapsing in the editor leaves what clients see alone', async ({ page, files, browser }) => {
  await openRouting(page, files);
  await collapse(page, 'Which region?');
  const client = await (await browser.newContext()).newPage();
  await client.goto(await shareLink(page));
  // The author's default: closed at level 3.
  await expect(nodes(client)).toHaveCount(5);
  await client.context().close();
});
