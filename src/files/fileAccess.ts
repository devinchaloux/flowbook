import { createStore, del, get, set } from 'idb-keyval';
import { FILE_EXTENSION } from '../format';
import type { DriveFile } from './driveApi';
import { deleteHandle, getHandle, putHandle } from './handleStore';

/**
 * Opening and saving .flowbook files.
 *
 * In Chrome and Edge we use the File System Access API, which lets us write back to the
 * same file the user opened (for example inside the Box Drive folder). Other browsers fall
 * back to a normal file upload to open and a download to save.
 */

export const supportsSaveInPlace =
  typeof window !== 'undefined' && 'showOpenFilePicker' in window && 'showSaveFilePicker' in window;

const pickerTypes: FilePickerAcceptType[] = [
  { description: 'Flowbook workbook', accept: { 'application/json': [FILE_EXTENSION] } },
];

/** Files from other apps that can be opened as a new workbook. */
export const IMPORT_EXTENSION = '.xmind';

const openTypes: FilePickerAcceptType[] = [
  {
    description: 'Flowbook workbook or Xmind file',
    accept: {
      'application/json': [FILE_EXTENSION],
      'application/vnd.xmind.workbook': [IMPORT_EXTENSION],
    },
  },
];

export interface OpenedFile {
  name: string;
  text: string;
  size: number;
  lastModified: number;
  /** Present only when the browser can save back to this file. */
  handle?: FileSystemFileHandle;
  /** Present when the file is in Google Drive. */
  drive?: DriveFile;
}

export interface SavedFile {
  name: string;
  lastModified: number;
  handle?: FileSystemFileHandle;
  drive?: DriveFile;
  /** True when the browser could only download a copy. */
  downloaded: boolean;
}

/** Thrown when the file on disk has different content from what we last read or wrote. */
export class FileChangedError extends Error {
  constructor(
    public readonly diskText: string,
    public readonly diskLastModified: number,
  ) {
    super('The file was changed by someone else after you opened it.');
    this.name = 'FileChangedError';
  }
}

export function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/** Read a file we already have. */
export async function readHandle(handle: FileSystemFileHandle): Promise<OpenedFile> {
  const file = await handle.getFile();
  return {
    name: file.name,
    text: await file.text(),
    size: file.size,
    lastModified: file.lastModified,
    handle,
  };
}

/**
 * Show the open dialog. Returns null if the user cancels. A file from another app comes back as
 * it is: it is only read, never saved back or added to recent files.
 */
export async function openWithPicker(): Promise<OpenedFile | File | null> {
  try {
    const [handle] = await window.showOpenFilePicker({ types: openTypes, multiple: false });
    if (!handle) return null;
    if (handle.name.toLowerCase().endsWith(IMPORT_EXTENSION)) return await handle.getFile();
    // Ask to edit the file now, while the person is clicking, so autosave can write later.
    try {
      await handle.requestPermission({ mode: 'readwrite' });
    } catch {
      // Not fatal: the first manual Save will ask again.
    }
    const opened = await readHandle(handle);
    await rememberRecent(handle);
    return opened;
  } catch (error) {
    if (isAbort(error)) return null;
    throw error;
  }
}

/**
 * Read a team template. It is only read, never saved back or added to recent files, and the
 * picker reopens in the folder last used for templates.
 */
export async function pickTemplateFile(): Promise<OpenedFile | null> {
  try {
    const [handle] = await window.showOpenFilePicker({
      types: pickerTypes,
      multiple: false,
      id: 'flowbook-templates',
    });
    if (!handle) return null;
    return await openFromInput(await handle.getFile());
  } catch (error) {
    if (isAbort(error)) return null;
    throw error;
  }
}

/** Fallback for browsers without save-in-place: read a file chosen with <input type="file">. */
export async function openFromInput(file: File): Promise<OpenedFile> {
  return {
    name: file.name,
    text: await file.text(),
    size: file.size,
    lastModified: file.lastModified,
  };
}

const readWrite: FileSystemHandlePermissionDescriptor = { mode: 'readwrite' };

/** Whether Flowbook may write to a file already, without asking. */
export async function hasPermission(handle: FileSystemFileHandle): Promise<boolean> {
  return (await handle.queryPermission(readWrite)) === 'granted';
}

/** Ask for read/write permission on a remembered file. Must be called from a click. */
export async function ensurePermission(handle: FileSystemFileHandle): Promise<boolean> {
  if (await hasPermission(handle)) return true;
  return (await handle.requestPermission(readWrite)) === 'granted';
}

/**
 * Save to the file we opened. `expectedText` is what we last read from or wrote to disk.
 * If the file's content changed since then, throws FileChangedError unless `force` is set.
 * A changed timestamp alone (Box Drive syncing, for example) is not treated as a conflict.
 */
export async function saveToHandle(
  handle: FileSystemFileHandle,
  text: string,
  expectedText: string,
  force = false,
): Promise<SavedFile> {
  if (!(await ensurePermission(handle))) {
    throw new Error('Flowbook was not given permission to save this file.');
  }
  if (!force) {
    const onDisk = await handle.getFile();
    const diskText = await onDisk.text();
    if (diskText !== expectedText) {
      throw new FileChangedError(diskText, onDisk.lastModified);
    }
  }
  const writable = await handle.createWritable();
  await writable.write(text);
  await writable.close();
  const after = await handle.getFile();
  return { name: after.name, lastModified: after.lastModified, handle, downloaded: false };
}

/**
 * Show the Save As dialog (or download a copy). Returns null if the user cancels. The text is
 * asked for once the file's name is known.
 */
export async function saveAs(
  textFor: (fileName: string) => string,
  suggestedName: string,
): Promise<SavedFile | null> {
  if (!supportsSaveInPlace) {
    downloadText(textFor(suggestedName), suggestedName);
    return { name: suggestedName, lastModified: Date.now(), downloaded: true };
  }
  try {
    const handle = await window.showSaveFilePicker({ suggestedName, types: pickerTypes });
    const saved = await saveToHandle(handle, textFor(handle.name), '', true);
    await rememberRecent(handle);
    return saved;
  } catch (error) {
    if (isAbort(error)) return null;
    throw error;
  }
}

/**
 * Save a deliverable (an HTML export, later PDFs) wherever the person chooses. Unlike Save As,
 * it doesn't become the open file or a recent file. Browsers without the picker download it.
 */
export async function saveExport(
  data: string | Blob,
  suggestedName: string,
  type: { description: string; mime: `${string}/${string}`; extension: `.${string}` },
): Promise<{ name: string; downloaded: boolean } | null> {
  if (!supportsSaveInPlace) {
    downloadText(data, suggestedName, type.mime);
    return { name: suggestedName, downloaded: true };
  }
  try {
    const handle = await window.showSaveFilePicker({
      suggestedName,
      types: [{ description: type.description, accept: { [type.mime]: [type.extension] } }],
    });
    const writable = await handle.createWritable();
    await writable.write(data);
    await writable.close();
    return { name: handle.name, downloaded: false };
  } catch (error) {
    if (isAbort(error)) return null;
    throw error;
  }
}

export function downloadText(
  data: string | Blob,
  fileName: string,
  mime = 'application/json',
): void {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------------------------------------------------------------------------
// Recent files. The list holds names only; each file's handle is kept in the handle store and
// read only when the person clicks it. Reopening needs one permission click per session.

export interface RecentFile {
  id: string;
  name: string;
  openedAt: number;
  /** Set when it's in Google Drive. Then there is no handle. */
  drive?: DriveFile;
}

/** Thrown when a recent file can't be reopened; the message says why and what to do. */
export class RecentFileUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RecentFileUnavailableError';
  }
}

const recentStore =
  typeof indexedDB !== 'undefined' ? createStore('flowbook', 'recent') : undefined;
const RECENT_KEY = 'list';
const MAX_RECENT = 8;
const handleKey = (id: string) => `recent:${id}`;

// Before Phase 1 the list stored handles inline under "files". Drop it without reading it.
if (recentStore) void del('files', recentStore).catch(() => undefined);

export async function listRecent(): Promise<RecentFile[]> {
  if (!recentStore) return [];
  return (await get<RecentFile[]>(RECENT_KEY, recentStore)) ?? [];
}

async function rememberRecent(handle: FileSystemFileHandle): Promise<void> {
  if (!recentStore) return;
  const existing = await listRecent();
  // Files in different folders can share a name, so compare the handles themselves.
  let id: string | undefined;
  for (const item of existing.filter((i) => !i.drive && i.name === handle.name)) {
    const saved = await getHandle(handleKey(item.id));
    if (saved && (await saved.isSameEntry(handle))) {
      id = item.id;
      break;
    }
  }
  id ??= crypto.randomUUID();
  await putHandle(handleKey(id), handle);
  await putFirst({ id, name: handle.name, openedAt: Date.now() });
}

export async function rememberRecentDrive(drive: DriveFile): Promise<void> {
  await putFirst({ id: `drive:${drive.id}`, name: drive.name, openedAt: Date.now(), drive });
}

async function putFirst(item: RecentFile): Promise<void> {
  if (!recentStore) return;
  const next = [item, ...(await listRecent()).filter((i) => i.id !== item.id)];
  for (const dropped of next.slice(MAX_RECENT)) await deleteHandle(handleKey(dropped.id));
  await set(RECENT_KEY, next.slice(0, MAX_RECENT), recentStore);
}

export async function forgetRecent(item: RecentFile): Promise<void> {
  if (!recentStore) return;
  const kept = (await listRecent()).filter((i) => i.id !== item.id);
  await set(RECENT_KEY, kept, recentStore);
  await deleteHandle(handleKey(item.id));
}

/** A file the computer opened with the installed app (double-click, or Open with). */
export async function openLaunched(handle: FileSystemFileHandle): Promise<OpenedFile> {
  const opened = await readHandle(handle);
  await rememberRecent(handle);
  return opened;
}

/**
 * A file dropped on the window. Chrome and Edge hand over the file itself, so Save can write
 * back to it. The permission is asked now, while the drop still counts as the person's action.
 */
export async function openDropped(handle: FileSystemFileHandle): Promise<OpenedFile> {
  await handle.requestPermission({ mode: 'readwrite' }).catch(() => undefined);
  return openLaunched(handle);
}

/** Reopen a recent file. Null if permission was refused. Must be called from a click. */
export async function openRecent(item: RecentFile): Promise<OpenedFile | null> {
  const handle = await getHandle(handleKey(item.id));
  if (!handle) {
    await forgetRecent(item);
    throw new RecentFileUnavailableError(
      `"${item.name}" is no longer remembered, so it was removed from recent files. Use Open… to find it.`,
    );
  }
  if (!(await ensurePermission(handle))) return null;
  const opened = await readHandle(handle);
  await rememberRecent(handle);
  return opened;
}
