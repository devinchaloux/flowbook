import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, newWorkbook, node, nodes, test, typeLabel } from './fixtures';

async function settled(page: Page) {
  await expect(page.locator('.canvas')).toHaveAttribute('data-layout', 'idle');
}

const plus = (page: Page, label: string, action: string) =>
  node(page, label).locator('xpath=..').locator(`[data-quick-add="${action}"]`);

/** Where each step is on screen, by id (several can be "Untitled"). */
async function onScreen(page: Page) {
  const entries = await nodes(page).evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return [el.getAttribute('data-node-id')!, { x: r.x, y: r.y }] as const;
    }),
  );
  return Object.fromEntries(entries);
}

const idOf = (page: Page, label: string) => node(page, label).getAttribute('data-node-id');

/** Start > A, B, C, laid out side by side. */
async function threeBranches(page: Page) {
  await newWorkbook(page);
  await page.keyboard.press('Enter');
  await typeLabel(page, 'Start', 'Tab');
  for (const label of ['A', 'B', 'C']) {
    await typeLabel(page, label);
    if (label === 'C') break;
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Tab'); // another branch from Start
  }
  await page.keyboard.press('Escape');
  await settled(page);
}

async function dragTo(page: Page, label: string, to: { x: number; y: number }) {
  const box = (await node(page, label).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
  await settled(page);
}

const xOf = async (page: Page, label: string) => (await node(page, label).boundingBox())!.x;
const order = async (page: Page, labels: string[]) => {
  const xs = await Promise.all(labels.map(async (l) => [l, await xOf(page, l)] as const));
  return xs.sort((a, b) => a[1] - b[1]).map(([l]) => l);
};

test.describe('The canvas stays calm', () => {
  test('adding a step leaves the step you clicked, and the view, where they were', async ({
    page,
  }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Form submitted');
    await settled(page);
    const viewport = () =>
      page.locator('.react-flow__viewport').evaluate((el) => getComputedStyle(el).transform);

    for (const [from, action, label] of [
      ['Form submitted', 'next', 'Is it a demo request?'],
      ['Form submitted', 'branch-after', 'Check the region'],
      ['Check the region', 'next', 'Assign to EMEA'],
    ] as const) {
      const before = await onScreen(page);
      const view = await viewport();
      const id = (await idOf(page, from))!;
      await node(page, from).hover();
      await plus(page, from, action).click();
      await typeLabel(page, label);
      await settled(page);
      const after = await onScreen(page);
      // The step clicked from doesn't move at all, as the new label is typed or after.
      expect(Math.abs(after[id]!.x - before[id]!.x), `${from} across`).toBeLessThan(1);
      expect(Math.abs(after[id]!.y - before[id]!.y), `${from} down`).toBeLessThan(1);
      // Nothing else jumps: Tidy may slide a branch over to make room, by one step (the
      // widest, plus the 40px gap) at most. Widths depend on the fonts, so measure them.
      const widths = await nodes(page).evaluateAll((els) =>
        els.map((el) => el.getBoundingClientRect().width),
      );
      const room = Math.max(...widths) + 40;
      for (const [step, was] of Object.entries(before)) {
        const now = after[step]!;
        expect(Math.hypot(now.x - was.x, now.y - was.y), step).toBeLessThanOrEqual(room);
      }
      // The new step is in view, so the view itself stays put.
      expect(await viewport()).toBe(view);
    }
  });

  test('in Tidy layout, drag a step along its row to reorder it', async ({ page }) => {
    await threeBranches(page);
    expect(await order(page, ['A', 'B', 'C'])).toEqual(['A', 'B', 'C']);
    const a = (await node(page, 'A').boundingBox())!;
    await dragTo(page, 'C', { x: a.x - 30, y: a.y + 10 });
    expect(await order(page, ['A', 'B', 'C'])).toEqual(['C', 'A', 'B']);
    // Start, which it follows, stays put.
    await page.keyboard.press('Control+z');
    await settled(page);
    await expect.poll(() => order(page, ['A', 'B', 'C'])).toEqual(['A', 'B', 'C']);
  });

  test('in Tidy layout, drop a step on another to move it there', async ({ page }) => {
    await threeBranches(page);
    const start = (await node(page, 'Start').boundingBox())!;
    const c = (await node(page, 'C').boundingBox())!;

    const b = (await node(page, 'B').boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + 10);
    await page.mouse.down();
    await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2, { steps: 12 });
    // The step it would land on is outlined.
    await expect(page.locator('.react-flow__node[data-drop-target]')).toHaveCount(1);
    await page.mouse.up();
    await settled(page);
    await expect(page.locator('.react-flow__node[data-drop-target]')).toHaveCount(0);

    const moved = (await node(page, 'B').boundingBox())!;
    const under = (await node(page, 'C').boundingBox())!;
    expect(moved.y).toBeGreaterThan(under.y + under.height);
    await expect(page.locator('.react-flow__edge')).toHaveCount(3);
    expect((await node(page, 'Start').boundingBox())!.y).toBeCloseTo(start.y, 0);

    // Dropping on empty space far from its row puts it back.
    await dragTo(page, 'A', { x: start.x - 300, y: start.y + 300 });
    const a = (await node(page, 'A').boundingBox())!;
    expect(a.y).toBeCloseTo(under.y, 0);
  });

  test('the canvas is light even when the computer uses dark mode', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await threeBranches(page);
    const background = await page
      .locator('.react-flow')
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(['rgba(0, 0, 0, 0)', 'transparent']).toContain(background);
    const body = await page.evaluate(
      () => getComputedStyle(document.documentElement).backgroundColor,
    );
    expect(body).toBe('rgb(246, 247, 249)');
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => v.id)).toEqual([]);
  });

  test('steps that make room glide there instead of jumping', async ({ page }) => {
    await threeBranches(page);
    const id = (await idOf(page, 'A'))!;
    const a = (await node(page, 'A').boundingBox())!;
    const c = (await node(page, 'C').boundingBox())!;
    await page.mouse.move(c.x + c.width / 2, c.y + 10);
    await page.mouse.down();
    await page.mouse.move(a.x - 30, a.y + 10, { steps: 12 });
    // Watch A on every frame while C drops in front of it and A moves over.
    const frames = page.evaluate(
      (nodeId) =>
        new Promise<number[]>((resolve) => {
          const el = document.querySelector(`[data-node-id="${nodeId}"]`)!;
          const xs: number[] = [];
          const start = performance.now();
          const tick = () => {
            xs.push(el.getBoundingClientRect().x);
            if (performance.now() - start < 1000) requestAnimationFrame(tick);
            else resolve(xs);
          };
          requestAnimationFrame(tick);
        }),
      id,
    );
    await page.mouse.up();
    const xs = await frames;
    await settled(page);
    const end = (await node(page, 'A').boundingBox())!.x;
    expect(Math.abs(end - a.x)).toBeGreaterThan(50);
    // At least a few frames in between: it moved, it didn't jump.
    const between = xs.filter((x) => Math.abs(x - a.x) > 2 && Math.abs(x - end) > 2);
    expect(between.length).toBeGreaterThanOrEqual(3);
  });
});
