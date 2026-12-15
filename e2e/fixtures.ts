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
) {
  await page.goto('./');
  await files.write(name, text);
  await files.pick(name);
  await page.getByRole('button', { name: 'Open a file…' }).click();
  await expect(page.getByRole('tab', { name: 'Inbound lead routing' })).toBeVisible();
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
