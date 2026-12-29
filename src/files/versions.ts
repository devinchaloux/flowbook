import { createStore, delMany, get, keys, set, setMany } from 'idb-keyval';

/**
 * Earlier versions of each workbook, kept in the browser's own storage so a mistake noticed
 * the next day can still be undone. One is kept about every ten minutes of work, plus the
 * moments that matter: as opened, and before anything replaces what's on screen. Nothing
 * leaves the computer, and versions made on another computer aren't here.
 */

export interface Version {
  at: number;
  /** The file it was in, when that isn't the open one: copies of a workbook share its id. */
  fileName: string;
  sheets: number;
  steps: number;
  /** Kept as it is, rather than brought up to date as the work goes on. */
  fixed: boolean;
}

interface Kept {
  list: Version[];
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** How far apart versions are while someone works. */
const APART = 10 * MINUTE;
/** How long they are kept. */
const MAX_AGE = 60 * DAY;

const store =
  typeof indexedDB !== 'undefined' ? createStore('flowbook-versions', 'versions') : undefined;
const listKey = (workbookId: string) => `list:${workbookId}`;
const textKey = (workbookId: string, at: number) => `text:${workbookId}:${at}`;

/** The versions to keep: all of the last 3 hours, then one an hour for a day, then one a day. */
export function thinned(list: Version[], now: number): Version[] {
  const seen = new Set<string>();
  return [...list]
    .sort((a, b) => b.at - a.at)
    .filter(({ at }) => {
      const age = now - at;
      if (age > MAX_AGE) return false;
      if (age < 3 * HOUR) return true;
      const slot = age < DAY ? `h${Math.floor(at / HOUR)}` : new Date(at).toDateString();
      if (seen.has(slot)) return false;
      seen.add(slot);
      return true;
    })
    .reverse();
}

/** The list, oldest first, with this version added or in place of the one still being worked on. */
export function withVersion(list: Version[], next: Version): Version[] {
  const last = list.at(-1);
  const before = list.at(-2);
  const goesOn =
    last && before && !last.fixed && last.fileName === next.fileName && next.at - before.at < APART;
  return thinned([...(goesOn ? list.slice(0, -1) : list), next], next.at);
}

let queue: Promise<unknown> = Promise.resolve();
/** One change at a time, or two could each write a list without the other's version. */
function inTurn<T>(task: () => Promise<T>): Promise<T> {
  const done = queue.then(task);
  queue = done.catch(() => undefined);
  return done;
}

export function keepVersion(
  workbookId: string,
  text: string,
  about: Omit<Version, 'at'>,
): Promise<void> {
  return inTurn(async () => {
    if (!store) return;
    const list = (await get<Kept>(listKey(workbookId), store))?.list ?? [];
    const last = list.at(-1);
    if (last && (await get<string>(textKey(workbookId, last.at), store)) === text) {
      // Already here. It may matter more now than it did.
      if (!about.fixed || last.fixed) return;
      const same = [...list.slice(0, -1), { ...last, fixed: true }];
      await set(listKey(workbookId), { list: same }, store);
      return;
    }
    const at = Math.max(Date.now(), (last?.at ?? 0) + 1);
    const next = withVersion(list, { ...about, at });
    await setMany(
      [
        [listKey(workbookId), { list: next }],
        [textKey(workbookId, at), text],
      ],
      store,
    );
    const kept = new Set(next.map((v) => v.at));
    const gone = list.filter((v) => !kept.has(v.at));
    if (gone.length)
      await delMany(
        gone.map((v) => textKey(workbookId, v.at)),
        store,
      );
  });
}

/** Newest first. */
export function listVersions(workbookId: string): Promise<Version[]> {
  return inTurn(async () => {
    if (!store) return [];
    return ((await get<Kept>(listKey(workbookId), store))?.list ?? []).slice().reverse();
  });
}

export async function versionText(workbookId: string, at: number): Promise<string | undefined> {
  return store ? get<string>(textKey(workbookId, at), store) : undefined;
}

export function forgetVersions(workbookId: string): Promise<void> {
  return inTurn(async () => {
    if (!store) return;
    const list = (await get<Kept>(listKey(workbookId), store))?.list ?? [];
    await delMany([listKey(workbookId), ...list.map((v) => textKey(workbookId, v.at))], store);
  });
}

/** Let go of the versions of workbooks nobody has worked on for as long as versions are kept. */
export function forgetOldVersions(now = Date.now()): Promise<void> {
  return inTurn(async () => {
    if (!store) return;
    const old: IDBValidKey[] = [];
    for (const key of await keys<string>(store)) {
      if (!key.startsWith('list:')) continue;
      const list = (await get<Kept>(key, store))?.list ?? [];
      if (list.some((v) => now - v.at <= MAX_AGE)) continue;
      const id = key.slice('list:'.length);
      old.push(key, ...list.map((v) => textKey(id, v.at)));
    }
    if (old.length) await delMany(old, store);
  });
}
