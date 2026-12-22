import { useMemo } from 'react';
import { create } from 'zustand';
import type { FlowbookFile, SheetData } from '../format';
import {
  allCollapsible,
  defaultCollapsed,
  isShown,
  revealStep,
  searchSheet,
} from '../model/visibility';

/** State of the read-only viewer. Nothing here is ever saved: closing the page resets it. */
interface ViewerState {
  file: FlowbookFile | null;
  sheetId: string | null;
  /** Collapsed steps, per sheet. */
  collapsed: Record<string, Set<string>>;
  /** The step whose branch was last opened or closed, kept still by the layout. */
  toggled: string | null;
  selected: string | null;
  query: string;
  match: number;
  /** Bumped to ask the canvas to center on the selected step. */
  focusTick: number;
  /** Bumped to ask the canvas to fit the whole sheet in view, once laid out. */
  fitTick: number;
  /** The color legend, once the reader has shown or hidden it. */
  legend: boolean | null;
  /** The reader has opened a step or moved around, so the hint about it can go. */
  hinted: boolean;
  /** Where "Back" returns to after following a link to another sheet. */
  back: { sheetId: string; nodeId: string } | null;

  /** Open a document, on the given sheet if it has it, else on its first. */
  load(file: FlowbookFile, sheetId?: string): void;
  showSheet(id: string): void;
  /** Follow a step's link to another sheet. */
  followLink(nodeId: string): void;
  goBack(): void;
  /** Go to a sheet, or to a step on it, opening branches as needed. */
  goTo(sheetId: string, nodeId?: string): void;
  /** Return to a sheet as the browser's Back or Forward left it. */
  revisit(sheetId: string, visit: { step?: string; back?: ViewerState['back'] }): void;
  toggle(nodeId: string): void;
  expandAll(): void;
  collapseAll(): void;
  select(nodeId: string | null): void;
  showLegend(show: boolean): void;
  setQuery(query: string): void;
  nextMatch(step?: 1 | -1): void;
}

export function activeSheet(s: Pick<ViewerState, 'file' | 'sheetId'>): SheetData | undefined {
  return s.file?.sheets.find((x) => x.id === s.sheetId) ?? s.file?.sheets[0];
}

function collapsedOf(s: ViewerState, sheet: SheetData): Set<string> {
  return s.collapsed[sheet.id] ?? defaultCollapsed(sheet);
}

export function useCollapsed(sheet: SheetData): Set<string> {
  const stored = useViewer((s) => s.collapsed[sheet.id]);
  return useMemo(() => stored ?? defaultCollapsed(sheet), [stored, sheet]);
}

/** Phones have no room for the legend beside a diagram. Matches viewer.css. */
const PHONE = '(max-width: 700px)';

/**
 * Whether the legend is open. It covers part of the diagram, and steps already say their type,
 * so it starts open only where the author gave colors a meaning of their own.
 */
export function useLegendOpen(sheet: SheetData): boolean {
  const chosen = useViewer((s) => s.legend);
  if (chosen !== null) return chosen;
  return Object.values(sheet.legend?.labels ?? {}).some(Boolean) && !matchMedia(PHONE).matches;
}

export const useViewer = create<ViewerState>()((set, get) => {
  const setCollapsed = (sheet: SheetData, next: Set<string>, toggled: string | null) =>
    set((s) => ({ collapsed: { ...s.collapsed, [sheet.id]: next }, toggled }));

  /** Select a step, opening branches as needed so it is on screen. */
  const showNode = (sheet: SheetData, id: string) => {
    const s = get();
    const collapsed = collapsedOf(s, sheet);
    if (!isShown(sheet, collapsed, id)) {
      setCollapsed(sheet, revealStep(sheet, collapsed, id), id);
    }
    set((x) => ({ selected: id, focusTick: x.focusTick + 1 }));
  };

  return {
    file: null,
    sheetId: null,
    collapsed: {},
    toggled: null,
    selected: null,
    query: '',
    match: 0,
    focusTick: 0,
    fitTick: 0,
    legend: null,
    hinted: false,
    back: null,

    load(file, sheetId) {
      set({
        file,
        sheetId: (file.sheets.find((s) => s.id === sheetId) ?? file.sheets[0])?.id ?? null,
        collapsed: {},
        selected: null,
        query: '',
        back: null,
      });
    },

    showSheet(id) {
      set({ sheetId: id, selected: null, query: '', match: 0, toggled: null, back: null });
    },

    followLink(nodeId) {
      const from = activeSheet(get());
      const target = from?.nodes.find((n) => n.id === nodeId)?.linkToSheetId;
      if (!from || !get().file?.sheets.some((s) => s.id === target)) return;
      get().showSheet(target!);
      set({ back: { sheetId: from.id, nodeId } });
    },

    goBack() {
      const { back, file } = get();
      const sheet = back && file?.sheets.find((s) => s.id === back.sheetId);
      if (!back || !sheet) return;
      get().showSheet(sheet.id);
      showNode(sheet, back.nodeId);
    },

    goTo(sheetId, nodeId) {
      const sheet = get().file?.sheets.find((s) => s.id === sheetId);
      if (!sheet) return;
      if (activeSheet(get())?.id !== sheetId) get().showSheet(sheetId);
      if (nodeId) showNode(sheet, nodeId);
    },

    revisit(sheetId, { step, back }) {
      const sheet = get().file?.sheets.find((s) => s.id === sheetId);
      if (!sheet) return;
      get().showSheet(sheetId);
      if (back) set({ back });
      if (step && sheet.nodes.some((n) => n.id === step)) showNode(sheet, step);
    },

    toggle(nodeId) {
      const sheet = activeSheet(get());
      if (!sheet) return;
      const next = new Set(collapsedOf(get(), sheet));
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      setCollapsed(sheet, next, nodeId);
      // A selected step that just got hidden is no longer selected.
      const { selected } = get();
      if (selected && !isShown(sheet, next, selected)) set({ selected: null });
    },

    expandAll() {
      const sheet = activeSheet(get());
      if (sheet) setCollapsed(sheet, new Set(), get().selected);
      set((s) => ({ fitTick: s.fitTick + 1 }));
    },

    collapseAll() {
      const sheet = activeSheet(get());
      if (!sheet) return;
      setCollapsed(sheet, allCollapsible(sheet), null);
      // What's left may be off screen, so bring it into view.
      set((s) => ({ selected: null, fitTick: s.fitTick + 1 }));
    },

    select(nodeId) {
      set({ selected: nodeId, ...(nodeId ? { hinted: true } : {}) });
    },

    showLegend(legend) {
      set({ legend });
    },

    setQuery(query) {
      set({ query, match: 0 });
      const sheet = activeSheet(get());
      const first = sheet && searchSheet(sheet, query)[0];
      if (sheet && first) showNode(sheet, first);
    },

    nextMatch(step = 1) {
      const sheet = activeSheet(get());
      if (!sheet) return;
      const matches = searchSheet(sheet, get().query);
      if (!matches.length) return;
      const match = (get().match + step + matches.length) % matches.length;
      set({ match });
      showNode(sheet, matches[match]!);
    },
  };
});
