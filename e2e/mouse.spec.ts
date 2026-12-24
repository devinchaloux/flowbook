import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { expect, newWorkbook, node, nodeLabels, nodes, test, typeLabel } from './fixtures';

const types = (page: Page) =>
  nodes(page).evaluateAll((els) => els.map((el) => el.getAttribute('data-node-type')));
const edges = (page: Page) => page.locator('.react-flow__edge');
const plus = (page: Page, label: string, action: string) =>
  node(page, label).locator('xpath=..').locator(`[data-quick-add="${action}"]`);
const untitled = (page: Page) =>
  nodes(page).filter({ has: page.locator('.shape-label .placeholder') });

async function settled(page: Page) {
  await expect(page.locator('.canvas')).toHaveAttribute('data-layout', 'idle');
}

function center(box: { x: number; y: number; width: number; height: number }) {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/**
 * A point on empty canvas near `from`: nothing but the canvas within 60px of it, so a drop
 * there lands on the pane and not on a step, a connector or the zoom buttons.
 */
async function emptySpot(page: Page, from: { x: number; y: number }) {
  const spot = await page.evaluate(({ x, y }) => {
    const clear = (px: number, py: number) => {
      for (const [dx, dy] of [
        [0, 0],
        [-60, 0],
        [60, 0],
        [0, -60],
        [0, 60],
        [-45, -45],
        [45, 45],
        [-45, 45],
        [45, -45],
      ]) {
        const el = document.elementFromPoint(px + dx!, py + dy!);
        if (!el?.classList.contains('react-flow__pane')) return false;
      }
      return true;
    };
    for (let r = 120; r < 700; r += 40) {
      for (let a = 0; a < 360; a += 20) {
        const px = x + r * Math.cos((a * Math.PI) / 180);
        const py = y + r * Math.sin((a * Math.PI) / 180);
        if (clear(px, py)) return { x: px, y: py };
      }
    }
    return null;
  }, from);
  expect(spot, 'an empty spot on the canvas').not.toBeNull();
  return spot!;
}

/**
 * Counts every click: a double-click is two, a drag is one. Hovering and typing are free.
 * Every click lands on the canvas or its menu, never on the panels around it.
 */
class Mouse {
  clicks = 0;
  constructor(private page: Page) {}
  private async onCanvas(target: Locator) {
    expect(await target.evaluate((el) => !!el.closest('.react-flow, .context-menu'))).toBe(true);
  }
  async click(target: Locator) {
    this.clicks += 1;
    await this.onCanvas(target);
    // A "+" shows once its step is pointed at.
    if (await target.evaluate((el) => el.matches('.quick-add')))
      await target.locator('xpath=..').hover();
    await target.click();
  }
  async dblclick(target: Locator) {
    this.clicks += 2;
    await this.onCanvas(target);
    await target.dblclick();
  }
  async dblclickAt(point: { x: number; y: number }) {
    this.clicks += 2;
    await this.page.mouse.dblclick(point.x, point.y);
  }
  /** Press on `handle`, move, and let go at `to`. */
  async drag(handle: Locator, to: { x: number; y: number }) {
    this.clicks += 1;
    // A "+" shows once its step is pointed at.
    await handle.locator('xpath=..').hover();
    await handle.hover();
    const at = center((await handle.boundingBox())!);
    await this.page.mouse.move(at.x, at.y);
    await this.page.mouse.down();
    await this.page.mouse.move(to.x, to.y, { steps: 10 });
    await this.page.mouse.up();
  }
}

test.describe('Building with the mouse', () => {
  test('a 10-step flow with two decisions, a Delay and an Action, in at most 2 clicks a step', async ({
    page,
  }) => {
    await newWorkbook(page);
    const mouse = new Mouse(page);
    const pane = (await page.locator('.react-flow__pane').boundingBox())!;

    await mouse.dblclickAt({ x: pane.x + pane.width / 2, y: pane.y + 120 });
    await typeLabel(page, 'Form submitted');

    await mouse.click(plus(page, 'Form submitted', 'next'));
    await typeLabel(page, 'Is it a demo request?');
    await settled(page);
    await expect(untitled(page)).toHaveCount(2);

    await mouse.dblclick(untitled(page).first().locator('.shape-label'));
    await typeLabel(page, 'Assign owner');
    await mouse.dblclick(untitled(page).first().locator('.shape-label'));
    await typeLabel(page, 'Send nurture email');
    await settled(page);

    const owner = center((await node(page, 'Assign owner').boundingBox())!);
    await mouse.drag(plus(page, 'Assign owner', 'next'), await emptySpot(page, owner));
    await mouse.click(page.getByRole('menu', { name: 'Add a step' }).getByText('Action'));
    await typeLabel(page, 'Create follow-up task');
    await settled(page);

    const task = center((await node(page, 'Create follow-up task').boundingBox())!);
    await mouse.drag(plus(page, 'Create follow-up task', 'next'), await emptySpot(page, task));
    await mouse.click(page.getByRole('menu', { name: 'Add a step' }).getByText('Delay'));
    await typeLabel(page, 'Wait 2 days');
    await settled(page);

    await mouse.click(plus(page, 'Wait 2 days', 'next'));
    await typeLabel(page, 'Task done?');
    await settled(page);
    await expect(untitled(page)).toHaveCount(2);

    await mouse.dblclick(untitled(page).first().locator('.shape-label'));
    await typeLabel(page, 'Close');
    await mouse.dblclick(untitled(page).first().locator('.shape-label'));
    await typeLabel(page, 'Escalate to manager');
    await settled(page);

    await mouse.click(plus(page, 'Close', 'next'));
    await typeLabel(page, 'Done');
    await settled(page);

    expect(await nodeLabels(page)).toHaveLength(10);
    const all = await types(page);
    // An If/then branch is HubSpot's decision.
    expect(all.filter((t) => t === 'decision' || t === 'hubspot.branch')).toHaveLength(2);
    expect(all.filter((t) => t === 'hubspot.delay')).toHaveLength(1);
    expect(all.filter((t) => t === 'hubspot.action').length).toBeGreaterThanOrEqual(1);
    await expect(edges(page)).toHaveCount(9);
    expect(mouse.clicks).toBeLessThanOrEqual(20);
  });

  test('the "+" before a step takes over its incoming connector and label', async ({ page }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Lead created');
    await settled(page);
    await node(page, 'Lead created').hover();
    await plus(page, 'Lead created', 'next').click();
    await typeLabel(page, 'Has a phone number?');
    await settled(page);
    await untitled(page).first().locator('.shape-label').dblclick();
    await typeLabel(page, 'Call');
    await settled(page);

    await node(page, 'Call').hover();
    await plus(page, 'Call', 'before').click();
    await typeLabel(page, 'Check time zone');
    await settled(page);

    await expect(edges(page)).toHaveCount(4);
    const labels = page.getByTestId('edge-label');
    await expect(labels.filter({ hasText: 'Yes' })).toHaveCount(1);
    // Top to bottom: the question, the new step, then Call.
    const y = async (label: string) => (await node(page, label).boundingBox())!.y;
    expect(await y('Has a phone number?')).toBeLessThan(await y('Check time zone'));
    expect(await y('Check time zone')).toBeLessThan(await y('Call'));
  });

  test('the "+" at a side adds a branch from that step, on that side', async ({ page }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Pick a channel', 'Tab');
    await typeLabel(page, 'Email');
    await settled(page);

    await node(page, 'Pick a channel').hover();
    await plus(page, 'Pick a channel', 'branch-after').click();
    await typeLabel(page, 'SMS');
    await settled(page);
    await node(page, 'Pick a channel').hover();
    await plus(page, 'Pick a channel', 'branch-before').click();
    await typeLabel(page, 'Phone');
    await settled(page);

    const x = async (label: string) => (await node(page, label).boundingBox())!.x;
    expect(await x('Phone')).toBeLessThan(await x('Email'));
    expect(await x('Email')).toBeLessThan(await x('SMS'));
    await expect(edges(page)).toHaveCount(3);
  });

  test('dragging a connector end moves it; dragging a "+" onto a step connects them', async ({
    page,
    files,
  }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Start', 'Tab');
    await typeLabel(page, 'Left');
    await settled(page);
    await node(page, 'Start').hover();
    await plus(page, 'Start', 'branch-after').click();
    await typeLabel(page, 'Right');
    await settled(page);
    await expect(edges(page)).toHaveCount(2);

    const saved = async () => {
      await page.keyboard.press('Control+s');
      await expect(page.getByText(/^Saved /)).toBeVisible();
      const sheet = (await files.json(await files.lastSuggested())).sheets[0];
      const label = (id: string) =>
        sheet.nodes.find((n: { id: string }) => n.id === id).label as string;
      return sheet.edges.map((e: { id: string; source: string; target: string }) => ({
        id: e.id,
        link: `${label(e.source)} > ${label(e.target)}`,
      })) as { id: string; link: string }[];
    };
    const before = await saved();
    const startToRight = before.find((e) => e.link === 'Start > Right')!.id;

    // Select Start > Right, then drag its tail from Start onto Left. (Let go of Right first:
    // its toolbar floats over the connector.)
    await page.keyboard.press('Escape');
    const edge = page.getByTestId(`rf__edge-${startToRight}`);
    await edge.locator('.react-flow__edge-interaction').click({ force: true });
    const tail = edge.locator('.react-flow__edgeupdater-source');
    await expect(tail).toHaveCount(1);
    const from = center((await tail.boundingBox())!);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    const onto = center((await node(page, 'Left').boundingBox())!);
    await page.mouse.move(onto.x, onto.y, { steps: 10 });
    await page.mouse.up();
    await settled(page);
    expect((await saved()).map((e) => e.link).sort()).toEqual(['Left > Right', 'Start > Left']);

    // Drop a "+" anywhere on a step to connect to it.
    await new Mouse(page).drag(
      plus(page, 'Start', 'next'),
      center((await node(page, 'Right').boundingBox())!),
    );
    await expect(edges(page)).toHaveCount(3);
    await expect(page.getByRole('menu')).toHaveCount(0);
    expect((await saved()).map((e) => e.link).sort()).toEqual([
      'Left > Right',
      'Start > Left',
      'Start > Right',
    ]);
  });

  test('the shape picker and the "+" buttons pass an automated check', async ({ page }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Start');
    await settled(page);
    await node(page, 'Start').hover();
    let { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => v.id)).toEqual([]);

    const start = center((await node(page, 'Start').boundingBox())!);
    await new Mouse(page).drag(plus(page, 'Start', 'next'), await emptySpot(page, start));
    const menu = page.getByRole('menu', { name: 'Add a step' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    ({ violations } = await new AxeBuilder({ page }).analyze());
    expect(violations.map((v) => v.id)).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(nodes(page)).toHaveCount(1);
  });
});
