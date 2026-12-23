import { ZodError } from 'zod';
import {
  FlowbookFormatError,
  createWorkbook,
  LIMITS,
  parseFlowbook,
  serializeFlowbook,
  suggestedFileName,
  type FlowbookFile,
} from '../format';
import { isDirty, useEditor, whenLayoutSettled, type OpenDoc } from '../store/editorStore';
import { readDefaultBrand } from '../store/brandDefault';
import { useUi } from '../store/uiStore';
import {
  FileChangedError,
  forgetRecent,
  hasPermission,
  openFromInput,
  openLaunched,
  openRecent,
  openWithPicker,
  RecentFileUnavailableError,
  saveAs as saveAsFile,
  saveToHandle,
  supportsSaveInPlace,
  type OpenedFile,
  type RecentFile,
} from './fileAccess';
import { deleteDraft, draftHandle, getDraft, saveDraft, type RecoveryDraft } from './recovery';

/** New, open, save and recover, as used by the top bar, shortcuts and start screen. */

const UNTITLED = 'Untitled workbook';

const editor = () => useEditor.getState();
const ui = () => useUi.getState();

/** Full detail, for diagnostics. */
export function describeError(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}

/** What the error banner shows: our own messages as written, anything else in full. */
export function userMessage(error: unknown): string {
  const ours =
    error instanceof FlowbookFormatError ||
    error instanceof RecentFileUnavailableError ||
    error instanceof UnsavableError ||
    (error instanceof Error && error.constructor === Error);
  return ours ? (error as Error).message : describeError(error);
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
  if (!copy.workbook.title.trim()) copy.workbook.title = UNTITLED;
  for (const sheet of copy.sheets) if (!sheet.title.trim()) sheet.title = 'Untitled sheet';
  try {
    return serializeFlowbook(copy);
  } catch (e) {
    throw new UnsavableError(copy, e);
  }
}

/** Something in the workbook can't go in a file. The message says where, so it can be fixed. */
class UnsavableError extends Error {
  constructor(file: FlowbookFile, cause: unknown) {
    const issue = cause instanceof ZodError ? cause.issues[0] : undefined;
    const [, sheetAt, kind, at] = issue?.path[0] === 'sheets' ? issue.path : [];
    const sheet = file.sheets[Number(sheetAt)];
    const step = kind === 'nodes' ? sheet?.nodes[Number(at)] : undefined;
    const where = [step && `step “${step.label.slice(0, 60)}”`, sheet && `sheet “${sheet.title}”`]
      .filter(Boolean)
      .join(' on ');
    super(
      `Flowbook can’t save this workbook because of a problem in ${where || 'its settings'}` +
        `${issue ? ` (${String(issue.path.at(-1))}: ${issue.message})` : ''}. ` +
        'Change that part, or undo your last edit, and save again.',
      { cause },
    );
    this.name = 'UnsavableError';
  }
}

async function run(action: () => Promise<void>) {
  if (ui().busy) return; // a second click while a file dialog is open
  ui().set({ busy: true, error: null });
  try {
    await action();
  } catch (e) {
    ui().set({ error: userMessage(e) });
    editor().note(describeError(e), 'error');
  } finally {
    ui().set({ busy: false });
  }
}

export function confirmDiscard(): boolean {
  const doc = editor().doc;
  return !isDirty(doc) || window.confirm('You have unsaved changes. Discard them?');
}

/**
 * Open a workbook in place of the current one, whose unsaved changes have been let go. Their
 * recovery copy goes only now: until something else opens, they are still on screen.
 */
export async function replaceDoc(doc: OpenDoc): Promise<void> {
  const old = editor().doc;
  const gone = old && isDirty(old) ? old.file.workbook.id : null;
  editor().openDoc(doc);
  if (gone) await deleteDraft(gone);
}

/** Changes to this file that were never saved, if the person wants them back. */
async function unsavedChanges(
  opened: OpenedFile,
  file: FlowbookFile,
): Promise<{ file: FlowbookFile; draft: RecoveryDraft } | null> {
  const { doc } = editor();
  // Just let go of, by opening the same file again.
  if (doc && isDirty(doc) && doc.file.workbook.id === file.workbook.id) return null;
  try {
    const draft = await getDraft(file.workbook.id);
    // Copies of a workbook share its id, so the name has to match too.
    if (!draft || draft.fileName !== opened.name || draft.text === opened.text) return null;
    const kept = parseFlowbook(draft.text);
    const at = new Date(draft.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    const yes = window.confirm(
      `“${opened.name}” has changes from ${at} that were never saved. Open it with those changes?\n\n` +
        'Cancel opens the file as it was last saved.',
    );
    return yes ? { file: kept, draft } : null;
  } catch (e) {
    editor().note(`Could not read a recovery copy: ${describeError(e)}`, 'warn');
    return null;
  }
}

async function load(opened: OpenedFile, startedAt: number) {
  const file = parseFlowbook(opened.text);
  const unsaved = await unsavedChanges(opened, file);
  await replaceDoc({
    file: unsaved?.file ?? file,
    fileName: opened.name,
    handle: opened.handle,
    // What the changes were made on, so a file that has changed since isn't overwritten.
    diskText: unsaved?.draft.diskText ?? opened.text,
    savedFile: unsaved ? null : file,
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
  const brand = readDefaultBrand();
  if (brand) file.workbook.theme = brand;
  void replaceDoc({
    file,
    fileName: suggestedFileName(file.workbook.title),
    diskText: null,
    // Until it has something in it, there is nothing to save or to warn about.
    savedFile: file,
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
    if (opened) await load(opened, startedAt);
  });
  return true;
}

export async function openInputFile(file: File) {
  await run(async () => {
    const startedAt = performance.now();
    await load(await openFromInput(file), startedAt);
  });
}

/** Open a .flowbook file double-clicked on the computer, when Flowbook is installed. */
export async function openLaunchedFile(handle: FileSystemFileHandle) {
  if (!confirmDiscard()) return;
  await run(async () => {
    const startedAt = performance.now();
    await load(await openLaunched(handle), startedAt);
  });
}

export async function openRecentFile(item: RecentFile) {
  if (!confirmDiscard()) return;
  await run(async () => {
    const startedAt = performance.now();
    try {
      const opened = await openRecent(item);
      if (!opened) {
        editor().note(`Permission to open "${item.name}" was not given`, 'warn');
        return;
      }
      await load(opened, startedAt);
    } catch (e) {
      if (e instanceof DOMException && e.name === 'NotFoundError') {
        await forgetRecent(item);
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

interface SaveOptions {
  force?: boolean;
  auto?: boolean;
}

let lastSave: Promise<void> = Promise.resolve();

export async function save(options: SaveOptions = {}) {
  const doc = editor().doc;
  if (!doc) return;
  if (!doc.handle) {
    if (!options.auto) await saveAs();
    return;
  }
  // One at a time: a save that overlapped another would take its work for someone else's.
  const { handle } = doc;
  lastSave = lastSave.then(() => saveTo(handle, options));
  await lastSave;
}

async function saveTo(handle: FileSystemFileHandle, options: SaveOptions) {
  // Another workbook may open at any moment. Then this save must not touch that one: it would
  // take over this file and, at its next save, replace what's in it.
  const isOpen = () => editor().doc?.handle === handle;
  if (!isOpen()) return;
  const retrying = editor().saveState === 'error';
  // Trying again by itself never brings back a permission prompt someone turned down.
  if (options.auto && retrying && !(await hasPermission(handle).catch(() => false))) return;
  const startedAt = performance.now();
  editor().setSaveState('saving');
  try {
    await whenLayoutSettled();
    const current = editor().doc;
    if (!current || !isOpen()) return;
    const file = current.file;
    const text = toFileText(file);
    const saved = await saveToHandle(handle, text, current.diskText ?? '', options.force);
    if (!isOpen()) return;
    markSaved(saved, text, file, startedAt);
    if (retrying) ui().set({ error: null }); // what went wrong is behind us
  } catch (e) {
    if (!isOpen()) {
      editor().note(
        `Save of "${handle.name}" failed after it was closed: ${describeError(e)}`,
        'error',
      );
      return;
    }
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
    // Trying again won't fix a workbook that can't be saved, so say so right away.
    if (options.auto && !(e instanceof UnsavableError)) return;
    const missing = e instanceof DOMException && e.name === 'NotFoundError';
    ui().set({
      error: missing
        ? `“${handle.name}” was moved, renamed or deleted after you opened it. Choose File, then Save as… to keep your work.`
        : userMessage(e),
    });
  }
}

/** A workbook nobody has named takes the name its file is saved under. Null to leave it. */
export function titleFromFile(title: string, fileName: string): string | null {
  if (title.trim() && title !== UNTITLED) return null;
  const name = fileName
    .replace(/\.(flowbook|json)$/i, '')
    .trim()
    .slice(0, LIMITS.workbookTitle);
  return name && !name.startsWith(UNTITLED) ? name : null;
}

const withTitle = (file: FlowbookFile, title: string): FlowbookFile => ({
  ...file,
  workbook: { ...file.workbook, title },
});

export async function saveAs() {
  const doc = editor().doc;
  if (!doc) return;
  await run(async () => {
    const startedAt = performance.now();
    await whenLayoutSettled();
    const current = editor().doc;
    if (current?.file.workbook.id !== doc.file.workbook.id) return; // another file was opened
    const file = current.file;
    let title: string | null = null;
    let named = file;
    let text = '';
    const saved = await saveAsFile((name) => {
      title = titleFromFile(file.workbook.title, name);
      named = title ? withTitle(file, title) : file;
      return (text = toFileText(named));
    }, suggestedFileName(file.workbook.title));
    if (!saved) return;
    const now = editor().doc;
    if (now?.file.workbook.id !== file.workbook.id || now.handle !== current.handle) return;
    if (title) nameEverywhere(file, named, title);
    markSaved(saved, text, named, startedAt);
  });
}

/** Give the open workbook its name, in its undo history too: Undo shouldn't take it back. */
function nameEverywhere(file: FlowbookFile, named: FlowbookFile, title: string) {
  const rename = (f: FlowbookFile) =>
    f === file ? named : titleFromFile(f.workbook.title, title) ? withTitle(f, title) : f;
  useEditor.setState((s) => ({
    doc: s.doc && { ...s.doc, file: rename(s.doc.file) },
    past: s.past.map(rename),
    future: s.future.map(rename),
  }));
}

export function reloadTheirs() {
  const { conflict } = ui();
  const doc = editor().doc;
  if (!doc || !conflict) return;
  try {
    const file = parseFlowbook(conflict.diskText);
    editor().openDoc({ ...doc, file, diskText: conflict.diskText, savedFile: file });
    ui().set({ conflict: null });
    void deleteDraft(file.workbook.id);
    editor().note('Discarded local changes and reloaded the version on disk');
  } catch (e) {
    ui().set({ error: userMessage(e) });
  }
}

// ---------------------------------------------------------------------------
// Recovery

export async function keepDraft(doc: OpenDoc) {
  try {
    await saveDraft(
      {
        workbookId: doc.file.workbook.id,
        title: doc.file.workbook.title || UNTITLED,
        fileName: doc.fileName,
        text: toFileText(doc.file),
        diskText: doc.diskText,
        hasHandle: !!doc.handle,
        at: Date.now(),
      },
      doc.handle,
    );
  } catch (e) {
    editor().note(`Could not keep a recovery copy: ${describeError(e)}`, 'warn');
  }
}

export async function recoverDraft(draft: RecoveryDraft) {
  if (!confirmDiscard()) return;
  await run(async () => {
    const file = parseFlowbook(draft.text);
    // The draft is recovered even if its file can't be: then Save asks where to save.
    let handle = await draftHandle(draft).catch(() => undefined);
    if (handle) {
      // Asked during this click, so later saves can write to the file.
      const permission = await handle
        .requestPermission({ mode: 'readwrite' })
        .catch(() => 'denied' as const);
      if (permission !== 'granted') handle = undefined;
    }
    await replaceDoc({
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
