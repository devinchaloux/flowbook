import type { Page } from '@playwright/test';
import {
  expect,
  newWorkbook,
  node,
  nodeLabels,
  nodes,
  openSample,
  sample,
  sheetTab,
  test,
  typeLabel,
  type Files,
} from './fixtures';

const statusSaved = /^Saved /;
const conflictText = 'This file changed after you opened it';

/** Add a step after the sample's first one, which leaves the workbook with unsaved changes. */
async function addStep(page: Page, label: string) {
  await node(page, 'Contact created from demo form').click();
  await page.keyboard.press('Tab');
  await typeLabel(page, label);
}

const labelsOnDisk = async (files: Files, name = 'Example.flowbook') =>
  (await files.json(name)).sheets[0].nodes.map((n: { label: string }) => n.label) as string[];

/** Make saving slow, as a synced folder can be: `ms` before the file changes, and after. */
async function slowSaves(page: Page, ms: number) {
  await page.evaluate((delay) => {
    const wait = () => new Promise((r) => setTimeout(r, delay));
    const proto = FileSystemFileHandle.prototype;
    const real = proto.createWritable;
    proto.createWritable = async function (...args) {
      const writable = await real.apply(this, args);
      const close = writable.close.bind(writable);
      writable.close = async () => {
        await wait();
        await close();
        await wait();
      };
      return writable;
    };
  }, ms);
}

test.describe('keeping work safe', () => {
  test('a save that finishes after another workbook opens leaves that one alone', async ({
    page,
    files,
  }) => {
    await openSample(page, files);
    await slowSaves(page, 700);
    page.on('dialog', (d) => d.accept());
    await addStep(page, 'Before switching');
    await expect(page.getByText('Saving…')).toBeVisible({ timeout: 5000 });
    await page.keyboard.press('Escape');
    await page.getByRole('menuitem', { name: 'File', exact: true }).click();
    await page.getByRole('menuitem', { name: 'New workbook' }).click();
    await expect(page.getByText('Press Enter or double-click')).toBeVisible();
    await page.keyboard.press('Enter');
    await typeLabel(page, 'A different workbook');
    await page.waitForTimeout(5000);
    // The first file still holds its own steps, and the new workbook has no file yet.
    const labels = await labelsOnDisk(files);
    expect(labels).toContain('Before switching');
    expect(labels).not.toContain('A different workbook');
    await expect(page.getByRole('button', { name: 'Save to computer' })).toBeVisible();
  });

  test('saving by hand during an autosave is not a conflict', async ({ page, files }) => {
    await openSample(page, files);
    await slowSaves(page, 400);
    // Reading the file back is slow too.
    await page.evaluate(() => {
      const proto = FileSystemFileHandle.prototype;
      const real = proto.getFile;
      proto.getFile = async function () {
        const file = await real.call(this);
        const text = await file.text();
        file.text = async () => {
          await new Promise((r) => setTimeout(r, 800));
          return text;
        };
        return file;
      };
    });
    await addStep(page, 'First');
    await expect(page.getByText('Saving…')).toBeVisible({ timeout: 5000 });
    await page.waitForTimeout(1300);
    await page.keyboard.press('Control+s');
    await page.waitForTimeout(4000);
    await expect(page.getByText(conflictText)).toBeHidden();
    await expect(page.getByText(statusSaved)).toBeVisible();
  });

  test('a label too long for the file cannot stop saving', async ({ page, files }) => {
    await openSample(page, files);
    await addStep(page, 'x');
    await page.keyboard.press('F2');
    await page.getByLabel('Step label').fill('');
    await page.keyboard.insertText('Long '.repeat(150));
    await page.keyboard.press('Enter');
    await expect(page.getByText(statusSaved)).toBeVisible({ timeout: 6000 });
  });

  test('opening a file offers the unsaved changes kept for it', async ({ page, files }) => {
    await page.addInitScript(() => localStorage.setItem('flowbook.autosave', 'off'));
    await openSample(page, files);
    await addStep(page, 'Only in the draft');
    await page.waitForTimeout(1500);
    const asked: string[] = [];
    page.on('dialog', (d) => {
      if (d.type() === 'confirm') asked.push(d.message());
      return d.accept();
    });
    await page.reload();
    await page.getByRole('button', { name: 'Open a file…' }).click();
    await expect(sheetTab(page, 'Inbound lead routing')).toBeVisible();
    expect(asked).toHaveLength(1);
    expect(await nodeLabels(page)).toContain('Only in the draft');
    await page.keyboard.press('Control+s');
    await expect(page.getByText(statusSaved)).toBeVisible();
    expect(await labelsOnDisk(files)).toContain('Only in the draft');
  });

  test('turning those changes down opens the file as saved, and keeps them', async ({
    page,
    files,
  }) => {
    await page.addInitScript(() => localStorage.setItem('flowbook.autosave', 'off'));
    await openSample(page, files);
    await addStep(page, 'Only in the draft');
    await page.waitForTimeout(1500);
    page.on('dialog', (d) => (d.type() === 'confirm' ? d.dismiss() : d.accept()));
    await page.reload();
    await page.getByRole('button', { name: 'Open a file…' }).click();
    await expect(sheetTab(page, 'Inbound lead routing')).toBeVisible();
    expect(await nodeLabels(page)).not.toContain('Only in the draft');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Unsaved work' })).toBeVisible();
  });

  test('undo shows the sheet it changes', async ({ page, files }) => {
    await openSample(page, files);
    await addStep(page, 'On the first sheet');
    await sheetTab(page, 'SMB nurture').click();
    await expect(node(page, 'Opened last email?')).toBeVisible();
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(sheetTab(page, 'Inbound lead routing')).toHaveAttribute('aria-current', 'page');
    await expect(node(page, 'On the first sheet')).toBeHidden();
    await sheetTab(page, 'SMB nurture').click();
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(node(page, 'On the first sheet')).toBeVisible();
  });

  test('a new workbook nobody has touched has nothing to discard', async ({ page, files }) => {
    await newWorkbook(page);
    await files.write('Example.flowbook', sample);
    const asked: string[] = [];
    page.on('dialog', (d) => {
      asked.push(d.message());
      return d.accept();
    });
    await page.waitForTimeout(1200);
    await page.keyboard.press('Control+o');
    await expect(sheetTab(page, 'Inbound lead routing')).toBeVisible();
    expect(asked).toEqual([]);
    expect(await nodes(page).count()).toBeGreaterThan(1);
  });

  test('a file that was moved says so, and what to do', async ({ page, files }) => {
    await openSample(page, files);
    await page.evaluate(async () => {
      await (await navigator.storage.getDirectory()).removeEntry('Example.flowbook');
    });
    await addStep(page, 'Still here');
    await page.keyboard.press('Control+s');
    await expect(page.getByRole('alert')).toContainText('moved, renamed or deleted');
    await expect(page.getByRole('alert')).toContainText('Save as');
  });
});
