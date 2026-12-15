import { createStore, del, get, set } from 'idb-keyval';

/**
 * Saved file handles, kept apart from everything else so that listing recent files or
 * unsaved drafts never reads one. A handle is read only when the person clicks something
 * that needs it.
 *
 * Why: Chrome 153 crashed the whole browser when a file handle was read back from IndexedDB in
 * a private (incognito) window (fixed by Chrome 156). Reading handles while the page loaded
 * would have crashed Flowbook on every reload there.
 */

const store =
  typeof indexedDB !== 'undefined' ? createStore('flowbook-handles', 'handles') : undefined;

export async function putHandle(key: string, handle: FileSystemFileHandle): Promise<void> {
  if (store) await set(key, handle, store);
}

export async function deleteHandle(key: string): Promise<void> {
  if (store) await del(key, store);
}

export async function getHandle(key: string): Promise<FileSystemFileHandle | undefined> {
  return store ? get<FileSystemFileHandle>(key, store) : undefined;
}
