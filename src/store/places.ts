/**
 * Where this person left each workbook: the sheet they were on, and what each sheet was
 * showing. Kept in the browser, not in the file, so looking around never changes a workbook.
 */

/** What a sheet's canvas was showing: the spot in its middle, so any window size works. */
export interface View {
  x: number;
  y: number;
  zoom: number;
}

interface Place {
  workbookId: string;
  sheetId?: string;
  views: Record<string, View | undefined>;
}

const KEY = 'flowbook.places';
/** Workbooks remembered, the latest first. */
const MAX_PLACES = 30;

let places: Place[] | null = null;

function isPlace(p: unknown): p is Place {
  const place = p as Place | null;
  return typeof place?.workbookId === 'string' && !!place.views && typeof place.views === 'object';
}

function read(): Place[] {
  if (places) return places;
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    places = Array.isArray(saved) ? saved.filter(isPlace) : [];
  } catch {
    places = [];
  }
  return places;
}

function change(workbookId: string, edit: (place: Place) => void) {
  const all = read();
  const place = all.find((p) => p.workbookId === workbookId) ?? { workbookId, views: {} };
  edit(place);
  places = [place, ...all.filter((p) => p !== place)].slice(0, MAX_PLACES);
  try {
    localStorage.setItem(KEY, JSON.stringify(places));
  } catch {
    // Private browsing: remembered until the tab closes.
  }
}

/** The sheet last open in this workbook. */
export const lastSheet = (workbookId: string): string | undefined =>
  read().find((p) => p.workbookId === workbookId)?.sheetId;

export const rememberSheet = (workbookId: string, sheetId: string) =>
  change(workbookId, (place) => (place.sheetId = sheetId));

export function lastView(workbookId: string, sheetId: string): View | undefined {
  const view = read().find((p) => p.workbookId === workbookId)?.views[sheetId];
  return view && [view.x, view.y, view.zoom].every(Number.isFinite) && view.zoom > 0
    ? view
    : undefined;
}

export const rememberView = (workbookId: string, sheetId: string, view: View) =>
  change(workbookId, (place) => (place.views[sheetId] = view));
