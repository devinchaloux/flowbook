import { WORKBOOK_TYPE, type DriveFolder } from './driveApi';
import { accessToken, loadPicker } from './driveAuth';
import { GOOGLE_API_KEY, GOOGLE_APP_ID } from './driveConfig';

/**
 * Google's own window for choosing a file or a folder. Picking something in it is also what
 * lets Flowbook use it: until then, Flowbook can't see that it exists.
 */

interface View {
  setLabel(label: string): View;
  setMimeTypes(types: string): View;
  setIncludeFolders(on: boolean): View;
  setSelectFolderEnabled(on: boolean): View;
  setEnableDrives(on: boolean): View;
  setParent(id: string): View;
  setMode(mode: unknown): View;
}
interface Builder {
  addView(view: View): Builder;
  enableFeature(feature: unknown): Builder;
  setAppId(id: string): Builder;
  setDeveloperKey(key: string): Builder;
  setOAuthToken(token: string): Builder;
  setTitle(title: string): Builder;
  setCallback(callback: (picked: Picked) => void): Builder;
  build(): { setVisible(on: boolean): void };
}
interface Picked {
  action: string;
  docs?: { id: string; name: string }[];
}
interface PickerApi {
  DocsView: new (id?: unknown) => View;
  PickerBuilder: new () => Builder;
  DocsViewMode: { LIST: unknown };
  Feature: { SUPPORT_DRIVES: unknown };
  ViewId: { DOCS: unknown; FOLDERS: unknown };
}

async function pick(title: string, views: (api: PickerApi) => View[]) {
  await loadPicker();
  const api = window.google!.picker as PickerApi;
  return new Promise<{ id: string; name: string } | null>((resolve, reject) => {
    const builder = new api.PickerBuilder()
      .setTitle(title)
      .setAppId(GOOGLE_APP_ID)
      .setDeveloperKey(GOOGLE_API_KEY)
      .setOAuthToken(accessToken())
      .enableFeature(api.Feature.SUPPORT_DRIVES)
      .setCallback(({ action, docs }) => {
        if (action === 'picked') resolve(docs?.[0] ?? null);
        else if (action === 'cancel') resolve(null);
        else if (action === 'error')
          reject(new Error('Google’s file picker had a problem. Try again.'));
      });
    for (const view of views(api)) builder.addView(view.setMode(api.DocsViewMode.LIST));
    builder.build().setVisible(true);
  });
}

/** Choose a workbook. Null if the person closed the window. */
export async function pickDriveWorkbook(): Promise<string | null> {
  const picked = await pick('Open a workbook', ({ DocsView, ViewId }) => [
    new DocsView(ViewId.DOCS).setLabel('Workbooks').setMimeTypes(WORKBOOK_TYPE),
    // Not limited by type: Drive gives a workbook uploaded by hand a type of its own choosing.
    new DocsView(ViewId.DOCS).setLabel('My Drive').setIncludeFolders(true).setParent('root'),
    new DocsView(ViewId.DOCS)
      .setLabel('Shared drives')
      .setIncludeFolders(true)
      .setEnableDrives(true),
  ]);
  return picked?.id ?? null;
}

/** Choose a folder to save in. Null if the person closed the window. */
export async function pickDriveFolder(): Promise<DriveFolder | null> {
  const picked = await pick('Choose a folder', ({ DocsView, ViewId }) => [
    new DocsView(ViewId.FOLDERS)
      .setLabel('My Drive')
      .setIncludeFolders(true)
      .setSelectFolderEnabled(true)
      .setParent('root'),
    new DocsView(ViewId.FOLDERS)
      .setLabel('Shared drives')
      .setIncludeFolders(true)
      .setSelectFolderEnabled(true)
      .setEnableDrives(true),
  ]);
  return picked && { id: picked.id, name: picked.name };
}
