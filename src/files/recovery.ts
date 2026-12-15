import { createStore, del, entries, set } from 'idb-keyval';

/**
 * Crash recovery: unsaved changes are copied to the browser's own storage a moment after
 * each edit, and removed once saved. If the tab closes or crashes first, the start screen
 * offers them back. Nothing leaves the computer.
 */

export interface RecoveryDraft {
  workbookId: string;
  title: string;
  fileName: string;
  text: string;
  /** File content when last opened or saved, for the changed-file check. */
  diskText: string | null;
  handle?: FileSystemFileHandle;
  at: number;
}

const store =
  typeof indexedDB !== 'undefined' ? createStore('flowbook-recovery', 'drafts') : undefined;

export async function saveDraft(draft: RecoveryDraft): Promise<void> {
  if (store) await set(draft.workbookId, draft, store);
}

export async function deleteDraft(workbookId: string): Promise<void> {
  if (store) await del(workbookId, store);
}

export async function listDrafts(): Promise<RecoveryDraft[]> {
  if (!store) return [];
  const all = await entries<string, RecoveryDraft>(store);
  return all.map(([, d]) => d).sort((a, b) => b.at - a.at);
}
