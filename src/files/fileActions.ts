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
import { hasHome, isDirty, useEditor, whenLayoutSettled, type OpenDoc } from '../store/editorStore';
import { readDefaultBrand } from '../store/brandDefault';
import { useUi, type LeaveChoice } from '../store/uiStore';
import {
  accountEmail,
  createDriveFile,
  folderRefused,
  readDriveFile,
  saveToDriveFile,
  type DriveFile,
  type DriveFolder,
} from './driveApi';
import { driveAccount, isConnected, rememberAccount, signIn, SignInNeededError } from './driveAuth';
import { driveAvailable } from './driveConfig';
import { pickDriveWorkbook } from './drivePicker';
import {
  FileChangedError,
  forgetRecent,
  hasPermission,
  openDropped,
  openFromInput,
  openLaunched,
  openRecent,
  openWithPicker,
  readHandle,
  RecentFileUnavailableError,
  rememberRecentDrive,
  saveAs as saveAsFile,
  saveToHandle,
  supportsSaveInPlace,
  type OpenedFile,
  type RecentFile,
  type SavedFile,
} from './fileAccess';
import { deleteDraft, draftHandle, getDraft, saveDraft, type RecoveryDraft } from './recovery';
import { forgetOldVersions, forgetVersions, keepVersion, versionText } from './versions';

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

/** Do one thing at a time with files, and show what goes wrong. */
export async function run(action: () => Promise<void>) {
  if (ui().busy) return; // a second click while a file dialog is open
  ui().set({ busy: true, error: null });
  await attempt(action);
  ui().set({ busy: false });
}

/** Do something that may fail, and show it if it does. */
async function attempt(action: () => Promise<unknown>) {
  try {
    await action();
  } catch (e) {
    ui().set({ error: userMessage(e) });
    editor().note(describeError(e), 'error');
  }
}

/**
 * Before another workbook takes this one's place, keep its unsaved changes. They are saved
 * without a word when there's a file to save to and autosave is on; otherwise the person
 * chooses. False if they'd rather stay, or if the save needs them first.
 */
export async function leaveCurrent(): Promise<boolean> {
  if (!isDirty(editor().doc)) return true;
  if (ui().leaving) return false; // already asking
  if (ui().autosave && hasHome(editor().doc)) await save({ auto: true });
  while (isDirty(editor().doc)) {
    if (editor().saveState === 'conflict') {
      ui().notify('First choose what to do with your changes, at the top.');
      return false;
    }
    const choice = await new Promise<LeaveChoice>((answer) => ui().set({ leaving: { answer } }));
    ui().set({ leaving: null, error: null });
    if (choice === 'cancel') return false;
    if (choice === 'discard') return true;
    if (choice === 'save') await save();
    else if (choice === 'computer') await attempt(saveAsNow);
    else if (await connectDrive()) await attempt(saveToDriveNow);
  }
  return true;
}

/**
 * Open a workbook in place of the current one, whose unsaved changes have been let go. Their
 * recovery copy goes only now: until something else opens, they are still on screen.
 */
export async function replaceDoc(doc: OpenDoc): Promise<void> {
  const old = editor().doc;
  const gone = old && isDirty(old) ? old.file.workbook.id : null;
  editor().openDoc(doc);
  if (!old || !gone) return;
  // Changes to a file can still be had back from its earlier versions. A workbook that was
  // never saved goes altogether: that is what was chosen, and nothing would lead back to it.
  // Without a file to save back to, one that was opened or downloaded still counts as saved.
  const saved = hasHome(old) || old.diskText !== null || !!old.savedAt;
  if (saved) await rememberVersion(old.file, old.fileName, { fixed: true });
  else if (gone !== doc.file.workbook.id) await forgetVersions(gone).catch(() => undefined);
  await deleteDraft(gone);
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
  let file = parseFlowbook(opened.text);
  const wasDirty = isDirty(editor().doc);
  if (!(await leaveCurrent())) return;
  if (wasDirty && !isDirty(editor().doc)) {
    // Saving may have just changed the very file being opened.
    if (opened.handle) opened = await readHandle(opened.handle);
    else if (opened.drive) opened = await readDriveFile(opened.drive.id);
    file = parseFlowbook(opened.text);
  }
  const unsaved = await unsavedChanges(opened, file);
  await replaceDoc({
    file: unsaved?.file ?? file,
    fileName: opened.name,
    handle: opened.handle,
    drive: opened.drive,
    // What the changes were made on, so a file that has changed since isn't overwritten.
    diskText: unsaved?.draft.diskText ?? opened.text,
    savedFile: unsaved ? null : file,
  });
  ui().set({ conflict: null });
  void rememberVersion(file, opened.name, { fixed: true, text: opened.text });
  void forgetOldVersions().catch(() => undefined);
  editor().note(
    `Opened "${opened.name}" (${formatBytes(opened.size)}, ${file.sheets.length} sheets, ` +
      `modified ${new Date(opened.lastModified).toISOString()}) in ${ms(startedAt)}` +
      (opened.handle || opened.drive ? '' : ' (read-only copy: Save will download)'),
  );
}

export async function newWorkbook() {
  await run(async () => {
    if (await leaveCurrent()) await startNew();
  });
}

async function startNew() {
  const file = createWorkbook();
  const brand = readDefaultBrand();
  if (brand) file.workbook.theme = brand;
  await replaceDoc({
    file,
    fileName: suggestedFileName(file.workbook.title),
    diskText: null,
    // Until it has something in it, there is nothing to save or to warn about.
    savedFile: file,
  });
  ui().set({ error: null, conflict: null });
  editor().note('Created a new workbook');
}

/**
 * Choose a file and open it: a workbook, or a file from another app, which goes to `importFile`.
 * Returns false when the browser needs the plain file input instead of the picker.
 */
export async function openFile(importFile: (file: File) => Promise<void>): Promise<boolean> {
  if (!supportsSaveInPlace) return false;
  await run(async () => {
    const startedAt = performance.now();
    const opened = await openWithPicker();
    if (opened instanceof File) await importFile(opened);
    else if (opened) await load(opened, startedAt);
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
  await run(async () => {
    const startedAt = performance.now();
    await load(await openLaunched(handle), startedAt);
  });
}

/** Open a workbook dropped on the window. */
export async function openDroppedFile(dropped: File, handle: Promise<FileSystemHandle | null>) {
  if (!/\.(flowbook|json)$/i.test(dropped.name)) {
    ui().set({ error: `“${dropped.name}” isn’t a Flowbook workbook or an Xmind file.` });
    return;
  }
  await run(async () => {
    const startedAt = performance.now();
    const file = await handle.catch(() => null);
    const opened =
      supportsSaveInPlace && file?.kind === 'file'
        ? await openDropped(file as FileSystemFileHandle)
        : await openFromInput(dropped);
    await load(opened, startedAt);
  });
}

/** Choose a workbook in Google Drive. Must be called from a click. */
export async function openFromDrive() {
  if (ui().busy || !(await connectDrive())) return;
  let id: string | null = null;
  await attempt(async () => (id = await pickDriveWorkbook()));
  if (id) await openDriveFile(id);
}

async function openDriveFile(id: string) {
  await run(async () => {
    const startedAt = performance.now();
    const opened = await readDriveFile(id);
    await load(opened, startedAt);
    await rememberRecentDrive(opened.drive!);
  });
}

/**
 * Sign in to Google if that's needed. Must be called from a click. False if the person closed
 * Google's window or it didn't work, which is then shown.
 */
async function connectDrive(options: { chooseAccount?: boolean } = {}): Promise<boolean> {
  if (isConnected() && !options.chooseAccount) return true;
  try {
    if (!(await signIn(options))) return false;
  } catch (e) {
    ui().set({ error: userMessage(e) });
    editor().note(describeError(e), 'error');
    return false;
  }
  try {
    const email = await accountEmail();
    if (email && email !== driveAccount()) {
      rememberAccount(email);
      rememberDriveFolder(null); // it was the other account's
    }
  } catch (e) {
    editor().note(`Could not read the Google account: ${describeError(e)}`, 'warn');
  }
  editor().note('Connected to Google Drive');
  if (editor().saveState === 'signin') editor().setSaveState('idle'); // autosave carries on
  return true;
}

/** Use another Google account from now on. An open workbook stays where it is. */
export async function switchDriveAccount(): Promise<boolean> {
  const switched = await connectDrive({ chooseAccount: true });
  if (switched) ui().notify(`Google Drive now uses ${driveAccount() ?? 'the account you chose'}.`);
  return switched;
}

export async function openRecentFile(item: RecentFile) {
  if (item.drive) {
    if (!ui().busy && (await connectDrive())) await openDriveFile(item.drive.id);
    return;
  }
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

function markSaved(saved: SavedFile, text: string, file: FlowbookFile, startedAt: number) {
  const doc = editor().doc;
  if (!doc) return;
  if (saved.downloaded && hasHome(doc)) {
    // An extra copy. The workbook's own file still doesn't have these changes.
    editor().note(`Downloaded a copy, "${saved.name}"`);
    return;
  }
  editor().updateDoc({
    fileName: saved.name,
    handle: saved.handle,
    drive: saved.drive,
    diskText: saved.downloaded ? doc.diskText : text,
    // Only the version that was written counts as saved; edits made during the save stay unsaved.
    savedFile: file,
    savedAt: new Date(),
  });
  editor().setSaveState('idle');
  ui().set({ conflict: null });
  void deleteDraft(file.workbook.id);
  void rememberVersion(file, saved.name, { text });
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
  const home = doc.handle ?? doc.drive;
  if (!home) {
    if (options.auto) return;
    if (savesToDrive()) await saveToDrive();
    else await saveAs();
    return;
  }
  // Now, during the click: the browser wouldn't allow Google's window later on.
  if (doc.drive && !options.auto && !(await connectDrive())) {
    if (!isConnected() && isDirty(editor().doc)) editor().setSaveState('signin');
    return;
  }
  // What is about to be replaced can still be had back.
  const theirs = options.force && ui().conflict?.diskText;
  if (theirs) {
    try {
      await rememberVersion(parseFlowbook(theirs), home.name, { fixed: true, text: theirs });
    } catch {
      // Not a workbook any more, so there is no version to keep.
    }
  }
  // One at a time: a save that overlapped another would take its work for someone else's.
  lastSave = lastSave.then(() => saveTo(home, options));
  await lastSave;
}

const isHandle = (home: FileSystemFileHandle | DriveFile): home is FileSystemFileHandle =>
  'getFile' in home;

async function saveTo(home: FileSystemFileHandle | DriveFile, options: SaveOptions) {
  // Another workbook may open at any moment. Then this save must not touch that one: it would
  // take over this file and, at its next save, replace what's in it.
  const isOpen = () => {
    const { doc } = editor();
    return (doc?.handle ?? doc?.drive) === home;
  };
  if (!isOpen()) return;
  const retrying = editor().saveState === 'error';
  // Trying again by itself never brings back a permission prompt someone turned down.
  if (options.auto && retrying && isHandle(home)) {
    if (!(await hasPermission(home).catch(() => false))) return;
  }
  const startedAt = performance.now();
  editor().setSaveState('saving');
  try {
    await whenLayoutSettled();
    const current = editor().doc;
    if (!current || !isOpen()) return;
    const file = current.file;
    const text = toFileText(file);
    const expected = current.diskText ?? '';
    const saved = isHandle(home)
      ? await saveToHandle(home, text, expected, options.force)
      : await saveToDriveFile(home, text, expected, options.force);
    if (!isOpen()) return;
    markSaved(saved, text, file, startedAt);
    if (retrying) ui().set({ error: null }); // what went wrong is behind us
  } catch (e) {
    if (!isOpen()) {
      editor().note(
        `Save of "${home.name}" failed after it was closed: ${describeError(e)}`,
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
    if (e instanceof SignInNeededError) {
      // About an hour after signing in. The app bar offers to reconnect.
      editor().setSaveState('signin');
      editor().note('Save stopped: Google Drive needs a new sign-in', 'warn');
      return;
    }
    editor().setSaveState('error');
    editor().note(`${options.auto ? 'Autosave' : 'Save'} failed: ${describeError(e)}`, 'error');
    // Trying again won't fix a workbook that can't be saved, so say so right away.
    if (options.auto && !(e instanceof UnsavableError)) return;
    const missing = e instanceof DOMException && e.name === 'NotFoundError';
    ui().set({
      error: missing
        ? `“${home.name}” was moved, renamed or deleted after you opened it. Choose File, then Save as… to keep your work.`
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

/** Save as a new file on this computer. */
export async function saveAs() {
  if (editor().doc) await run(saveAsNow);
}

const saveAsNow = () =>
  saveAsNew('computer', (textFor, file) =>
    saveAsFile(textFor, suggestedFileName(file.workbook.title)),
  );

/** Save as a new file in Google Drive. Must be called from a click. */
export async function saveToDrive() {
  if (!editor().doc || ui().busy || !(await connectDrive())) return;
  await run(saveToDriveNow);
}

const saveToDriveNow = () =>
  saveAsNew('drive', async (textFor, file) => {
    const suggested = suggestedFileName(file.workbook.title).replace(/\.flowbook$/, '');
    const choice = await new Promise<{ name: string; folder: DriveFolder | null } | null>(
      (answer) => ui().set({ driveSave: { name: suggested, answer } }),
    );
    ui().set({ driveSave: null });
    if (!choice) return null;
    const name = `${choice.name.trim().replace(/\.flowbook$/i, '') || suggested}.flowbook`;
    const text = textFor(name);
    let saved: SavedFile;
    try {
      saved = await createDriveFile(name, text, choice.folder);
      rememberDriveFolder(choice.folder);
    } catch (e) {
      if (!choice.folder || !folderRefused(e)) throw e;
      // Better saved in the wrong place than not saved.
      saved = await createDriveFile(name, text, null);
      rememberDriveFolder(null);
      ui().set({
        error: `Google didn’t let Flowbook save in “${choice.folder.name}”, so “${name}” is in My Drive. You can move it there in Google Drive: Flowbook will keep saving to it.`,
      });
    }
    await rememberRecentDrive(saved.drive!).catch(() => undefined);
    return saved;
  });

/** Write the open workbook to a new file, which it then belongs to. */
async function saveAsNew(
  place: SavePlace,
  write: (textFor: (name: string) => string, file: FlowbookFile) => Promise<SavedFile | null>,
) {
  const doc = editor().doc;
  if (!doc) return;
  const startedAt = performance.now();
  await whenLayoutSettled();
  const current = editor().doc;
  if (current?.file.workbook.id !== doc.file.workbook.id) return; // another file was opened
  const file = current.file;
  let title: string | null = null;
  let named = file;
  let text = '';
  const saved = await write((name) => {
    title = titleFromFile(file.workbook.title, name);
    named = title ? withTitle(file, title) : file;
    return (text = toFileText(named));
  }, file);
  if (!saved) return;
  rememberPlace(place);
  const now = editor().doc;
  if (now?.file.workbook.id !== file.workbook.id) return;
  if (now.handle !== current.handle || now.drive !== current.drive) return;
  if (title) nameEverywhere(file, named, title);
  markSaved(saved, text, named, startedAt);
}

type SavePlace = 'computer' | 'drive';
const PLACE_KEY = 'flowbook.saveTo';
const FOLDER_KEY = 'flowbook.drive.folder';

/** Private browsing may refuse storage; then these are simply not remembered. */
function remember(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Not remembered.
  }
}

const rememberPlace = (place: SavePlace) => remember(PLACE_KEY, place);

/** Whether Save puts a new workbook in Google Drive: it goes where the last new one went. */
export function savesToDrive(): boolean {
  try {
    return driveAvailable && localStorage.getItem(PLACE_KEY) === 'drive';
  } catch {
    return false;
  }
}

const rememberDriveFolder = (folder: DriveFolder | null) =>
  remember(FOLDER_KEY, folder && JSON.stringify(folder));

/** The Drive folder last saved in. Null for My Drive itself. */
export function lastDriveFolder(): DriveFolder | null {
  try {
    const folder = JSON.parse(localStorage.getItem(FOLDER_KEY) ?? 'null') as DriveFolder | null;
    return folder?.id && folder.name ? { id: folder.id, name: folder.name } : null;
  } catch {
    return null;
  }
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
    void rememberVersion(doc.file, doc.fileName, { fixed: true });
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
    const text = toFileText(doc.file);
    await saveDraft(
      {
        workbookId: doc.file.workbook.id,
        title: doc.file.workbook.title || UNTITLED,
        fileName: doc.fileName,
        text,
        diskText: doc.diskText,
        hasHandle: !!doc.handle,
        drive: doc.drive,
        at: Date.now(),
      },
      doc.handle,
    );
    await rememberVersion(doc.file, doc.fileName, { text });
  } catch (e) {
    editor().note(`Could not keep a recovery copy: ${describeError(e)}`, 'warn');
  }
}

export async function recoverDraft(draft: RecoveryDraft) {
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
    if (!(await leaveCurrent())) return;
    const drive = driveAvailable ? draft.drive : undefined;
    await replaceDoc({
      file,
      fileName: draft.fileName,
      handle,
      drive,
      diskText: handle || drive ? draft.diskText : null,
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
  if (!draft.hasHandle && !draft.drive && draft.diskText === null)
    await forgetVersions(draft.workbookId).catch(() => undefined);
}

// ---------------------------------------------------------------------------
// Earlier versions

/** How much is in a workbook, to tell its versions apart. */
export const sizeOfWorkbook = (file: FlowbookFile) => ({
  sheets: file.sheets.length,
  steps: file.sheets.reduce(
    (sum, s) => sum + s.nodes.filter((n) => n.type !== 'container').length,
    0,
  ),
});

/** Keep how the workbook is now. Never in the way of the work: a failure is only noted. */
async function rememberVersion(
  file: FlowbookFile,
  fileName: string,
  { fixed = false, text }: { fixed?: boolean; text?: string } = {},
) {
  try {
    await keepVersion(file.workbook.id, text ?? toFileText(file), {
      ...sizeOfWorkbook(file),
      fileName,
      fixed,
    });
  } catch (e) {
    editor().note(`Could not keep an earlier version: ${describeError(e)}`, 'warn');
  }
}

/** Go back to an earlier version. Undo, and the list of versions, still have the one it replaces. */
export async function restoreVersion(at: number, when: string): Promise<boolean> {
  const { doc } = editor();
  if (!doc) return false;
  const id = doc.file.workbook.id;
  let restored = false;
  await attempt(async () => {
    const text = await versionText(id, at);
    if (!text) throw new Error('That version is no longer kept.');
    const file = parseFlowbook(text);
    // Read again: an edit or a save may have landed meanwhile.
    const now = editor().doc;
    if (now?.file.workbook.id !== id) return;
    await rememberVersion(now.file, now.fileName, { fixed: true });
    editor().restore(file);
    restored = true;
    ui().notify(`This is the workbook from ${when}. Undo goes back to where you were.`);
    editor().note(`Went back to the version from ${new Date(at).toISOString()}`);
  });
  return restored;
}
