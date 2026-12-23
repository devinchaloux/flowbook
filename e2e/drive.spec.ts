import { createHash } from 'node:crypto';
import type { Page, Route } from '@playwright/test';
import {
  expect,
  menu,
  newWorkbook,
  node,
  nodeLabels,
  sample,
  sheetTab,
  test,
  typeLabel,
} from './fixtures';

/**
 * Google Drive, with stand-ins for Google: its sign-in and picker scripts are swapped for ones
 * that answer at once, and its file service is a list in this test.
 */

interface Stored {
  name: string;
  text: string;
  folder?: string;
  trashed?: boolean;
  readOnly?: boolean;
}

class FakeDrive {
  files = new Map<string, Stored>();
  requests: string[] = [];
  /** Google turns down every key, as when one runs out. */
  expired = false;
  refusedFolder: string | null = null;

  constructor(private page: Page) {}

  async start() {
    const script = (body: string) => (route: Route) =>
      route.fulfill({ contentType: 'text/javascript', body });
    await this.page.route('https://accounts.google.com/gsi/client', script(SIGN_IN));
    await this.page.route('https://apis.google.com/js/api.js', script(PICKER));
    await this.page.route('https://www.googleapis.com/**', (route) => this.answer(route));
  }

  /** What Google's picker returns next. Null closes it. */
  async willPick(id: string, name = '') {
    await this.page.addInitScript((p) => Object.assign(window, { __pick: p }), { id, name });
    await this.page.evaluate((p) => Object.assign(window, { __pick: p }), { id, name });
  }

  signIns = () =>
    this.page.evaluate(() => (window as unknown as { __signIns?: object[] }).__signIns ?? []);

  labels(id: string): string[] {
    const file = JSON.parse(this.files.get(id)!.text);
    return file.sheets[0].nodes.map((n: { label: string }) => n.label);
  }

  private about(id: string) {
    const file = this.files.get(id)!;
    return {
      id,
      name: file.name,
      size: String(file.text.length),
      modifiedTime: '2026-12-23T12:00:00.000Z',
      trashed: !!file.trashed,
      sha256Checksum: createHash('sha256').update(file.text).digest('hex'),
      capabilities: { canEdit: !file.readOnly },
    };
  }

  private answer(route: Route) {
    const request = route.request();
    const url = new URL(request.url());
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, headers: cors, json: body });
    const refuse = (status: number, reason: string) =>
      json(status, { error: { message: reason, errors: [{ reason }] } });

    if (request.method() === 'OPTIONS')
      return route.fulfill({
        status: 204,
        headers: { ...cors, 'access-control-allow-methods': 'GET,POST,PATCH' },
      });
    this.requests.push(`${request.method()} ${url.pathname}`);
    if (this.expired || !request.headers()['authorization']?.startsWith('Bearer key-'))
      return refuse(401, 'authError');
    if (url.pathname === '/drive/v3/about')
      return json(200, { user: { emailAddress: 'sam@example.com' } });

    if (request.method() === 'POST') {
      const body = request.postData()!;
      const boundary = /boundary=(.+)/.exec(request.headers()['content-type']!)![1]!;
      const [about, content] = body
        .split(`--${boundary}`)
        .slice(1, 3)
        .map((part) => part.slice(part.indexOf('\r\n\r\n') + 4, -2));
      const { name, parents } = JSON.parse(about!);
      if (parents && parents[0] === this.refusedFolder) return refuse(404, 'notFound');
      const id = `new-${this.files.size + 1}`;
      this.files.set(id, { name, text: content!, folder: parents?.[0] });
      return json(200, this.about(id));
    }
    const id = decodeURIComponent(url.pathname.split('/').at(-1)!);
    const file = this.files.get(id);
    if (!file) return refuse(404, 'notFound');
    if (request.method() === 'PATCH') file.text = request.postData()!;
    if (url.searchParams.get('alt') === 'media')
      return route.fulfill({ headers: cors, contentType: 'application/json', body: file.text });
    return json(200, this.about(id));
  }
}

const SIGN_IN = `
  window.google = window.google || {};
  window.__signIns = [];
  window.google.accounts = { oauth2: { initTokenClient: (config) => ({
    requestAccessToken: (options) => {
      window.__signIns.push(options);
      setTimeout(() => window.__closeSignIn
        ? config.error_callback({ type: 'popup_closed' })
        : config.callback({
            access_token: 'key-' + window.__signIns.length,
            expires_in: 3599,
            scope: config.scope,
          }));
    },
  }) } };`;

const PICKER = `
  window.gapi = { load: (name, { callback }) => {
    class View {}
    for (const m of ['setLabel', 'setMimeTypes', 'setIncludeFolders', 'setSelectFolderEnabled',
      'setEnableDrives', 'setParent', 'setMode']) View.prototype[m] = function () { return this; };
    class Builder {
      setCallback(f) { this.callback = f; return this; }
      build() {
        return { setVisible: () => setTimeout(() => this.callback(window.__pick
          ? { action: 'picked', docs: [window.__pick] } : { action: 'cancel' })) };
      }
    }
    for (const m of ['addView', 'enableFeature', 'setAppId', 'setDeveloperKey', 'setOAuthToken',
      'setTitle']) Builder.prototype[m] = function () { return this; };
    window.google = Object.assign(window.google || {}, { picker: {
      DocsView: View, PickerBuilder: Builder, DocsViewMode: {}, Feature: {}, ViewId: {},
    } });
    callback();
  } };`;

const test2 = test.extend<{ drive: FakeDrive }>({
  drive: async ({ page }, use) => {
    const drive = new FakeDrive(page);
    await drive.start();
    await use(drive);
  },
});

const leaving = (page: Page) => page.getByRole('dialog', { name: /^Save changes to/ });
const saving = (page: Page) => page.getByRole('dialog', { name: 'Save to Google Drive' });
const status = (page: Page) => page.locator('.save-status');

async function firstStep(page: Page, label: string) {
  await newWorkbook(page);
  await page.keyboard.press('Enter');
  await typeLabel(page, label);
}
async function addStep(page: Page, after: string, label: string) {
  await node(page, after).click();
  await page.keyboard.press('Enter');
  await typeLabel(page, label);
}
async function openShared(page: Page, drive: FakeDrive, text = sample) {
  drive.files.set('shared', { name: 'Routing.flowbook', text });
  await page.goto('./');
  await drive.willPick('shared');
  await page.getByRole('button', { name: 'Open from Google Drive…' }).click();
  await expect(sheetTab(page, 'Inbound lead routing')).toBeVisible();
}

test2.describe('Google Drive', () => {
  test2('save a new workbook to a folder, then keep saving there', async ({ page, drive }) => {
    await firstStep(page, 'First');
    await page.getByRole('button', { name: 'Save to Drive' }).click();
    await drive.willPick('acme', 'Acme');
    await saving(page).getByLabel('Name').fill('Lead flow – été');
    await saving(page).getByRole('button', { name: 'Change folder…' }).click();
    await expect(saving(page).getByText('Acme')).toBeVisible();
    await expect(saving(page).getByText('Signed in as sam@example.com')).toBeVisible();
    await saving(page).getByRole('button', { name: 'Save', exact: true }).click();
    await expect(status(page)).toContainText('Saved to Drive');
    expect(drive.files.get('new-1')).toMatchObject({
      name: 'Lead flow – été.flowbook',
      folder: 'acme',
    });
    // The workbook takes the file's name, and autosave takes over.
    await expect(page.getByRole('button', { name: 'Lead flow – été' })).toBeVisible();
    await addStep(page, 'First', 'Second');
    await expect.poll(() => drive.labels('new-1'), { timeout: 8000 }).toEqual(['First', 'Second']);
    expect(drive.files.size).toBe(1);
  });

  test2('still saves when Google refuses the folder', async ({ page, drive }) => {
    drive.refusedFolder = 'locked';
    await firstStep(page, 'Kept');
    await drive.willPick('locked', 'Locked');
    await page.getByRole('button', { name: 'Save to Drive' }).click();
    await saving(page).getByRole('button', { name: 'Change folder…' }).click();
    await saving(page).getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('is in My Drive');
    expect(drive.labels('new-1')).toEqual(['Kept']);
  });

  test2('open, edit, and open again from recent files', async ({ page, drive }) => {
    await openShared(page, drive);
    await addStep(page, 'Contact created from demo form', 'From Drive');
    await expect.poll(() => drive.labels('shared'), { timeout: 8000 }).toContain('From Drive');
    await expect(status(page)).toContainText('Saved to Drive');
    await page.reload();
    await expect(page.getByText('Google Drive', { exact: false }).last()).toBeVisible();
    await page.getByRole('button', { name: 'Routing.flowbook' }).click();
    await expect(node(page, 'From Drive')).toBeVisible();
    // The account is known by now, so Google doesn't ask which one.
    expect(await drive.signIns()).toEqual([{ prompt: '', login_hint: 'sam@example.com' }]);
  });

  test2('never overwrites a teammate’s changes', async ({ page, drive }) => {
    await openShared(page, drive);
    const theirs = JSON.parse(sample);
    theirs.workbook.title = 'Teammate title';
    drive.files.get('shared')!.text = JSON.stringify(theirs);
    await addStep(page, 'Contact created from demo form', 'Mine');
    await expect(page.getByText('This file changed after you opened it')).toBeVisible({
      timeout: 8000,
    });
    expect(JSON.parse(drive.files.get('shared')!.text).workbook.title).toBe('Teammate title');
    // Nor does opening something else lose mine.
    await menu(page, 'File', 'New workbook');
    await expect(node(page, 'Mine')).toBeVisible();
    await page.getByRole('button', { name: 'Overwrite theirs' }).click();
    await expect.poll(() => drive.labels('shared')).toContain('Mine');
  });

  test2(
    'when the sign-in runs out, it waits for a click and then catches up',
    async ({ page, drive }) => {
      await openShared(page, drive);
      drive.expired = true;
      await addStep(page, 'Contact created from demo form', 'After an hour');
      const reconnect = page.getByRole('button', { name: 'Reconnect to Drive' });
      await expect(reconnect).toBeVisible({ timeout: 8000 });
      expect(await drive.signIns()).toHaveLength(1); // no window by itself
      // Leaving now asks, and Cancel keeps everything.
      await menu(page, 'File', 'New workbook');
      await expect(leaving(page)).toContainText('needs you to reconnect');
      await leaving(page).getByRole('button', { name: 'Cancel' }).click();
      drive.expired = false;
      await reconnect.click();
      await expect.poll(() => drive.labels('shared')).toContain('After an hour');
      await expect(status(page)).toContainText('Saved to Drive');
    },
  );

  test2('a file in the trash, view-only or gone says so', async ({ page, drive }) => {
    await openShared(page, drive);
    const file = drive.files.get('shared')!;
    const saveNow = () => page.keyboard.press('ControlOrMeta+s');
    file.trashed = true;
    await saveNow();
    await expect(page.getByRole('alert')).toContainText('is in Google Drive’s trash');
    file.trashed = false;
    file.readOnly = true;
    await saveNow();
    await expect(page.getByRole('alert')).toContainText('not change it');
    drive.files.delete('shared');
    await saveNow();
    await expect(page.getByRole('alert')).toContainText('can’t find this file');
  });

  test2('closing Google’s window changes nothing', async ({ page, drive }) => {
    await firstStep(page, 'Mine');
    await page.evaluate(() => Object.assign(window, { __closeSignIn: true }));
    await page.getByRole('button', { name: 'Save to Drive' }).click();
    await expect.poll(async () => (await drive.signIns()).length).toBe(1);
    await expect(saving(page)).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(await nodeLabels(page)).toEqual(['Mine']);
    // And the button works again.
    await page.evaluate(() => Object.assign(window, { __closeSignIn: false }));
    await page.getByRole('button', { name: 'Save to Drive' }).click();
    await expect(saving(page)).toBeVisible();
  });

  test2('nothing is asked of Google until someone uses Drive', async ({ page, drive }) => {
    const asked: string[] = [];
    page.on('request', (r) => {
      if (/google/.test(new URL(r.url()).host)) asked.push(r.url());
    });
    await firstStep(page, 'Private');
    expect(asked).toEqual([]);
    expect(drive.requests).toEqual([]);
  });
});

test2.describe('switching workbooks', () => {
  test2('a workbook never saved asks first, and can go to Drive', async ({ page, drive }) => {
    await firstStep(page, 'Do not lose me');
    await menu(page, 'File', 'New workbook');
    await expect(leaving(page)).toContainText('hasn’t been saved yet');
    await page.keyboard.press('Escape');
    expect(await nodeLabels(page)).toEqual(['Do not lose me']);

    await menu(page, 'File', 'New workbook');
    await leaving(page).getByRole('button', { name: 'Save to Drive' }).click();
    await saving(page).getByRole('button', { name: 'Cancel' }).click();
    await leaving(page).getByRole('button', { name: 'Save to Drive' }).click();
    await saving(page).getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Press Enter or double-click')).toBeVisible();
    expect(drive.labels('new-1')).toEqual(['Do not lose me']);
  });

  test2('from a template: saving to the computer, or not saving', async ({ page, files }) => {
    await firstStep(page, 'On this computer');
    await menu(page, 'File', 'New from a template…');
    await page.locator('dialog .template-card').first().click();
    await leaving(page).getByRole('button', { name: 'Save to computer' }).click();
    await expect(node(page, 'On this computer')).toHaveCount(0);
    const saved = await files.json(await files.lastSuggested());
    expect(saved.sheets[0].nodes[0].label).toBe('On this computer');

    // The one from the template hasn't been saved either.
    await menu(page, 'File', 'New workbook');
    await leaving(page).getByRole('button', { name: 'Don’t save' }).click();
    await expect(page.getByText('Press Enter or double-click')).toBeVisible();
  });

  test2('changes to a saved file are saved without asking', async ({ page, files }) => {
    await page.goto('./');
    await files.write('Example.flowbook', sample);
    await page.getByRole('button', { name: 'Open a file…' }).click();
    await addStep(page, 'Contact created from demo form', 'Just typed');
    // Opening the same file again shows it with those changes, not as it was a moment ago.
    await page.keyboard.press('Escape');
    await menu(page, 'File', 'Open…');
    await expect
      .poll(async () => (await files.json('Example.flowbook')).sheets[0].nodes.length)
      .toBeGreaterThan(JSON.parse(sample).sheets[0].nodes.length);
    await expect(node(page, 'Just typed')).toBeVisible();
    await expect(leaving(page)).toHaveCount(0);
    await expect(status(page)).toContainText('No changes');
  });
});
