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
      return (await (await root.getFileHandle(n)).getFile()).text();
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
export const nodeLabels = (page: Page) => nodes(page).locator('.shape-label').allInnerTexts();
export const node = (page: Page, label: string) =>
  nodes(page).filter({
    has: page.locator('.shape-label', {
      hasText: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`),
    }),
  });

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
  await expect(page.getByRole('tab', { name: firstTab })).toBeVisible();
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
