import {
  expect,
  newWorkbook,
  node,
  nodeLabels,
  openSample,
  sample,
  sheetTab,
  test,
  typeLabel,
  openSettings,
} from './fixtures';

const statusSaved = /^Saved /;

test.describe('opening and saving files', () => {
  test.beforeEach(async ({ page }) => {
    // These tests save by hand, so turn autosave off.
    await page.addInitScript(() => localStorage.setItem('flowbook.autosave', 'off'));
  });

  test('opens a workbook with all its sheets', async ({ page, files }) => {
    await openSample(page, files);
    expect(await nodeLabels(page)).toContain('Rotate to Enterprise team');
    await expect(page.getByTestId('edge-label')).toHaveText(['500 or more', 'Under 500']);
    await expect(node(page, 'Enroll in SMB nurture')).toContainText('→ SMB nurture');
    await sheetTab(page, 'SMB nurture').click();
    expect(await nodeLabels(page)).toContain('Opened last email?');
    await expect(page.locator('.sheet-header').getByText('Draft')).toBeVisible();
  });

  test('saves back into the same file, and is clean afterwards', async ({ page, files }) => {
    await openSample(page, files);
    await node(page, 'Rotate to Enterprise team').click();
    await page.keyboard.press('Tab');
    await typeLabel(page, 'Send intro email');
    await expect(page.getByText('Unsaved changes')).toBeVisible();
    await page.keyboard.press('Control+s');
    await expect(page.getByText(statusSaved)).toBeVisible();
    const disk = await files.json('Example.flowbook');
    expect(disk.sheets[0].nodes.map((n: { label: string }) => n.label)).toContain(
      'Send intro email',
    );
    expect(disk.sheets[0].edges).toHaveLength(4);
  });

  test('a timestamp-only change on disk is not a conflict', async ({ page, files }) => {
    await openSample(page, files);
    await files.write('Example.flowbook', await files.read('Example.flowbook'));
    await node(page, 'Contact created from demo form').click();
    await page.keyboard.press('Tab');
    await typeLabel(page, 'Tag source');
    await page.keyboard.press('Control+s');
    await expect(page.getByText(statusSaved)).toBeVisible();
  });

  test('a real conflict never overwrites the other version silently', async ({ page, files }) => {
    await openSample(page, files);
    const theirs = await files.json('Example.flowbook');
    theirs.workbook.title = 'Changed by a teammate';
    await files.write('Example.flowbook', JSON.stringify(theirs));

    await node(page, 'Contact created from demo form').click();
    await page.keyboard.press('Tab');
    await typeLabel(page, 'My change');
    await page.keyboard.press('Control+s');
    await expect(page.getByText('This file changed after you opened it')).toBeVisible();
    expect((await files.json('Example.flowbook')).workbook.title).toBe('Changed by a teammate');

    // Save mine as a copy
    await page.getByRole('button', { name: 'Save mine as a copy' }).click();
    await expect(page.getByText(statusSaved)).toBeVisible();
    const copy = await files.json(await files.lastSuggested());
    expect(copy.sheets[0].nodes.map((n: { label: string }) => n.label)).toContain('My change');
    await expect(page.getByText('This file changed after you opened it')).toBeHidden();
  });

  test('conflict: load theirs, or overwrite', async ({ page, files }) => {
    await openSample(page, files);
    const theirs = await files.json('Example.flowbook');
    theirs.workbook.client = 'Teammate edit';
    await files.write('Example.flowbook', JSON.stringify(theirs));
    await node(page, 'Contact created from demo form').click();
    await page.keyboard.press('Tab');
    await typeLabel(page, 'Mine');
    await page.keyboard.press('Control+s');
    await page.getByRole('button', { name: 'Discard mine, load theirs' }).click();
    await expect(page.getByRole('button', { name: /Teammate edit/ })).toBeVisible();
    expect(await nodeLabels(page)).not.toContain('Mine');

    theirs.workbook.client = 'Second teammate edit';
    await files.write('Example.flowbook', JSON.stringify(theirs));
    await node(page, 'Contact created from demo form').click();
    await page.keyboard.press('Tab');
    await typeLabel(page, 'Mine again');
    await page.keyboard.press('Control+s');
    await page.getByRole('button', { name: 'Overwrite theirs' }).click();
    await expect(page.getByText(statusSaved)).toBeVisible();
    const disk = await files.json('Example.flowbook');
    expect(disk.sheets[0].nodes.map((n: { label: string }) => n.label)).toContain('Mine again');
  });

  test('recent files reopen after a reload', async ({ page, files }) => {
    await openSample(page, files);
    await page.reload();
    await page.getByRole('button', { name: 'Example.flowbook' }).click();
    await expect(sheetTab(page, 'Inbound lead routing')).toBeVisible();
  });

  test('a file that is not a workbook gives a clear error', async ({ page, files }) => {
    await page.goto('./');
    await files.write('Example.flowbook', '{"hello":1}');
    await page.getByRole('button', { name: 'Open a file…' }).click();
    await expect(page.getByRole('alert')).toContainText('This is not a Flowbook file.');
  });

  test('a new workbook with a cleared title still saves', async ({ page, files }) => {
    await newWorkbook(page);
    await (await openSettings(page, 'Workbook')).getByLabel('Title').fill('');
    await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
    await page.keyboard.press('Control+s');
    await expect(page.getByText(statusSaved)).toBeVisible();
    expect(await files.lastSuggested()).toBe('Untitled workbook.flowbook');
  });
});

test.describe('autosave and recovery', () => {
  test('autosave writes to the file shortly after an edit', async ({ page, files }) => {
    await openSample(page, files);
    await node(page, 'Contact created from demo form').click();
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Autosaved step');
    await expect(page.getByText(statusSaved)).toBeVisible({ timeout: 5000 });
    const disk = await files.json('Example.flowbook');
    expect(disk.sheets[0].nodes.map((n: { label: string }) => n.label)).toContain('Autosaved step');
  });

  test('autosave keeps fields added by a newer Flowbook', async ({ page, files }) => {
    const newer = JSON.parse(sample);
    newer.sheets[0].nodes[0].future = 'keep me';
    await openSample(page, files, 'Example.flowbook', JSON.stringify(newer));
    await node(page, 'Contact created from demo form').click();
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Autosaved step');
    await expect(page.getByText(statusSaved)).toBeVisible({ timeout: 5000 });
    const [first] = (await files.json('Example.flowbook')).sheets[0].nodes;
    expect(first).toMatchObject({ label: 'Contact created from demo form', future: 'keep me' });
  });

  test('autosave tries again after a save fails', async ({ page, files }) => {
    await openSample(page, files);
    // The file is locked for the first save only.
    await page.evaluate(() => {
      const proto = FileSystemFileHandle.prototype;
      const real = proto.createWritable;
      proto.createWritable = () => {
        proto.createWritable = real;
        return Promise.reject(new DOMException('Locked', 'NoModificationAllowedError'));
      };
    });
    await node(page, 'Contact created from demo form').click();
    await page.keyboard.press('Tab');
    await typeLabel(page, 'Kept in the end');
    await expect(page.getByText('Not saved: click Save')).toBeVisible({ timeout: 5000 });
    await expect(page.getByText(statusSaved)).toBeVisible({ timeout: 15_000 });
    const disk = await files.json('Example.flowbook');
    expect(disk.sheets[0].nodes.map((n: { label: string }) => n.label)).toContain(
      'Kept in the end',
    );
  });

  test('autosave does not try again without permission to save', async ({ page, files }) => {
    await openSample(page, files);
    await page.evaluate(() => {
      const w = window as unknown as { asked: number };
      w.asked = 0;
      Object.assign(FileSystemFileHandle.prototype, {
        queryPermission: () => Promise.resolve('prompt'),
        requestPermission: () => {
          w.asked++;
          return Promise.resolve('denied');
        },
      });
    });
    await node(page, 'Contact created from demo form').click();
    await page.keyboard.press('Tab');
    await typeLabel(page, 'Not allowed');
    await expect(page.getByText('Not saved: click Save')).toBeVisible({ timeout: 5000 });
    await page.waitForTimeout(11_000);
    await expect(page.getByText('Not saved: click Save')).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { asked: number }).asked)).toBe(1);
  });

  test('autosave stops at a conflict instead of overwriting', async ({ page, files }) => {
    await openSample(page, files);
    const theirs = await files.json('Example.flowbook');
    theirs.workbook.title = 'Teammate title';
    await files.write('Example.flowbook', JSON.stringify(theirs));
    await node(page, 'Contact created from demo form').click();
    await page.keyboard.press('Tab');
    await typeLabel(page, 'Mine');
    await expect(page.getByText('This file changed after you opened it')).toBeVisible({
      timeout: 5000,
    });
    expect((await files.json('Example.flowbook')).workbook.title).toBe('Teammate title');
  });

  test('unsaved work can be recovered after the tab closes', async ({ page }) => {
    await newWorkbook(page);
    await page.keyboard.press('Enter');
    await typeLabel(page, 'Never saved', 'Tab');
    await typeLabel(page, 'Me neither');
    // The recovery copy is written a moment after each edit: wait until it has the last one.
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            new Promise<string>((resolve) => {
              const open = indexedDB.open('flowbook-recovery');
              open.onsuccess = () => {
                const db = open.result;
                if (!db.objectStoreNames.contains('drafts')) return resolve('');
                const all = db.transaction('drafts').objectStore('drafts').getAll();
                all.onsuccess = () =>
                  resolve(all.result.map((d: { text?: string }) => d.text ?? '').join('\n'));
                all.onerror = () => resolve('');
              };
              open.onerror = () => resolve('');
            }),
        ),
      )
      .toContain('Me neither');
    page.on('dialog', (d) => d.accept());
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Unsaved work' })).toBeVisible();
    await page.getByRole('button', { name: 'Recover' }).click();
    expect(await nodeLabels(page)).toEqual(['Never saved', 'Me neither']);
    await expect(page.getByText('Not saved yet')).toBeVisible();
  });
});
