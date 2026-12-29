import { produce, type Draft } from 'immer';
import { create } from 'zustand';
import type { DriveFile } from '../files/driveApi';
import type { FlowbookFile, FlowNodeData, SheetData } from '../format';
import {
  changedSteps,
  collapsibleSteps,
  positionsOf,
  revealAll,
  shownSheet,
  type Branches,
  type ShownSheet,
} from '../model/branches';
import { containersFirst, growContainers, isContainer } from '../model/containers';
import { DEFAULT_SIZE, type Positions, type Size } from '../model/graph';
import { lastSheet } from './places';

/**
 * All editor state lives here. Workbook edits go through `edit`, which records undo history:
 * consecutive edits with the same `merge` key (typing one label, one drag) become one undo step.
 */

const HISTORY_LIMIT = 200;

export interface OpenDoc {
  file: FlowbookFile;
  fileName: string;
  /** The file on this computer that Save writes to. */
  handle?: FileSystemFileHandle;
  /** The file in Google Drive that Save writes to. A workbook has one or the other, or neither. */
  drive?: DriveFile;
  /** What we last read from or wrote to disk. Null for a workbook never saved. */
  diskText: string | null;
  /** The file as last saved or opened; `file !== savedFile` means unsaved changes. */
  savedFile: FlowbookFile | null;
  savedAt?: Date;
}

export interface Selection {
  nodes: string[];
  edges: string[];
}

export interface Editing {
  kind: 'node' | 'edge';
  id: string;
  /** Label before editing started, for Escape. */
  original: string;
  /** Text to start with (the key typed to begin editing), if any. */
  seed?: string;
  /** True when the node was created for this edit, so Escape removes it. */
  isNew: boolean;
  session: number;
  /**
   * The step that stays put while this label changes size: for a new step, the one it was
   * added from, so the step you clicked doesn't slide around as you type.
   */
  anchor?: string;
  /** The step this one was added to as a branch: Tab, while it is blank, adds one more there. */
  branchOf?: string;
  /** An action nobody had picked yet: what it does is read from the label as it is typed. */
  guessAction?: boolean;
  /** The step as it was, to tell whether its HubSpot fields came from its old label. */
  was?: FlowNodeData;
}

export interface LogEntry {
  at: Date;
  level: 'info' | 'warn' | 'error';
  text: string;
}

export type SaveState = 'idle' | 'saving' | 'conflict' | 'error' | 'signin';

export interface EditOptions {
  /** Edits sharing a merge key with the previous edit join its undo step. */
  merge?: string;
  /**
   * Record nothing in history (automatic layout). On its own this isn't an unsaved change:
   * a file that only moved into its Tidy places stays saved, and the positions go to disk
   * with the next real edit.
   */
  history?: false;
  /** Ask for an automatic layout afterwards (Tidy sheets only). */
  layout?: boolean;
  /** Node to keep still during that layout, usually the one being worked on. */
  anchor?: string;
  /** Leave containers' saved boxes alone (while dragging, so a step can be dragged out). */
  grow?: false;
}

interface EditorState {
  doc: OpenDoc | null;
  activeSheetId: string | null;
  selection: Selection;
  editing: Editing | null;
  past: FlowbookFile[];
  future: FlowbookFile[];
  lastMerge: string | null;
  /** Measured node sizes on the active sheet (not saved). */
  sizes: Record<string, Size | undefined>;
  layoutPending: boolean;
  /** Tidy sheets changed while another was open: they are laid out when next shown. */
  staleSheets: ReadonlySet<string>;
  /** The pending layout is only for branches opening or closing: the sheet itself is fine. */
  layoutViewOnly: boolean;
  /** The next layout puts separate flows in a row too, instead of leaving each where it is. */
  layoutAll: boolean;
  /** Collapsed branches, by sheet. Only this person's view: never saved and not undone. */
  branches: Record<string, Branches | undefined>;
  /** ELK is computing positions right now. */
  layoutRunning: boolean;
  /** Node to keep still during the next layout. */
  layoutAnchor: string | null;
  /** Fit the whole sheet in view once the next layout lands (new sheets from templates). */
  fitPending: boolean;
  /**
   * A whole diagram was just put on the sheet (a template, a pasted list). It stays hidden
   * until it is laid out and in view, so nobody watches it put itself together.
   */
  arriving: boolean;
  /** Steps to bring into view once the next layout lands (what was just pasted). */
  showPending: readonly string[] | null;
  saveState: SaveState;
  log: LogEntry[];
  /** Where "Back" returns to after following a link to another sheet. */
  sheetBack: { sheetId: string; nodeId: string } | null;

  openDoc(doc: OpenDoc): void;
  closeDoc(): void;
  updateDoc(patch: Partial<OpenDoc>): void;
  edit(recipe: (file: Draft<FlowbookFile>) => void, options?: EditOptions): void;
  editSheet(
    recipe: (sheet: Draft<SheetData>, file: Draft<FlowbookFile>) => void,
    options?: EditOptions,
  ): void;
  /** Put another version of the workbook in place of this one, as one edit that Undo takes back. */
  restore(file: FlowbookFile): void;
  undo(): void;
  redo(): void;
  setActiveSheet(id: string, back?: { sheetId: string; nodeId: string } | null): void;
  select(selection: Partial<Selection>): void;
  setEditing(editing: Editing | null): void;
  setSizes(sizes: Record<string, Size>): void;
  /**
   * Collapse exactly these steps on the active sheet. `anchor` stays still while the steps
   * around it close up or make room; `fit` shows the whole result instead.
   */
  setCollapsed(
    collapsed: ReadonlySet<string>,
    options?: { anchor?: string | null; fit?: boolean },
  ): void;
  /** Where steps are drawn while branches are collapsed; null once everything is open. */
  setPlaced(sheetId: string, placed: Positions | null): void;
  /** Lay out the other Tidy sheets again when they are next opened: their text changed size. */
  relayoutSheets(): void;
  requestLayout(
    anchor?: string | null,
    options?: { fit?: boolean; arriving?: boolean; all?: boolean },
  ): void;
  fitDone(): void;
  showSteps(ids: readonly string[] | null): void;
  layoutDone(): void;
  setLayoutRunning(running: boolean): void;
  setSaveState(state: SaveState): void;
  note(text: string, level?: LogEntry['level']): void;
}

let editSession = 0;
export const nextEditSession = () => ++editSession;

/**
 * Counts undos and redos. A layout that was running when one happened must not land: it
 * was worked out for a version of the sheet that is no longer there.
 */
let historyMoves = 0;
export const historyMoveCount = () => historyMoves;
/** The step just added by hand, until it is measured: it was placed for the usual size. */
let unmeasured: string | null = null;
/** The step last named: its final size can come after it is no longer selected. */
let named: string | null = null;
/** The count when the file was last edited. */
let editedAfter = 0;
/** The count when steps were last measured. */
let sizedAfter = 0;

function activeSheetOf(file: FlowbookFile, id: string | null): SheetData | undefined {
  return file.sheets.find((s) => s.id === id) ?? file.sheets[0];
}

/** Whether two versions of a sheet differ in what a person did, not in where Tidy put things. */
function sameWork(a: SheetData | undefined, b: SheetData): boolean {
  if (a === b) return true;
  if (!a || a.layoutMode !== b.layoutMode) return false;
  const work = (s: SheetData) =>
    JSON.stringify(
      s.layoutMode === 'freeform'
        ? s
        : { ...s, nodes: s.nodes.map((n) => ({ ...n, position: null, size: null })) },
    );
  return work(a) === work(b);
}

/** Whether two versions of a workbook hold the same work, wherever Tidy put the steps. */
export function sameWorkbook(a: FlowbookFile, b: FlowbookFile): boolean {
  const about = (f: FlowbookFile) => JSON.stringify({ ...f.workbook, updatedAt: null });
  return (
    about(a) === about(b) &&
    a.sheets.length === b.sheets.length &&
    a.sheets.every((s, i) => sameWork(s, b.sheets[i]!))
  );
}

/**
 * The sheet to show after an undo or redo: the one on screen if it changed, or else the one
 * that did, so nothing changes out of sight.
 */
function sheetToShow(
  before: FlowbookFile,
  after: FlowbookFile,
  activeId: string | null,
): SheetData | undefined {
  const active = activeSheetOf(after, activeId);
  const old = new Map(before.sheets.map((s) => [s.id, s]));
  const changed = (s: SheetData) => !sameWork(old.get(s.id), s);
  return active && changed(active) ? active : (after.sheets.find(changed) ?? active);
}

/** Keep the selection to things that still exist after undo, redo or a sheet change. */
function pruneSelection(sheet: SheetData | undefined, selection: Selection): Selection {
  if (!sheet) return { nodes: [], edges: [] };
  const nodes = new Set(sheet.nodes.map((n) => n.id));
  const edges = new Set(sheet.edges.map((e) => e.id));
  return {
    nodes: selection.nodes.filter((id) => nodes.has(id)),
    edges: selection.edges.filter((id) => edges.has(id)),
  };
}

export const useEditor = create<EditorState>()((set, get) => ({
  doc: null,
  activeSheetId: null,
  selection: { nodes: [], edges: [] },
  editing: null,
  past: [],
  future: [],
  lastMerge: null,
  sizes: {},
  layoutPending: false,
  staleSheets: new Set(),
  layoutViewOnly: false,
  layoutAll: false,
  branches: {},
  layoutRunning: false,
  layoutAnchor: null,
  fitPending: false,
  arriving: false,
  showPending: null,
  saveState: 'idle',
  log: [],
  sheetBack: null,

  openDoc(doc) {
    set({
      doc,
      // The sheet they were on last time, if it is still there.
      activeSheetId: activeSheetOf(doc.file, lastSheet(doc.file.workbook.id) ?? null)?.id ?? null,
      selection: { nodes: [], edges: [] },
      editing: null,
      past: [],
      future: [],
      lastMerge: null,
      sizes: {},
      branches: {},
      layoutPending: false,
      staleSheets: new Set(),
      saveState: 'idle',
      sheetBack: null,
    });
  },

  closeDoc() {
    set({
      doc: null,
      activeSheetId: null,
      selection: { nodes: [], edges: [] },
      editing: null,
      past: [],
      future: [],
      branches: {},
    });
  },

  updateDoc(patch) {
    const { doc } = get();
    if (doc) set({ doc: { ...doc, ...patch } });
  },

  edit(recipe, options = {}) {
    const { doc, past, lastMerge, activeSheetId } = get();
    if (!doc) return;
    const before = doc.file;
    const sizes = get().sizes;
    const after = produce(before, (draft) => {
      recipe(draft);
      // Keep containers drawn behind their steps, and their saved boxes around them.
      const sheet = draft.sheets.find((x) => x.id === activeSheetId) ?? draft.sheets[0];
      if (sheet && sheet.nodes.some(isContainer)) {
        containersFirst(sheet);
        if (options.grow !== false) growContainers(sheet, sizes);
      }
    });
    if (after === before) return;
    // Layout alone on an unchanged file: keep it saved, so opening a file never rewrites it.
    const layoutOnly = options.history === false && doc.file === doc.savedFile;
    const stamped = layoutOnly
      ? after
      : produce(after, (draft) => {
          draft.workbook.updatedAt = new Date().toISOString();
        });

    const next: Partial<EditorState> = {
      doc: { ...doc, file: stamped, ...(layoutOnly ? { savedFile: stamped } : {}) },
    };
    if (options.history !== false) {
      editedAfter = historyMoves;
      const merging = options.merge !== undefined && options.merge === lastMerge;
      if (!merging) next.past = [...past, before].slice(-HISTORY_LIMIT);
      next.future = [];
      next.lastMerge = options.merge ?? null;
    }
    if (options.layout && activeSheetOf(stamped, activeSheetId)?.layoutMode === 'tidy') {
      next.layoutPending = true;
      next.layoutViewOnly = false;
      next.layoutAnchor = options.anchor ?? null;
    }
    if (options.layout) {
      const active = activeSheetOf(stamped, activeSheetId);
      const old = new Map(before.sheets.map((s) => [s.id, s]));
      const changed = stamped.sheets.filter(
        (s) => s !== active && s.layoutMode === 'tidy' && old.has(s.id) && old.get(s.id) !== s,
      );
      if (changed.length)
        next.staleSheets = new Set([...get().staleSheets, ...changed.map((s) => s.id)]);
    }
    set(next);
  },

  editSheet(recipe, options) {
    const { activeSheetId } = get();
    get().edit((file) => {
      const sheet = file.sheets.find((s) => s.id === activeSheetId) ?? file.sheets[0];
      if (sheet) recipe(sheet, file);
    }, options);
  },

  restore(file) {
    const { doc, past, activeSheetId } = get();
    if (!doc) return;
    historyMoves++;
    const sheet = activeSheetOf(file, activeSheetId);
    const updatedAt = new Date().toISOString();
    set({
      doc: { ...doc, file: { ...file, workbook: { ...file.workbook, updatedAt } } },
      past: [...past, doc.file].slice(-HISTORY_LIMIT),
      future: [],
      lastMerge: null,
      editing: null,
      activeSheetId: sheet?.id ?? null,
      ...(sheet?.id === activeSheetId ? {} : { sizes: {}, sheetBack: null }),
      selection: { nodes: [], edges: [] },
      branches: {},
      layoutPending: sheet?.layoutMode === 'tidy',
      layoutViewOnly: false,
      layoutAnchor: null,
    });
  },

  undo() {
    const { doc, past, future, activeSheetId, selection } = get();
    const previous = past.at(-1);
    if (!doc || !previous) return;
    historyMoves++;
    const sheet = sheetToShow(doc.file, previous, activeSheetId);
    set({
      doc: { ...doc, file: previous },
      past: past.slice(0, -1),
      future: [doc.file, ...future],
      lastMerge: null,
      editing: null,
      activeSheetId: sheet?.id ?? null,
      // Steps on another sheet are measured afresh when it is drawn.
      ...(sheet?.id === activeSheetId ? {} : { sizes: {}, sheetBack: null }),
      selection: pruneSelection(sheet, selection),
      // A snapshot can be older than the layout that followed it: Tidy sheets lay out again.
      layoutPending: sheet?.layoutMode === 'tidy',
      layoutViewOnly: false,
      layoutAnchor: null,
    });
    showChanges(doc.file, selection);
  },

  redo() {
    const { doc, past, future, activeSheetId, selection } = get();
    const following = future[0];
    if (!doc || !following) return;
    historyMoves++;
    const sheet = sheetToShow(doc.file, following, activeSheetId);
    set({
      doc: { ...doc, file: following },
      past: [...past, doc.file],
      future: future.slice(1),
      lastMerge: null,
      editing: null,
      activeSheetId: sheet?.id ?? null,
      // Steps on another sheet are measured afresh when it is drawn.
      ...(sheet?.id === activeSheetId ? {} : { sizes: {}, sheetBack: null }),
      selection: pruneSelection(sheet, selection),
      layoutPending: sheet?.layoutMode === 'tidy',
      layoutViewOnly: false,
      layoutAnchor: null,
    });
    showChanges(doc.file, selection);
  },

  setActiveSheet(id, back = null) {
    if (get().activeSheetId === id) return;
    const staleSheets = new Set(get().staleSheets);
    const stale = staleSheets.delete(id);
    set({
      activeSheetId: id,
      sheetBack: back,
      selection: { nodes: [], edges: [] },
      editing: null,
      sizes: {},
      showPending: null,
      layoutPending: stale,
      layoutAll: false,
      layoutViewOnly: false,
      layoutAnchor: null,
      staleSheets,
      lastMerge: null,
    });
  },

  select(selection) {
    // A selected step is always on screen: open the branches that hide it.
    if (selection.nodes?.length) reveal(selection.nodes);
    const current = get().selection;
    set({
      selection: {
        nodes: selection.nodes ?? current.nodes,
        edges: selection.edges ?? current.edges,
      },
    });
  },

  setEditing(editing) {
    if (editing?.kind === 'node') {
      named = editing.id;
      if (editing.isNew) unmeasured = editing.id;
    }
    set({ editing, lastMerge: null });
  },

  setSizes(sizes) {
    const current = get().sizes;
    const next = { ...current };
    let grew = false;
    for (const [id, size] of Object.entries(sizes)) {
      const old = current[id];
      if (
        old &&
        (Math.abs(old.width - size.width) > 0.5 || Math.abs(old.height - size.height) > 0.5)
      )
        grew = true;
      next[id] = size;
    }
    const { doc, branches } = get();
    const sheet = doc ? activeSheetOf(doc.file, get().activeSheetId) : undefined;
    const tidy = sheet?.layoutMode === 'tidy';
    const free = sheet?.layoutMode === 'freeform';
    // An undo brings back a step's place along with its size, so it's in the middle already.
    const undone = sizedAfter !== historyMoves || (free && editedAfter !== historyMoves);
    sizedAfter = historyMoves;
    const worked = [get().editing?.id, get().selection.nodes[0], named].find(
      (id) => id && sizes[id],
    );
    const fresh = worked === unmeasured && !current[worked ?? ''] ? DEFAULT_SIZE : undefined;
    if (unmeasured && sizes[unmeasured]) unmeasured = null;
    const from = worked ? (current[worked] ?? fresh) : undefined;
    const to = worked ? sizes[worked] : undefined;
    const resized = grew || (from === fresh && !!fresh);
    if (
      sheet &&
      (tidy || free) &&
      resized &&
      from &&
      to &&
      !undone &&
      !branches[sheet.id]?.placed
    ) {
      // Being named, a step grows and shrinks around its middle, not away from its left edge.
      const down = sheet.layoutDirection === 'down';
      const dx = down ? Math.round((from.width - to.width) / 2) : 0;
      const dy = down && from !== fresh ? 0 : Math.round((from.height - to.height) / 2);
      if (dx || dy)
        get().editSheet(
          (s) => {
            const node = s.nodes.find((n) => n.id === worked);
            if (node && !isContainer(node))
              node.position = { x: node.position.x + dx, y: node.position.y + dy };
          },
          { history: false },
        );
    }
    // A node that changed size (e.g. a longer label) needs a fresh layout on Tidy sheets.
    set({ sizes: next, ...(grew && tidy ? { layoutPending: true, layoutViewOnly: false } : {}) });
  },

  setCollapsed(collapsed, { anchor = null, fit = false } = {}) {
    const sheet = getActiveSheet();
    if (!sheet) return;
    const { branches, selection, layoutPending, layoutViewOnly } = get();
    const before = shownSheet(sheet, branches[sheet.id]).sheet;
    const tidy = sheet.layoutMode === 'tidy';
    const next = { collapsed, placed: tidy ? positionsOf(before) : null };
    const after = shownSheet(sheet, next).sheet;
    // A selected step that just got hidden hands over to the one it is hidden under.
    const kept = pruneSelection(after, selection);
    const lost = selection.nodes.length > 0 && kept.nodes.length === 0;
    if (lost && anchor) kept.nodes = [anchor];
    set({
      branches: { ...branches, [sheet.id]: next },
      selection: kept,
      ...(tidy
        ? {
            layoutPending: true,
            layoutViewOnly: !layoutPending || layoutViewOnly,
            layoutAnchor: anchor,
          }
        : {}),
      ...(fit ? { fitPending: true } : {}),
    });
  },

  setPlaced(sheetId, placed) {
    const { branches } = get();
    const current = branches[sheetId];
    if (current) set({ branches: { ...branches, [sheetId]: { ...current, placed } } });
  },

  relayoutSheets() {
    const { doc, activeSheetId } = get();
    const others = doc?.file.sheets.filter(
      (s) => s.id !== activeSheetId && s.layoutMode === 'tidy',
    );
    set({ staleSheets: new Set(others?.map((s) => s.id)) });
  },

  requestLayout(anchor = null, options = {}) {
    set({
      layoutPending: true,
      layoutViewOnly: false,
      layoutAnchor: anchor,
      ...(options.fit ? { fitPending: true } : {}),
      ...(options.arriving ? { arriving: true } : {}),
      ...(options.arriving || options.all ? { layoutAll: true } : {}),
    });
  },

  fitDone() {
    set({ fitPending: false, arriving: false });
  },

  showSteps(showPending) {
    set({ showPending });
  },

  layoutDone() {
    set({ layoutPending: false, layoutViewOnly: false, layoutAll: false });
  },

  setLayoutRunning(layoutRunning) {
    set({ layoutRunning });
  },

  setSaveState(saveState) {
    set({ saveState });
  },

  note(text, level = 'info') {
    set({ log: [...get().log, { at: new Date(), level, text }].slice(-500) });
  },
}));

/** The sheet shown in the editor. */
export function useActiveSheet(): SheetData | undefined {
  return useEditor((s) => (s.doc ? activeSheetOf(s.doc.file, s.activeSheetId) : undefined));
}

export function getActiveSheet(): SheetData | undefined {
  const { doc, activeSheetId } = useEditor.getState();
  return doc ? activeSheetOf(doc.file, activeSheetId) : undefined;
}

let lastShown: { sheet: SheetData; branches: Branches | undefined; shown: ShownSheet } | null =
  null;

/** The sheet as drawn, worked out once for everything that asks. */
function shownOf(sheet: SheetData, branches: Branches | undefined): ShownSheet {
  if (lastShown?.sheet !== sheet || lastShown.branches !== branches)
    lastShown = { sheet, branches, shown: shownSheet(sheet, branches) };
  return lastShown.shown;
}

/** The active sheet as the editor draws it, without the steps in collapsed branches. */
export function useShownSheet(sheet: SheetData): ShownSheet;
export function useShownSheet(sheet: SheetData | undefined): ShownSheet | undefined;
export function useShownSheet(sheet: SheetData | undefined): ShownSheet | undefined {
  const branches = useEditor((s) => (sheet ? s.branches[sheet.id] : undefined));
  return sheet && shownOf(sheet, branches);
}

export function getShownSheet(): ShownSheet | undefined {
  const sheet = getActiveSheet();
  return sheet && shownOf(sheet, useEditor.getState().branches[sheet.id]);
}

/** The steps collapsed on the active sheet, leaving out any with nothing to hide by now. */
export function getCollapsed(): ReadonlySet<string> {
  const sheet = getActiveSheet();
  const collapsed = sheet && useEditor.getState().branches[sheet.id]?.collapsed;
  if (!collapsed?.size) return new Set();
  const can = collapsibleSteps(sheet!);
  return new Set([...collapsed].filter((id) => can.has(id)));
}

/** Open the branches that hide any of these steps. */
function reveal(ids: string[]) {
  const shown = getShownSheet();
  if (!shown?.partial) return;
  const sheet = getActiveSheet()!;
  const visible = new Set(shown.sheet.nodes.map((n) => n.id));
  const hidden = ids.filter((id) => !visible.has(id) && sheet.nodes.some((n) => n.id === id));
  if (!hidden.length) return;
  useEditor.getState().setCollapsed(revealAll(sheet, getCollapsed(), hidden));
}

/**
 * After an undo or redo: open the branches where something changed, so it can be seen, and
 * keep a step selected, so Enter goes on from there instead of starting a loose step.
 */
function showChanges(before: FlowbookFile, selected: Selection) {
  const sheet = getActiveSheet();
  const old = before.sheets.find((s) => s.id === sheet?.id);
  if (!sheet || !old) return;
  if (getShownSheet()?.partial) reveal(changedSteps(old, sheet));
  const had = new Set(old.nodes.map((n) => n.id));
  const { nodes, edges } = useEditor.getState().selection;
  const back = sheet.nodes.filter((n) => !had.has(n.id) && !isContainer(n));
  let next: string | undefined;
  if (back.length === 1) next = back[0]!.id;
  else if (nodes.length + edges.length === 0) {
    // What was selected is gone: the step it came after. Or the last one that came back.
    const has = new Set(sheet.nodes.map((n) => n.id));
    next =
      old.edges.find((e) => selected.nodes.includes(e.target) && has.has(e.source))?.source ??
      back.at(-1)?.id;
  }
  if (next) useEditor.getState().select({ nodes: [next], edges: [] });
}

export function isDirty(doc: OpenDoc | null): boolean {
  return !!doc && doc.file !== doc.savedFile;
}

/** Whether the workbook has a file that Save, and autosave, can write to. */
export function hasHome(doc: OpenDoc | null): boolean {
  return !!(doc?.handle ?? doc?.drive);
}

/**
 * Resolves once no automatic layout is waiting or running, so a save captures the positions
 * the user is looking at instead of going stale a moment later. Gives up after `timeoutMs`.
 */
export function whenLayoutSettled(timeoutMs = 3000): Promise<void> {
  const settled = (s: EditorState) => !s.layoutPending && !s.layoutRunning;
  if (settled(useEditor.getState())) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      unsubscribe();
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    const unsubscribe = useEditor.subscribe((s) => settled(s) && done());
  });
}
