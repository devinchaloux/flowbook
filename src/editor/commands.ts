import type { NodeType, SheetData } from '../format';
import { alignNodes, distributeNodes, type AlignMode, type DistributeAxis } from '../model/align';
import { copyFragment, parseFragment, pasteFragment, serializeFragment } from '../model/clipboard';
import {
  addChild,
  addDecisionBranches,
  addSibling,
  childrenOf,
  connect,
  deleteElements,
  findNode,
  isDecision,
  makeNode,
  parentsOf,
  DEFAULT_SIZE,
} from '../model/graph';
import { nearestInDirection, type Direction } from '../model/navigation';
import { getActiveSheet, nextEditSession, useEditor } from '../store/editorStore';

/**
 * Editing commands shared by the keyboard, toolbar and mouse. Each reads the current state
 * from the store, so they can be called from anywhere.
 */

const store = () => useEditor.getState();

function singleSelectedNode(): string | null {
  const { nodes, edges } = store().selection;
  return nodes.length === 1 && edges.length === 0 ? nodes[0]! : null;
}

function firstNodeType(kind: SheetData['kind']): NodeType {
  if (kind === 'hubspotWorkflow') return 'hubspot.trigger';
  if (kind === 'decisionTree') return 'decision';
  return 'terminal';
}

// ---------------------------------------------------------------------------
// Label editing

/**
 * Keys typed after starting an edit but before the label editor has focus (a frame or two
 * for a brand-new node). The editor adds them once it is focused, so nothing is lost.
 */
let typeAhead = '';
export function bufferTypeAhead(key: string) {
  typeAhead = key === 'Backspace' ? typeAhead.slice(0, -1) : typeAhead + key;
}
export function takeTypeAhead(): string {
  const text = typeAhead;
  typeAhead = '';
  return text;
}

export function startEditingNode(id: string, options: { seed?: string; isNew?: boolean } = {}) {
  const sheet = getActiveSheet();
  const node = sheet && findNode(sheet, id);
  if (!node) return;
  const session = nextEditSession();
  typeAhead = '';
  store().select({ nodes: [id], edges: [] });
  store().setEditing({
    kind: 'node',
    id,
    original: node.label,
    isNew: !!options.isNew,
    session,
    seed: options.seed,
  });
  if (options.seed !== undefined) setEditingText(options.seed);
}

/** Current label of a node or connector, read straight from the store. */
export function currentLabel(kind: 'node' | 'edge', id: string): string | undefined {
  const sheet = getActiveSheet();
  if (!sheet) return undefined;
  return kind === 'node'
    ? findNode(sheet, id)?.label
    : (sheet.edges.find((e) => e.id === id)?.label ?? '');
}

export function startEditingEdge(id: string, seed?: string) {
  const edge = getActiveSheet()?.edges.find((e) => e.id === id);
  if (!edge) return;
  const session = nextEditSession();
  store().select({ nodes: [], edges: [id] });
  store().setEditing({ kind: 'edge', id, original: edge.label ?? '', isNew: false, session, seed });
  if (seed !== undefined) setEditingText(seed);
}

/** Update the label being edited. All keystrokes of one edit are one undo step. */
export function setEditingText(text: string) {
  const editing = store().editing;
  if (!editing) return;
  const merge = `label:${editing.session}`;
  if (editing.kind === 'node') {
    store().editSheet(
      (sheet) => {
        const node = findNode(sheet, editing.id);
        if (node) node.label = text;
      },
      { merge, layout: true, anchor: editing.id },
    );
  } else {
    store().editSheet(
      (sheet) => {
        const edge = sheet.edges.find((e) => e.id === editing.id);
        if (!edge) return;
        if (text) edge.label = text;
        else delete edge.label;
      },
      { merge, layout: true },
    );
  }
  // setEditing resets the merge key, so restore it for the next keystroke.
  useEditor.setState({ lastMerge: merge });
}

export function commitEditing() {
  if (store().editing) store().setEditing(null);
}

/** Escape: put the label back, and remove a node that was created just for this edit. */
export function cancelEditing() {
  const editing = store().editing;
  if (!editing) return;
  const sheet = getActiveSheet();
  const current =
    editing.kind === 'node'
      ? findNode(sheet!, editing.id)?.label
      : (sheet?.edges.find((e) => e.id === editing.id)?.label ?? '');
  store().setEditing(null);
  if (current !== editing.original) store().undo();
  if (editing.isNew) {
    const [parent] = sheet ? parentsOf(sheet, editing.id) : [];
    store().undo();
    if (parent) store().select({ nodes: [parent], edges: [] });
  }
}

// ---------------------------------------------------------------------------
// Building

/** Add a node where nothing is connected yet (empty sheet, double-click, toolbar). */
export function addFreeNode(position: { x: number; y: number }, type?: NodeType) {
  const sheet = getActiveSheet();
  if (!sheet) return;
  const node = makeNode(
    type ?? (sheet.nodes.length === 0 ? firstNodeType(sheet.kind) : 'process'),
    '',
    position,
  );
  store().editSheet((s) => void s.nodes.push(node), {
    layout: sheet.nodes.length > 0,
    anchor: node.id,
  });
  startEditingNode(node.id, { isNew: true });
}

/** Tab: add a child of the selected node. A decision with no branches gets Yes and No. */
export function addChildOfSelection(type?: NodeType) {
  const id = singleSelectedNode();
  const sheet = getActiveSheet();
  if (!id || !sheet) return;
  const parent = findNode(sheet, id);
  let created = '';
  const sizes = store().sizes;
  const branches = !type && isDecision(parent) && childrenOf(sheet, id).length === 0;
  store().editSheet(
    (s) => {
      created = branches
        ? addDecisionBranches(s, id, { sizes })[0]
        : addChild(s, id, { type, sizes });
    },
    { layout: true, anchor: id },
  );
  startEditingNode(created, { isNew: true });
}

/** Enter: add a node beside the selected one, under the same parent. */
export function addSiblingOfSelection() {
  const id = singleSelectedNode();
  if (!id) return;
  let created = '';
  const sizes = store().sizes;
  store().editSheet((s) => void (created = addSibling(s, id, { sizes })), {
    layout: true,
    anchor: id,
  });
  startEditingNode(created, { isNew: true });
}

export function connectNodes(source: string, target: string) {
  store().editSheet((s) => void connect(s, source, target), { layout: true, anchor: source });
}

export function deleteSelection() {
  const { nodes, edges } = store().selection;
  if (nodes.length === 0 && edges.length === 0) return;
  const sheet = getActiveSheet()!;
  const removed = new Set(nodes);
  const nextSelected = nodes.flatMap((n) => parentsOf(sheet, n)).find((p) => !removed.has(p));
  store().editSheet((s) => deleteElements(s, nodes, edges), { layout: true });
  store().select({ nodes: nextSelected ? [nextSelected] : [], edges: [] });
}

export function setTypeOfSelection(type: NodeType) {
  const ids = new Set(store().selection.nodes);
  if (ids.size === 0) return;
  store().editSheet(
    (s) => {
      for (const n of s.nodes) if (ids.has(n.id)) n.type = type;
    },
    { layout: true },
  );
}

// ---------------------------------------------------------------------------
// Selection and navigation

export function navigate(direction: Direction) {
  const sheet = getActiveSheet();
  if (!sheet || sheet.nodes.length === 0) return;
  const current = store().selection.nodes.at(-1);
  if (!current) {
    store().select({ nodes: [sheet.nodes[0]!.id], edges: [] });
    return;
  }
  const next = nearestInDirection(sheet, store().sizes, current, direction);
  if (next) store().select({ nodes: [next], edges: [] });
}

export function selectParentOf(id: string) {
  const sheet = getActiveSheet();
  const [parent] = sheet ? parentsOf(sheet, id) : [];
  if (parent) store().select({ nodes: [parent], edges: [] });
}

export function selectAll() {
  const sheet = getActiveSheet();
  if (sheet)
    store().select({ nodes: sheet.nodes.map((n) => n.id), edges: sheet.edges.map((e) => e.id) });
}

// ---------------------------------------------------------------------------
// Clipboard

export function copySelectionText(): string | null {
  const sheet = getActiveSheet();
  if (!sheet) return null;
  const fragment = copyFragment(sheet, store().selection.nodes);
  return fragment ? serializeFragment(fragment) : null;
}

/** Paste copied Flowbook nodes. Returns false if the text isn't a Flowbook fragment. */
export function pasteText(text: string): boolean {
  const fragment = parseFragment(text);
  const doc = store().doc;
  if (!fragment || !doc) return false;
  const sheetIds = new Set(doc.file.sheets.map((s) => s.id));
  let ids: string[] = [];
  store().editSheet((s) => void (ids = pasteFragment(s, fragment, { x: 40, y: 40 }, sheetIds)), {
    layout: true,
  });
  store().select({ nodes: ids, edges: [] });
  return true;
}

export function duplicateSelection() {
  const text = copySelectionText();
  if (text) pasteText(text);
}

// ---------------------------------------------------------------------------
// Arranging

export function alignSelection(mode: AlignMode) {
  const ids = store().selection.nodes;
  const sizes = store().sizes;
  store().editSheet((s) => alignNodes(s, ids, sizes, mode));
}

export function distributeSelection(axis: DistributeAxis) {
  const ids = store().selection.nodes;
  const sizes = store().sizes;
  store().editSheet((s) => distributeNodes(s, ids, sizes, axis));
}

/** One-off automatic layout (also used on Freeform sheets). */
export function tidyUp() {
  // Record an undo step first, so the layout can be undone.
  store().editSheet((s) => void (s.nodes = [...s.nodes]));
  store().requestLayout(store().selection.nodes[0] ?? null);
}

export const NEW_NODE_OFFSET = { x: DEFAULT_SIZE.width / 2, y: DEFAULT_SIZE.height / 2 };
