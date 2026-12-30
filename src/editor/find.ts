import { create } from 'zustand';
import type { SheetData } from '../format';
import { canReplaceIn } from '../model/replace';
import { searchSheet } from '../model/visibility';
import { getActiveSheet, useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';

/** A step the search found. */
export interface Match {
  sheetId: string;
  nodeId: string;
}

/** The steps that were selected when the find bar opened. */
export interface FindScope {
  sheetId: string;
  nodes: ReadonlySet<string>;
}

interface FindState {
  query: string;
  replacement: string;
  /** The sheet the search started on: its matches come first. */
  from: string | null;
  /** The match being shown. */
  current: Match | null;
  scope: FindScope | null;
  /** Replace only within `scope`, e.g. in the copy of a workflow that was just pasted. */
  scoped: boolean;
}

const closed: FindState = {
  query: '',
  replacement: '',
  from: null,
  current: null,
  scope: null,
  scoped: true,
};

/** Outside the bar, which is drawn afresh with each sheet: a search goes on across sheets. */
export const useFind = create<FindState>()(() => closed);

/** Every match: those on the sheet the search started on, then the others in tab order. */
export function matchesIn(
  sheets: SheetData[],
  query: string,
  from: string | null,
  { replacing, scope }: { replacing: boolean; scope: FindScope | null },
): Match[] {
  const first = sheets.find((s) => s.id === from) ?? sheets[0];
  const ordered = first ? [first, ...sheets.filter((s) => s !== first)] : sheets;
  return ordered
    .filter((sheet) => !scope || sheet.id === scope.sheetId)
    .flatMap((sheet) =>
      searchSheet(sheet, query, replacing ? canReplaceIn : undefined)
        .filter((id) => !scope || scope.nodes.has(id))
        .map((nodeId) => ({ sheetId: sheet.id, nodeId })),
    );
}

/** Go to a match: its sheet, then the step itself, selected and in view. */
export function showMatch(match: Match) {
  useFind.setState({ current: match });
  const store = useEditor.getState();
  if (store.activeSheetId !== match.sheetId) store.setActiveSheet(match.sheetId);
  useEditor.getState().select({ nodes: [match.nodeId], edges: [] });
}

/** Several selected steps, counting what is in a selected group. */
function selectedSteps(): FindScope | null {
  const sheet = getActiveSheet();
  if (!sheet) return null;
  const nodes = new Set(useEditor.getState().selection.nodes);
  for (const n of sheet.nodes) if (n.parentId && nodes.has(n.parentId)) nodes.add(n.id);
  return nodes.size > 1 ? { sheetId: sheet.id, nodes } : null;
}

/** Open the find bar, or its row for replacing. Replacing starts with the selected steps. */
export function openFind({ replace = false } = {}) {
  const scope = selectedSteps();
  if (scope || !useUi.getState().findOpen) useFind.setState({ scope, scoped: true });
  useUi.getState().set({ findOpen: true, ...(replace ? { replaceOpen: true } : {}) });
}

export function closeFind() {
  useFind.setState(closed);
  useUi.getState().set({ findOpen: false, replaceOpen: false });
}

/** Open the find bar with this already typed, on its first match. */
export function findText(query: string) {
  const { doc, activeSheetId } = useEditor.getState();
  const from = getActiveSheet()?.id ?? activeSheetId;
  closeFind();
  openFind();
  useFind.setState({ query, from });
  const [first] = matchesIn(doc?.file.sheets ?? [], query, from, { replacing: false, scope: null });
  if (first) showMatch(first);
}
