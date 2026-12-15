import {
  FlowbookFormatError,
  createWorkbook,
  parseFlowbook,
  serializeFlowbook,
  suggestedFileName,
  type FlowbookFile,
} from '../format';
import { isDirty, useEditor, whenLayoutSettled, type OpenDoc } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import {
  FileChangedError,
  forgetRecent,
  openFromInput,
  openRecent,
  openWithPicker,
  saveAs as saveAsFile,
  saveToHandle,
  supportsSaveInPlace,
  type OpenedFile,
  type RecentFile,
} from './fileAccess';
import { deleteDraft, saveDraft, type RecoveryDraft } from './recovery';

/** New, open, save and recover, as used by the top bar, shortcuts and start screen. */

const editor = () => useEditor.getState();
const ui = () => useUi.getState();

export function describeError(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}

function ms(start: number): string {
  return `${Math.round(performance.now() - start)} ms`;
}

function formatBytes(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
}

/** Fill required fields a person may have cleared while typing, so the file always validates. */
export function toFileText(file: FlowbookFile): string {
  const copy = structuredClone(file);
  if (!copy.workbook.title.trim()) copy.workbook.title = 'Untitled workbook';
  for (const sheet of copy.sheets) if (!sheet.title.trim()) sheet.title = 'Untitled sheet';
  return serializeFlowbook(copy);
}

async function run(action: () => Promise<void>) {
  ui().set({ busy: true, error: null });
  try {
    await action();
  } catch (e) {
    ui().set({ error: e instanceof FlowbookFormatError ? e.message : describeError(e) });
    editor().note(describeError(e), 'error');
  } finally {
    ui().set({ busy: false });
  }
}

export function confirmDiscard(): boolean {
  const doc = editor().doc;
  if (!isDirty(doc)) return true;
  if (!window.confirm('You have unsaved changes. Discard them?')) return false;
  void deleteDraft(doc!.file.workbook.id);
  return true;
}

function load(opened: OpenedFile, startedAt: number) {
  const file = parseFlowbook(opened.text);
  editor().openDoc({
    file,
    fileName: opened.name,
    handle: opened.handle,
    diskText: opened.text,
    savedFile: file,
  });
  ui().set({ conflict: null });
  editor().note(
    `Opened "${opened.name}" (${formatBytes(opened.size)}, ${file.sheets.length} sheets, ` +
      `modified ${new Date(opened.lastModified).toISOString()}) in ${ms(startedAt)}` +
      (opened.handle ? '' : ' (read-only copy: Save will download)'),
  );
}

export function newWorkbook() {
  if (!confirmDiscard()) return;
  const file = createWorkbook();
  editor().openDoc({
    file,
    fileName: suggestedFileName(file.workbook.title),
    diskText: null,
    savedFile: null,
  });
  ui().set({ error: null, conflict: null });
  editor().note('Created a new workbook');
}

/** Returns false when the browser needs the plain file input instead of the picker. */
export async function openFile(): Promise<boolean> {
  if (!confirmDiscard()) return true;
  if (!supportsSaveInPlace) return false;
  await run(async () => {
    const startedAt = performance.now();
    const opened = await openWithPicker();
    if (opened) load(opened, startedAt);
  });
  return true;
}

export async function openInputFile(file: File) {
  await run(async () => {
    const startedAt = performance.now();
    load(await openFromInput(file), startedAt);
  });
}

export async function openRecentFile(item: RecentFile) {
  if (!confirmDiscard()) return;
  await run(async () => {
    const startedAt = performance.now();
    try {
      const opened = await openRecent(item.handle);
      if (!opened) {
        editor().note(`Permission to open "${item.name}" was not given`, 'warn');
        return;
      }
      load(opened, startedAt);
    } catch (e) {
      if (e instanceof DOMException && e.name === 'NotFoundError') {
        await forgetRecent(item.handle);
        throw new Error(
          `"${item.name}" was moved or deleted, so it was removed from recent files.`,
          { cause: e },
        );
      }
      throw e;
    }
  });
}

function markSaved(
  saved: { name: string; handle?: FileSystemFileHandle; downloaded: boolean; lastModified: number },
  text: string,
  file: FlowbookFile,
  startedAt: number,
) {
  const doc = editor().doc;
  if (!doc) return;
  editor().updateDoc({
    fileName: saved.name,
    handle: saved.handle ?? doc.handle,
    diskText: saved.downloaded ? doc.diskText : text,
    // Only the version that was written counts as saved; edits made during the save stay unsaved.
    savedFile: file,
    savedAt: new Date(),
  });
  editor().setSaveState('idle');
  ui().set({ conflict: null });
  void deleteDraft(file.workbook.id);
  editor().note(
    saved.downloaded
      ? `Downloaded "${saved.name}" (this browser can't save back to the same file)`
      : `Saved "${saved.name}" in ${ms(startedAt)} (modified ${new Date(saved.lastModified).toISOString()})`,
  );
}

export async function save(options: { force?: boolean; auto?: boolean } = {}) {
  const doc = editor().doc;
  if (!doc) return;
  if (!doc.handle) {
    if (!options.auto) await saveAs();
    return;
  }
  const handle = doc.handle;
  const startedAt = performance.now();
  editor().setSaveState('saving');
  try {
    await whenLayoutSettled();
    const current = editor().doc;
    if (current?.handle !== handle) {
      editor().setSaveState('idle'); // another file was opened while we waited
      return;
    }
    const file = current.file;
    const text = toFileText(file);
    const saved = await saveToHandle(handle, text, current.diskText ?? '', options.force);
    markSaved(saved, text, file, startedAt);
  } catch (e) {
    if (e instanceof FileChangedError) {
      editor().setSaveState('conflict');
      ui().set({ conflict: e });
      editor().note(
        `Save stopped: file content on disk changed since it was opened (disk modified ${new Date(e.diskLastModified).toISOString()})`,
        'warn',
      );
      return;
    }
    editor().setSaveState('error');
    editor().note(`${options.auto ? 'Autosave' : 'Save'} failed: ${describeError(e)}`, 'error');
    if (!options.auto) ui().set({ error: describeError(e) });
  }
}

export async function saveAs() {
  const doc = editor().doc;
  if (!doc) return;
  await run(async () => {
    const startedAt = performance.now();
    await whenLayoutSettled();
    const current = editor().doc;
    if (current?.file.workbook.id !== doc.file.workbook.id) return; // another file was opened
    const file = current.file;
    const text = toFileText(file);
    const saved = await saveAsFile(text, suggestedFileName(file.workbook.title));
    if (saved) markSaved(saved, text, file, startedAt);
  });
}

export function reloadTheirs() {
  const { conflict } = ui();
  const doc = editor().doc;
  if (!doc || !conflict) return;
  try {
    const file = parseFlowbook(conflict.diskText);
    editor().openDoc({ ...doc, file, diskText: conflict.diskText, savedFile: file });
    ui().set({ conflict: null });
    editor().note('Discarded local changes and reloaded the version on disk');
  } catch (e) {
    ui().set({ error: describeError(e) });
  }
}

// ---------------------------------------------------------------------------
// Recovery

export async function keepDraft(doc: OpenDoc) {
  try {
    await saveDraft({
      workbookId: doc.file.workbook.id,
      title: doc.file.workbook.title || 'Untitled workbook',
      fileName: doc.fileName,
      text: toFileText(doc.file),
      diskText: doc.diskText,
      handle: doc.handle,
      at: Date.now(),
    });
  } catch (e) {
    editor().note(`Could not keep a recovery copy: ${describeError(e)}`, 'warn');
  }
}

export async function recoverDraft(draft: RecoveryDraft) {
  if (!confirmDiscard()) return;
  await run(async () => {
    const file = parseFlowbook(draft.text);
    let handle = draft.handle;
    if (handle) {
      // Asked during this click, so later saves can write to the file.
      const permission = await handle
        .requestPermission({ mode: 'readwrite' })
        .catch(() => 'denied' as const);
      if (permission !== 'granted') handle = undefined;
    }
    editor().openDoc({
      file,
      fileName: draft.fileName,
      handle,
      diskText: handle ? draft.diskText : null,
      savedFile: null,
    });
    ui().set({ conflict: null });
    editor().note(
      `Recovered unsaved changes to "${draft.fileName}" from ${new Date(draft.at).toISOString()}`,
    );
  });
}

export async function discardDraft(draft: RecoveryDraft) {
  await deleteDraft(draft.workbookId);
}
