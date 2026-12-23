import { createStore, del, entries, get, set } from 'idb-keyval';
import type { DriveFile } from './driveApi';
import { deleteHandle, getHandle, putHandle } from './handleStore';

/**
 * Crash recovery: unsaved changes are copied to the browser's own storage a moment after
 * each edit, and removed once saved. If the tab closes or crashes first, the start screen
 * offers them back. Nothing leaves the computer.
 *
 * The file handle, if any, lives in the handle store, so listing drafts never reads one.
 */

export interface RecoveryDraft {
  workbookId: string;
  title: string;
  fileName: string;
  text: string;
  /** File content when last opened or saved, for the changed-file check. */
  diskText: string | null;
  /** Whether the draft belongs to a file Flowbook can save back to. */
  hasHandle: boolean;
  /** Where the workbook is in Google Drive, if it is. */
  drive?: DriveFile;
  at: number;
}

const store =
  typeof indexedDB !== 'undefined' ? createStore('flowbook-recovery', 'drafts') : undefined;
const handleKey = (workbookId: string) => `draft:${workbookId}`;

export async function saveDraft(
  draft: RecoveryDraft,
  handle?: FileSystemFileHandle,
): Promise<void> {
  if (!store) return;
  if (handle) await putHandle(handleKey(draft.workbookId), handle);
  await set(draft.workbookId, draft, store);
}

export async function deleteDraft(workbookId: string): Promise<void> {
  if (!store) return;
  await del(workbookId, store);
  await deleteHandle(handleKey(workbookId));
}

export async function getDraft(workbookId: string): Promise<RecoveryDraft | undefined> {
  return store ? get<RecoveryDraft>(workbookId, store) : undefined;
}

export async function listDrafts(): Promise<RecoveryDraft[]> {
  if (!store) return [];
  const all = await entries<string, RecoveryDraft>(store);
  return all.map(([, d]) => d).sort((a, b) => b.at - a.at);
}

/** The file a draft came from. Undefined if there is none or it can't be read. */
export async function draftHandle(draft: RecoveryDraft): Promise<FileSystemFileHandle | undefined> {
  return draft.hasHandle ? getHandle(handleKey(draft.workbookId)) : undefined;
}
