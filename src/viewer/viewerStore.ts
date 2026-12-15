import { useMemo } from 'react';
import { create } from 'zustand';
import type { FlowbookFile, SheetData } from '../format';
import {
  allCollapsible,
  computeVisibility,
  defaultCollapsed,
  reveal,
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

  load(file: FlowbookFile): void;
  showSheet(id: string): void;
  toggle(nodeId: string): void;
  expandAll(): void;
  collapseAll(): void;
  select(nodeId: string | null): void;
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

export const useViewer = create<ViewerState>()((set, get) => {
  const setCollapsed = (sheet: SheetData, next: Set<string>, toggled: string | null) =>
    set((s) => ({ collapsed: { ...s.collapsed, [sheet.id]: next }, toggled }));

  /** Select a step, opening branches as needed so it is on screen. */
  const showNode = (sheet: SheetData, id: string) => {
    const s = get();
    const collapsed = collapsedOf(s, sheet);
    if (!computeVisibility(sheet, collapsed).visible.has(id)) {
      setCollapsed(sheet, reveal(sheet, collapsed, id), id);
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

    load(file) {
      set({ file, sheetId: file.sheets[0]?.id ?? null, collapsed: {}, selected: null, query: '' });
    },

    showSheet(id) {
      set({ sheetId: id, selected: null, query: '', match: 0, toggled: null });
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
      if (selected && !computeVisibility(sheet, next).visible.has(selected))
        set({ selected: null });
    },

    expandAll() {
      const sheet = activeSheet(get());
      if (sheet) setCollapsed(sheet, new Set(), get().selected);
    },

    collapseAll() {
      const sheet = activeSheet(get());
      if (!sheet) return;
      setCollapsed(sheet, allCollapsible(sheet), null);
      set({ selected: null });
    },

    select(nodeId) {
      set({ selected: nodeId });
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
