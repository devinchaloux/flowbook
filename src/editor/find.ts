import { create } from 'zustand';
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
