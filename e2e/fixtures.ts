import { test as base, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * Headless Chromium can't use the system open and save dialogs, so the tests swap them for
 * the browser's private file storage, which hands out the same kind of file handles.
 */
export const sample = readFileSync(new URL('../samples/example.flowbook', import.meta.url), 'utf8');

export const test = base.extend<{ files: Files }>({
  files: async ({ page }, use) => {
    await page.addInitScript(() => {
      const root = () => navigator.storage.getDirectory();
      const w = window as unknown as Record<string, unknown>;
      w.__pickName = 'Example.flowbook';
      w.showOpenFilePicker = async () => [
        await (await root()).getFileHandle(w.__pickName as string),
      ];
      w.showSaveFilePicker = async ({ suggestedName }: { suggestedName: string }) => {
        w.__lastSuggested = suggestedName;
        return (await root()).getFileHandle(suggestedName, { create: true });
      };
    });
    await use(new Files(page));
  },
});

export class Files {
  constructor(private page: Page) {}
  async write(name: string, text: string) {
    await this.page.evaluate(
      async ([n, t]) => {
        const root = await navigator.storage.getDirectory();
        const handle = await root.getFileHandle(n!, { create: true });
        const w = await handle.createWritable();
        await w.write(t!);
        await w.close();
      },
      [name, text],
    );
  }
  async read(name: string): Promise<string> {
    return this.page.evaluate(async (n) => {
      const root = await navigator.storage.getDirectory();
      for (let tries = 1; ; tries++) {
        try {
          return await (await (await root.getFileHandle(n)).getFile()).text();
        } catch (e) {
          // A save replaces the file, which can happen in the middle of this read: read again.
          const replaced =
            e instanceof DOMException && ['NotReadableError', 'NotFoundError'].includes(e.name);
          if (!replaced || tries === 5) throw e;
          await new Promise((r) => setTimeout(r, 50));
        }
      }
    }, name);
  }
  /** A saved file's bytes, for binary exports such as PDFs and PNGs. */
  async bytes(name: string): Promise<Buffer> {
    const base64 = await this.page.evaluate(async (n) => {
      const root = await navigator.storage.getDirectory();
      const data = new Uint8Array(
        await (await (await root.getFileHandle(n)).getFile()).arrayBuffer(),
      );
      let binary = '';
      for (let i = 0; i < data.length; i += 0x8000) {
        binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
      }
      return btoa(binary);
    }, name);
    return Buffer.from(base64, 'base64');
  }
  async json(name: string) {
    return JSON.parse(await this.read(name));
  }
  async pick(name: string) {
    await this.page.evaluate(
      (n) => ((window as unknown as Record<string, unknown>).__pickName = n),
      name,
    );
  }
  async lastSuggested(): Promise<string> {
    return this.page.evaluate(() => (window as unknown as Record<string, string>).__lastSuggested!);
  }
}

export { expect };

export const nodes = (page: Page) => page.getByTestId('node');
/** The editor's sheet tabs (the viewer's are ARIA tabs: use getByRole('tab') there). */
export const sheetTabs = (page: Page) => page.locator('.sheet-tabs .tab-name');
export const sheetTab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Sheets' }).getByRole('button', { name, exact: true });
export const nodeLabels = (page: Page) => nodes(page).locator('.shape-label').allInnerTexts();
export const node = (page: Page, label: string) =>
  nodes(page).filter({
    has: page.locator('.shape-label', {
      hasText: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`),
    }),
  });

/**
 * Wait until the layout has landed and the view has stopped sliding. A click aimed while a step
 * is still moving can land on the "+" or "−" next to it.
 */
export async function still(page: Page) {
  // Where the view and every step are, and whether a layout is under way.
  const places = () =>
    page.locator('.canvas').evaluate((canvas) =>
      JSON.stringify([
        canvas.getAttribute('data-layout') === 'idle',
        ...[...canvas.querySelectorAll('.react-flow__node')].map((n) => {
          const { x, y, width, height } = n.getBoundingClientRect();
          return [x, y, width, height];
        }),
      ]),
    );
  await expect
    .poll(async () => {
      const before = await places();
      await page.waitForTimeout(300);
      return before.startsWith('[true') && (await places()) === before;
    })
    .toBe(true);
}

/** Open the app with a fresh browser storage, then the sample (or another file). */
export async function openSample(
  page: Page,
  files: Files,
  name = 'Example.flowbook',
  text = sample,
  firstTab = 'Inbound lead routing',
) {
  await page.goto('./');
  await files.write(name, text);
  await files.pick(name);
  await page.getByRole('button', { name: 'Open a file…' }).click();
  await expect(sheetTab(page, firstTab)).toBeVisible();
}

export async function newWorkbook(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: 'New workbook' }).click();
  await expect(page.getByText('Press Enter or double-click')).toBeVisible();
}

/** Type a label into the open label editor and finish with Enter. */
export async function typeLabel(
  page: Page,
  text: string,
  finish: 'Enter' | 'Tab' | null = 'Enter',
) {
  await page.keyboard.type(text);
  if (finish) await page.keyboard.press(finish);
}

/**
 * A made-up routing workbook for viewer tests: a region decision with three branches, where
 * two branches merge back into one step. Branches start closed at level 3.
 *
 *   Lead comes in > Which region? > North America / EMEA / APAC
 *   North America > Check company size > Enterprise AE / SMB rep
 *   EMEA > Check language > German team / English team
 *   SMB rep, German team, English team > Notify the owner
 */
export function routingWorkbook(): string {
  const spec: [string, string, string, string | null, string?][] = [
    ['start', 'Lead comes in', 'terminal', null],
    ['region', 'Which region?', 'decision', 'start'],
    ['na', 'North America queue', 'process', 'region', 'NA'],
    ['emea', 'EMEA queue', 'process', 'region', 'EMEA'],
    ['apac', 'APAC queue', 'process', 'region', 'APAC'],
    ['size', 'Check company size', 'decision', 'na'],
    ['ent', 'Enterprise AE', 'process', 'size', '500+'],
    ['smb', 'SMB rep', 'process', 'size', 'Under 500'],
    ['lang', 'Check language', 'decision', 'emea'],
    ['de', 'German team', 'process', 'lang', 'German'],
    ['en', 'English team', 'process', 'lang', 'Other'],
    ['partner', 'Partner hand-off', 'process', 'apac'],
    ['notify', 'Notify the owner', 'process', 'smb'],
  ];
  const depth: Record<string, number> = {};
  const perRow: Record<number, number> = {};
  const nodes = spec.map(([id, label, type, parent]) => {
    depth[id] = parent ? depth[parent]! + 1 : 0;
    const col = (perRow[depth[id]!] = (perRow[depth[id]!] ?? 0) + 1) - 1;
    return {
      id,
      type,
      label,
      details: id === 'ent' ? 'Owned by the enterprise team lead.' : '',
      position: { x: col * 220, y: depth[id]! * 140 },
    };
  });
  const edges = spec
    .filter((s) => s[3])
    .map(([id, , , parent, label]) => ({
      id: `e-${id}`,
      source: parent!,
      target: id,
      ...(label ? { label } : {}),
    }))
    .concat(
      ['de', 'en'].map((from) => ({ id: `e-${from}-notify`, source: from, target: 'notify' })),
    );
  const at = '2026-12-01T12:00:00.000Z';
  return JSON.stringify({
    format: 'flowbook',
    version: 1,
    workbook: {
      id: 'wb-routing',
      title: 'Northwind routing',
      client: 'Northwind Traders',
      description: '',
      createdAt: at,
      updatedAt: at,
      theme: { name: 'Studio North', primary: '#7c3aed', header: 'brand', font: 'system' },
    },
    sheets: [
      {
        id: 'routing',
        title: 'Lead routing',
        kind: 'decisionTree',
        metadata: { status: 'live' },
        layoutMode: 'tidy',
        layoutDirection: 'down',
        collapseBelowLevel: 3,
        nodes,
        edges,
      },
    ],
  });
}

/** Open the Share dialog and read the view-only link it shows. */
export async function shareLink(
  page: Page,
  scope: 'Whole workbook' | 'This sheet only' = 'Whole workbook',
) {
  await page.getByRole('button', { name: 'Share…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Share with a client' });
  await dialog.getByRole('radio', { name: new RegExp(scope) }).check();
  const box = dialog.getByRole('textbox', { name: 'View-only link' });
  await expect(box).toHaveValue(/\/flowbook\/view\/#d=/);
  // The link updates shortly after a change; wait until it settles.
  let value = '';
  await expect
    .poll(async () => {
      const next = await box.inputValue();
      const same = next === value;
      value = next;
      return same;
    })
    .toBe(true);
  await dialog.getByRole('button', { name: 'Done' }).click();
  return value;
}

/**
 * A made-up workbook with one large sheet, for speed checks: `count` steps in a branching
 * flow (a decision every few steps, branches that merge back), with HubSpot steps, notes and
 * edge labels mixed in. Positions are a rough grid; Tidy sheets lay themselves out.
 */
export function largeWorkbook(count: number, layoutMode: 'tidy' | 'freeform' = 'tidy'): string {
  const types = ['process', 'hubspot.action', 'hubspot.delay', 'process', 'hubspot.action'];
  const nodes: object[] = [];
  const edges: object[] = [];
  const open: string[] = ['s0']; // steps waiting for what comes next
  nodes.push({
    id: 's0',
    type: 'hubspot.trigger',
    label: 'Contact is created',
    position: { x: 0, y: 0 },
  });
  for (let i = 1; i < count; i++) {
    const from = open.shift() ?? `s${i - 1}`;
    const id = `s${i}`;
    const decision = i % 5 === 0;
    nodes.push({
      id,
      type: decision ? 'decision' : types[i % types.length],
      label: decision ? `Check rule ${i}?` : `Step ${i}: update the record and notify the owner`,
      ...(i % 7 === 0 ? { details: `Notes for step ${i}.` } : {}),
      ...(i % 9 === 0 ? { hubspot: { actionType: 'Set property value' } } : {}),
      position: { x: (i % 20) * 240, y: Math.floor(i / 20) * 140 },
    });
    const branch = nodes.find((n) => (n as { id: string }).id === from) as { type: string };
    edges.push({
      id: `e${i}`,
      source: from,
      target: id,
      ...(branch.type === 'decision' ? { label: i % 2 ? 'Yes' : 'No' } : {}),
    });
    open.push(id);
    if (decision) open.push(id); // a decision gets two branches
    // Now and then two branches merge into the next step.
    if (i % 23 === 0 && open.length > 3) {
      const merge = open.splice(1, 1)[0]!;
      edges.push({ id: `m${i}`, source: merge, target: id });
    }
  }
  const at = '2026-12-01T12:00:00.000Z';
  return JSON.stringify({
    format: 'flowbook',
    version: 1,
    workbook: {
      id: 'wb-large',
      title: 'Large flow',
      client: '',
      description: '',
      createdAt: at,
      updatedAt: at,
    },
    sheets: [
      {
        id: 'large',
        title: 'Large flow',
        kind: 'hubspotWorkflow',
        metadata: { status: 'draft' },
        layoutMode,
        layoutDirection: 'down',
        nodes,
        edges,
      },
    ],
  });
}

/** The floating toolbar over the selected steps. */
export const stepToolbar = (page: Page) => page.locator('.selection-toolbar').first();

/** Pick from one of the selection toolbar's menus, e.g. tool('Type'), choice 'Action'. */
export async function useTool(page: Page, tool: RegExp | string, choice: string) {
  await stepToolbar(page).getByRole('button', { name: tool }).click();
  const menu = page.getByRole('menu');
  await menu
    .getByRole('menuitemradio', { name: choice, exact: true })
    .or(menu.getByRole('menuitem', { name: choice, exact: true }))
    .click();
}

/** Open the details panel for the selected step. */
export async function openDetails(page: Page) {
  await stepToolbar(page).getByRole('button', { name: 'Details' }).click();
  return page.getByRole('complementary', { name: 'Details' });
}

/** Open Settings on a tab: Workbook, Sheet or Branding. */
export async function openSettings(page: Page, tab: 'Workbook' | 'Sheet' | 'Branding') {
  if (tab === 'Sheet') await page.locator('.sheet-header').getByTitle('Sheet settings').click();
  else await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await dialog.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
  return dialog;
}

/** Choose a command from the app bar's menus, e.g. menu(page, 'View', 'Preview color legend'). */
export async function menu(page: Page, name: string, item: string | RegExp) {
  await page.getByRole('menubar').getByRole('menuitem', { name, exact: true }).click();
  const list = page.getByRole('menu', { name });
  await list
    .getByRole('menuitem', { name: item, exact: true })
    .or(list.getByRole('menuitemcheckbox', { name: item, exact: true }))
    .or(list.getByRole('menuitemradio', { name: item, exact: true }))
    .click();
}

/** The switch above the canvas: whether steps arrange themselves. */
export const autoArrange = (page: Page) => page.getByRole('switch', { name: 'Auto-arrange' });

/** A made-up workbook with many sheets, each a short flow with one step named after it. */
export function manySheets(titles = manyTitles): string {
  const at = '2026-12-01T12:00:00.000Z';
  return JSON.stringify({
    format: 'flowbook',
    version: 1,
    workbook: {
      id: 'wb-many',
      title: 'Northwind operations',
      client: 'Northwind Traders',
      description: '',
      createdAt: at,
      updatedAt: at,
    },
    sheets: titles.map((title, i) => ({
      id: `sheet-${i}`,
      title,
      kind: 'flowchart',
      metadata: { status: 'draft' },
      layoutMode: 'tidy',
      layoutDirection: 'down',
      nodes: ['Start', `Work on ${title.toLowerCase()}`, 'Tell the account owner'].map(
        (label, n) => ({
          id: `s${i}-${n}`,
          type: 'process',
          label,
          position: { x: 0, y: n * 140 },
        }),
      ),
      edges: [0, 1].map((n) => ({
        id: `e${i}-${n}`,
        source: `s${i}-${n}`,
        target: `s${i}-${n + 1}`,
      })),
    })),
  });
}

export const manyTitles = [
  'Lead capture',
  'Lead routing',
  'Lead scoring',
  'Contact import',
  'Company merge',
  'Deal stages',
  'Deal hand-off to onboarding, with approvals',
  'Quote approval',
  'Renewal reminders',
  'Renewal routing (old)',
  'Ticket triage',
  'Ticket escalation',
  'Customer health score',
  'Partner referrals',
  'Partner payouts',
  'Event follow-up',
  'Newsletter sign-up',
  'Webinar attendance',
  'Territory changes',
  'New user setup',
  'Saved views',
  'Lists to keep',
  'Reporting audit',
  'Quarterly review',
];
