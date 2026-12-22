import type { FlowbookFile } from '../format';
import { useViewer } from './viewerStore';

/**
 * Sheets in the browser's history, so Back returns to the previous sheet instead of leaving
 * the document, and a link can open on a given sheet. The open sheet goes after the "#":
 * "#d=<diagram>&s=<sheet id>" in a view-only link, "#s=<sheet id>" in an exported file.
 */

const SHEET = 's=';

const parts = (hash: string) => hash.replace(/^#/, '').split('&').filter(Boolean);

/** The part of the hash that holds the document, without the open sheet. */
export function documentPart(hash: string): string {
  return parts(hash)
    .filter((p) => !p.startsWith(SHEET))
    .join('&');
}

export function sheetInHash(hash: string): string | undefined {
  const part = parts(hash).find((p) => p.startsWith(SHEET));
  if (!part) return undefined;
  try {
    return decodeURIComponent(part.slice(SHEET.length));
  } catch {
    return undefined; // a damaged link still opens, on its first sheet
  }
}

export function hashWithSheet(hash: string, sheetId: string): string {
  return `#${[documentPart(hash), SHEET + encodeURIComponent(sheetId)].filter(Boolean).join('&')}`;
}

/** What a history entry remembers about its sheet. */
interface Visit {
  /** The step whose link was followed from here, to return to. */
  step?: string;
  /** Where the link that led here was. */
  back?: { sheetId: string; nodeId: string };
}

const visit = () => (history.state ?? {}) as Visit;

/** Open a document on the sheet its address names, and keep the two together from then on. */
export function openWithHistory(file: FlowbookFile): () => void {
  const addressed = () => {
    const id = sheetInHash(location.hash);
    return (file.sheets.find((s) => s.id === id) ?? file.sheets[0])?.id;
  };
  useViewer.getState().load(file, addressed());

  // showSheet and followLink change the sheet; followLink then sets `back`, so wait for both.
  let queued = false;
  const record = () => {
    queued = false;
    const { sheetId, back } = useViewer.getState();
    if (!sheetId || sheetId === addressed()) return;
    try {
      if (back) history.replaceState({ ...visit(), step: back.nodeId } satisfies Visit, '');
      const next: Visit = back ? { back } : {};
      history.pushState(next, '', hashWithSheet(location.hash, sheetId));
    } catch {
      // Some embedded previews don't allow it; the viewer works without history there.
    }
  };
  const unsubscribe = useViewer.subscribe((s, before) => {
    if (s.sheetId === before.sheetId || queued) return;
    queued = true;
    queueMicrotask(record);
  });

  const onPopState = () => {
    const id = addressed();
    if (id && id !== useViewer.getState().sheetId) useViewer.getState().revisit(id, visit());
  };
  window.addEventListener('popstate', onPopState);
  return () => {
    unsubscribe();
    window.removeEventListener('popstate', onPopState);
  };
}

/** The "Back" button on a sheet opened from a step's link: the same as the browser's. */
export function goBack() {
  if (visit().back) history.back();
  else useViewer.getState().goBack();
}
