import {
  type FlowEdgeData,
  createSheet,
  HUBSPOT_LIMITS,
  type ContainerStyle,
  type FlowNodeData,
  kindFields,
  symbolOf,
  type NodeType,
  type StepKind,
  type PaletteColor,
  type SheetData,
} from '../format';
import { alignNodes, distributeNodes, type AlignMode, type DistributeAxis } from '../model/align';
import {
  copyFragment,
  parseFragment,
  pasteFragment,
  pasteOffset,
  serializeFragment,
} from '../model/clipboard';
import { wholeWorkflow } from '../model/workflows';
import {
  addChild,
  addDecisionBranches,
  addBranch,
  canLead,
  enrolls,
  childrenOf,
  connect,
  descendantsOf,
  findNode,
  flowOf,
  insertBefore,
  insertOnEdge,
  isDecision,
  makeNode,
  moveUnder,
  parentsOf,
  reconnectEdge,
  reorderSibling,
  sizeOf,
  DEFAULT_SIZE,
} from '../model/graph';
import { collapsibleSteps, hiddenAfter } from '../model/branches';
import { deleteElements, type Deletion } from '../model/deleteSteps';
import { leaveStandIns, standInsFor, swapStandIns, type StandIns } from '../model/dragCopy';
import { flowsOf } from '../layout/keepFlows';
import { moveInRun, placeInRun, type DropSpot } from '../model/moveStep';
import { spotBeside, type Side } from '../model/place';
import { nearestInDirection, type Direction } from '../model/navigation';
import { addOutline, parseOutline } from '../model/outline';
import {
  containerIdOf,
  containerRects,
  groupNodes,
  isContainer,
  lanesOf,
  setContainer,
  ungroup,
} from '../model/containers';
import {
  getActiveSheet,
  getCollapsed,
  getShownSheet,
  nextEditSession,
  useEditor,
} from '../store/editorStore';
import { useUi } from '../store/uiStore';
import {
  actionPatterns,
  delayFromLabel,
  isEndLabel,
  fieldsAfterRename,
  fieldsFromLabel,
  inferActionType,
  type ActionType,
} from '../shared/hubspot';
import { arrowsOf, type Arrows } from '../shared/edgeGeometry';
import { webLink } from '../shared/webLink';
import { focusCanvas } from './canvasHandle';

type LineStyle = 'solid' | 'dashed' | 'dotted';
type EdgeShape = 'orthogonal' | 'straight' | 'curved';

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

export function startEditingNode(
  id: string,
  options: { seed?: string; isNew?: boolean; branchOf?: string } = {},
) {
  const sheet = getActiveSheet();
  const node = sheet && findNode(sheet, id);
  if (!node) return;
  const session = nextEditSession();
  typeAhead = '';
  // A new step was just added from another: keep that one still while the label is typed.
  const from = options.isNew ? store().layoutAnchor : null;
  store().select({ nodes: [id], edges: [] });
  store().setEditing({
    kind: 'node',
    id,
    original: node.label,
    isNew: !!options.isNew,
    session,
    seed: options.seed,
    branchOf: options.branchOf,
    anchor: from && from !== id && findNode(sheet, from) ? from : id,
    guessAction: node.type === 'hubspot.action' && !node.hubspot?.actionType,
    was: node,
  });
  // Adding a step and naming it are one undo step.
  if (options.isNew) useEditor.setState({ lastMerge: `label:${session}` });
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
        if (!node) return;
        node.label = text;
        if (node.type === 'hubspot.action') fillActionFields(node, editing.guessAction);
      },
      { merge, layout: true, anchor: editing.anchor ?? editing.id },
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

/** One drawn as a flowchart symbol was chosen on purpose, so its label doesn't change it. */
type PlainStep = Pick<FlowNodeData, 'type' | 'symbol' | 'label'>;

/** A plain step whose label asks a question ("…?") is a decision. Null when it isn't. */
export function questionType(node: PlainStep): NodeType | null {
  if (!/\?\s*$/.test(node.label)) return null;
  if (node.type === 'process' && !symbolOf(node)) return 'decision';
  if (node.type === 'hubspot.action') return 'hubspot.branch';
  return null;
}

/** A plain step called just "End" is where the flow ends. Null when it isn't. */
export function endType(node: PlainStep): NodeType | null {
  if (!isEndLabel(node.label)) return null;
  if (node.type === 'process' && !symbolOf(node)) return 'terminal';
  if (node.type === 'hubspot.action') return 'hubspot.end';
  return null;
}

/**
 * Finish editing. A step whose new label ends in "?" becomes a decision and, if nothing
 * follows it yet, gets Yes and No branches: one undo step of its own, so Undo keeps the
 * label. "Wait 2 days" becomes a delay and "End" an end step the same way. Returns the Yes branch it added, if any.
 */
export function commitEditing(): string | null {
  const editing = store().editing;
  if (!editing) return null;
  store().setEditing(null);
  if (editing.kind !== 'node') return null;
  const sheet = getActiveSheet();
  const node = sheet && findNode(sheet, editing.id);
  if (!sheet || !node || node.label === editing.original) return null;
  const fields = editing.was?.type === node.type && fieldsAfterRename(editing.was, node.label);
  if (fields) {
    // Part of the rename, so one Undo brings back both.
    const merge = `label:${editing.session}`;
    useEditor.setState({ lastMerge: merge });
    store().editSheet((s) => void (findNode(s, editing.id)!.hubspot = fields), {
      merge,
      layout: true,
      anchor: editing.anchor ?? editing.id,
    });
  }
  // A step added as a decision gets its branches the same way, once it asks its question.
  const asks = !editing.original.trim() && isDecision(node) && /\?\s*$/.test(node.label);
  const type = asks ? node.type : questionType(node);
  const delay = type ? null : delayFromLabel(node);
  if (delay) {
    store().editSheet(
      (s) => {
        const n = findNode(s, editing.id);
        if (!n) return;
        n.type = 'hubspot.delay';
        if (delay.delay) n.hubspot = { ...n.hubspot, ...delay };
      },
      { layout: true, anchor: editing.anchor ?? editing.id },
    );
  }
  const end = childrenOf(sheet, node.id).length === 0 ? endType(node) : null;
  if (end) {
    store().editSheet(
      (s) => {
        const n = findNode(s, editing.id);
        if (!n) return;
        n.type = end;
        delete n.hubspot;
      },
      { layout: true, anchor: editing.anchor ?? editing.id },
    );
  }
  if (!type) return null;
  const sizes = store().sizes;
  const branch = childrenOf(sheet, node.id).length === 0;
  let yes: string | null = null;
  store().editSheet(
    (s) => {
      const n = findNode(s, editing.id);
      if (!n) return;
      n.type = type;
      if (branch) yes = addDecisionBranches(s, n.id, { sizes })[0];
    },
    { layout: true, anchor: editing.anchor ?? editing.id },
  );
  return yes;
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
  if (editing.isNew) {
    // Adding the step and typing its label are one undo step.
    const { id, anchor } = editing;
    const [parent] = sheet ? parentsOf(sheet, id) : [];
    const near = sheet ? [parent, ...childrenOf(sheet, id)] : [];
    if (sheet && parent) near.push(...childrenOf(sheet, parent));
    store().undo();
    // Back to the step it was added from. A loose step wasn't added from any.
    const from = anchor !== id && near.includes(anchor) ? anchor : parent;
    store().select({ nodes: from ? [from] : [], edges: [] });
  } else if (current !== editing.original) store().undo();
}

// ---------------------------------------------------------------------------
// Building

/** Space left before a new separate flow: room for its steps while they are being named. */
const FLOW_GAP = 140;

/** An empty flowchart that starts with a HubSpot trigger is a HubSpot workflow. */
function becomeHubspot(sheet: SheetData) {
  if (sheet.nodes.length === 0 && sheet.kind === 'flowchart') sheet.kind = 'hubspotWorkflow';
}

/** What each empty sheet was last started as, so Enter after an Undo starts it that way again. */
const startedAs = new Map<string, SheetData['kind']>();

/** The usual next step on a sheet: a HubSpot workflow is made of actions. */
const plainType = (kind: SheetData['kind']): NodeType =>
  kind === 'hubspotWorkflow' ? 'hubspot.action' : 'process';

/** Add a node where nothing is connected yet (empty sheet, double-click, toolbar). */
export function addFreeNode(position: { x: number; y: number }, type?: StepKind) {
  const sheet = getActiveSheet();
  if (!sheet) return;
  if (sheet.nodes.length === 0 && !type) {
    startSheetAs(startedAs.get(sheet.id) ?? sheet.kind, position);
    return;
  }
  const node = makeNode(type ?? plainType(sheet.kind), '', position);
  // What is there stays put, and the view goes to the new step.
  const still = sheet.nodes.find((n) => !isContainer(n));
  store().editSheet(
    (s) => {
      if (node.type === 'hubspot.trigger') becomeHubspot(s);
      s.nodes.push(node);
    },
    { layout: sheet.nodes.length > 0, anchor: still?.id ?? node.id },
  );
  startEditingNode(node.id, { isNew: true });
}

/** Start an empty sheet as one kind of diagram, with its first step open for typing. */
export function startSheetAs(kind: SheetData['kind'], position: { x: number; y: number }) {
  const sheet = getActiveSheet();
  if (!sheet || sheet.nodes.length > 0) return;
  startedAs.set(sheet.id, kind);
  const node = makeNode(firstNodeType(kind), '', position);
  // One edit, so Undo or Escape brings back the empty sheet as it was.
  store().editSheet(
    (s) => {
      s.kind = kind;
      s.nodes.push(node);
    },
    { anchor: node.id },
  );
  startEditingNode(node.id, { isNew: true });
}

/** What the button for another flow on this sheet says. */
export const separateFlowLabel = (kind: SheetData['kind'] | undefined) =>
  kind === 'hubspotWorkflow' ? 'Separate workflow' : 'Separate flow';

/**
 * Start another flow on the sheet, connected to nothing: at `position`, or past what is there
 * (below it, on a sheet that flows to the right).
 */
export function startSeparateFlow(position?: { x: number; y: number }, type?: StepKind) {
  const { editing } = store();
  if (editing) {
    const blank = editing.isNew && !currentLabel(editing.kind, editing.id)?.trim();
    // A separate flow is what is being started already: go on naming it.
    if (blank && !parentsOf(getActiveSheet()!, editing.id).length) return;
    if (blank) cancelEditing();
    else commitEditing();
  }
  const sheet = getActiveSheet();
  if (!sheet) return;
  let at = position;
  if (!at) {
    const { sizes } = store();
    const boxes = sheet.nodes.map((n) => {
      const { width, height } = n.size ?? sizeOf(sizes, n.id);
      const { x, y } = n.position;
      return { left: x, top: y, right: x + width, bottom: y + height };
    });
    at = !boxes.length
      ? { x: 0, y: 0 }
      : sheet.layoutDirection === 'right'
        ? {
            x: Math.min(...boxes.map((b) => b.left)),
            y: Math.max(...boxes.map((b) => b.bottom)) + FLOW_GAP,
          }
        : {
            x: Math.max(...boxes.map((b) => b.right)) + FLOW_GAP,
            y: Math.min(...boxes.map((b) => b.top)),
          };
  }
  addFreeNode(at, type ?? firstNodeType(sheet.kind));
}

/** The first of these steps still waiting for a label. */
const unnamed = (sheet: SheetData, ids: string[]) =>
  ids.find((id) => {
    const node = findNode(sheet, id);
    return node && !node.label.trim() && !isContainer(node);
  });

/**
 * Enter: add the next step after the selected one. A decision with no branches gets Yes and
 * No. When a step after it is still unnamed (a fresh Yes, say), that one is named first, and
 * when one step already follows, the new one goes in between.
 */
export function addChildOfSelection(type?: StepKind, side?: Side, branchOf?: string) {
  const id = singleSelectedNode();
  const sheet = getActiveSheet();
  if (!id || !sheet) return;
  const parent = findNode(sheet, id);
  if (isContainer(parent)) {
    addInsideContainer(id, type);
    return;
  }
  if (type === 'hubspot.trigger') {
    // A trigger comes after nothing: it starts a workflow of its own.
    startSeparateFlow(undefined, type);
    return;
  }
  if (type === 'note') {
    // A note is about a step, not the next thing that happens: it goes beside it, on its own.
    addFreeNode(spotBeside(sheet, store().sizes, id, 'r'), type);
    return;
  }
  const after = childrenOf(sheet, id);
  const blank = type ? undefined : unnamed(sheet, after);
  if (blank) {
    openBranch(id);
    startEditingNode(blank);
    return;
  }
  const between =
    after.length === 1 &&
    !isDecision(parent) &&
    findNode(sheet, after[0]!)?.type !== 'hubspot.trigger' &&
    sheet.edges.find((e) => e.source === id);
  if (between) {
    openBranch(id);
    insertOnConnector(between.id, type);
    return;
  }
  let created = '';
  const sizes = store().sizes;
  const branches = !type && isDecision(parent) && childrenOf(sheet, id).length === 0;
  const position = after.length && !side ? undefined : freeSpot(sheet, id, side);
  store().editSheet(
    (s) => {
      created = branches
        ? addDecisionBranches(s, id, { sizes })[0]
        : addChild(s, id, { type, sizes, position });
    },
    { layout: true, anchor: id },
  );
  startEditingNode(created, { isNew: true, branchOf });
}

/** On a Freeform sheet, where a step added at this side goes. Tidy sheets place it themselves. */
function freeSpot(sheet: SheetData, id: string, side?: Side) {
  if (sheet.layoutMode !== 'freeform') return undefined;
  const onward = sheet.layoutDirection === 'down' ? 'b' : 'r';
  return spotBeside(sheet, store().sizes, id, side ?? onward);
}

/** A new, unconnected step inside a container (Enter on a selected container). */
function addInsideContainer(containerId: string, type?: StepKind) {
  const sheet = getActiveSheet();
  if (!sheet) return;
  const sizes = store().sizes;
  // Starting at the box's corner, or the box would first stretch to reach the step.
  const box = containerRects(sheet, sizes).get(containerId);
  const node = makeNode(type ?? plainType(sheet.kind), '', { x: box?.x ?? 0, y: box?.y ?? 0 });
  const still = sheet.nodes.find((n) => n.parentId === containerId);
  store().editSheet(
    (s) => {
      s.nodes.push(node);
      setContainer(s, node.id, containerId, sizes, true);
    },
    { layout: true, anchor: still?.id ?? containerId },
  );
  startEditingNode(node.id, { isNew: true });
}

// ---------------------------------------------------------------------------
// Groups and swimlanes

/** Ctrl/⌘+G: put the selected steps in a group (or a lane) and name it. */
export function groupSelection(style: ContainerStyle = 'group') {
  const ids = store().selection.nodes;
  const sizes = store().sizes;
  let created: string | null = null;
  store().editSheet((s) => void (created = groupNodes(s, ids, sizes, style)), {
    layout: true,
    anchor: ids[0],
  });
  // Name it right away; Escape leaves it unnamed rather than undoing the group.
  if (created) startEditingNode(created);
}

/** The steps a box around the whole flow would hold, or null when some are in a group or lane. */
export function flowToBox(sheet: SheetData, id: string): string[] | null {
  const node = findNode(sheet, id);
  if (!node || isContainer(node)) return null;
  const flow = flowOf(sheet, id).filter((step) => !isContainer(findNode(sheet, step)));
  return flow.some((step) => containerIdOf(sheet, findNode(sheet, step)!)) ? null : flow;
}

/** Put a named box around everything connected to the selected step. */
export function boxFlow() {
  const sheet = getActiveSheet();
  const id = singleSelectedNode();
  const flow = sheet && id ? flowToBox(sheet, id) : null;
  if (!flow) return;
  store().select({ nodes: flow, edges: [] });
  groupSelection();
}

/** Ctrl/⌘+Shift+G: remove the selected containers, keeping their steps. */
export function ungroupSelection() {
  const sheet = getActiveSheet();
  if (!sheet) return;
  const ids = store().selection.nodes;
  const containers = ids.filter((id) => isContainer(findNode(sheet, id)));
  if (!containers.length) return;
  const members = sheet.nodes.filter((n) => n.parentId && containers.includes(n.parentId));
  store().editSheet((s) => ungroup(s, containers), { layout: true });
  store().select({ nodes: members.map((n) => n.id), edges: [] });
}

/** Move a step into a container, or out with null. */
export function moveToContainer(nodeId: string, containerId: string | null) {
  const sheet = getActiveSheet();
  if (!sheet) return;
  const sizes = store().sizes;
  const freeform = sheet.layoutMode === 'freeform';
  store().editSheet((s) => setContainer(s, nodeId, containerId, sizes, freeform), {
    layout: true,
    anchor: nodeId,
  });
}

/** Tab: add a branch from the selected step, after the ones it has. */
export function addBranchOfSelection() {
  const id = singleSelectedNode();
  const right = getActiveSheet()?.layoutDirection === 'right';
  if (id) branchFrom(id, 'after', right ? 'b' : 'r');
}

/** The step that gets one more branch from Tab while a branch just added to it is still blank. */
export function branchingFrom(): string | null {
  const { editing } = store();
  if (editing?.kind !== 'node' || !editing.branchOf) return null;
  return currentLabel('node', editing.id)?.trim() ? null : editing.branchOf;
}

/** Tab, Tab, Tab: leave this branch blank for now and add the next one beside it. */
export function addAnotherBranch(parentId: string) {
  commitEditing();
  store().select({ nodes: [parentId], edges: [] });
  addBranchOfSelection();
}

/**
 * A new branch from a step, on one side of the branches it has. Blank ones count, so a step
 * can get all its branches first and their names later. As with Enter, a question without
 * answers gets Yes and No.
 */
function branchFrom(nodeId: string, side: 'before' | 'after', edge: Side) {
  const sheet = getActiveSheet();
  const node = sheet && findNode(sheet, nodeId);
  if (!node || isContainer(node)) return;
  const after = childrenOf(sheet, nodeId);
  if (!after.length) {
    addChildOfSelection(undefined, edge, nodeId);
    return;
  }
  openBranch(nodeId);
  let created = '';
  const sizes = store().sizes;
  const position = freeSpot(sheet, nodeId, edge);
  store().editSheet((s) => void (created = addBranch(s, nodeId, { sizes, side, position })), {
    layout: true,
    anchor: nodeId,
  });
  startEditingNode(created, { isNew: true, branchOf: nodeId });
}

// ---------------------------------------------------------------------------
// Building with the mouse

/** What the "+" on each side does, for a sheet that flows down or right. */
export function quickAddAction(
  side: Side,
  direction: SheetData['layoutDirection'],
): 'next' | 'before' | 'branch-after' | 'branch-before' {
  const [forward, back, after, before]: Side[] =
    direction === 'down' ? ['b', 't', 'r', 'l'] : ['r', 'l', 'b', 't'];
  if (side === forward) return 'next';
  if (side === back) return 'before';
  if (side === after) return 'branch-after';
  void before;
  return 'branch-before';
}

/** What each "+" says when pointed at. It means the same on every step. */
export const quickAddTitles = {
  next: 'Next step (Enter)',
  before: 'Step before',
  'branch-after': 'Branch from this step (Tab)',
  'branch-before': 'Branch from this step',
} as const;

/**
 * Whether a flow always starts at this step, so nothing goes before it: a trigger, or a Start
 * that nothing leads to.
 */
export const alwaysFirst = (type: NodeType, first: boolean) =>
  type === 'hubspot.trigger' || (type === 'terminal' && first);

/** Say why nothing happened, when a step would have gone before a trigger. */
const sayTriggerFirst = () =>
  useUi.getState().notify('A trigger starts its workflow, so nothing goes before it.');

/**
 * The "+" on a step's side: the next step after it, a step before it (taking over what led
 * to it), or one more branch from it. The new step opens for typing.
 */
export function quickAdd(nodeId: string, side: Side) {
  const sheet = getActiveSheet();
  const node = sheet && findNode(sheet, nodeId);
  if (!sheet || !node) return;
  const action = quickAddAction(side, sheet.layoutDirection);
  if (action === 'before' && alwaysFirst(node.type, !parentsOf(sheet, nodeId).length)) return;
  store().select({ nodes: [nodeId], edges: [] });
  if (action === 'next') {
    addChildOfSelection();
    return;
  }
  if (action !== 'before') {
    branchFrom(nodeId, action === 'branch-before' ? 'before' : 'after', side);
    return;
  }
  // Where steps stay as put, what follows makes room, as it does for a step on a connector.
  const [led, ...more] = sheet.edges.filter((e) => e.target === nodeId);
  if (sheet.layoutMode === 'freeform' && led && !more.length) {
    insertOnConnector(led.id);
    return;
  }
  const sizes = store().sizes;
  const position = freeSpot(sheet, nodeId, side);
  let created = '';
  store().editSheet((s) => void (created = insertBefore(s, nodeId, { sizes, position })), {
    layout: true,
    anchor: nodeId,
  });
  startEditingNode(created, { isNew: true });
}

/**
 * A "+" dragged to empty canvas, once a type is picked: a step of that type after `fromId`.
 * On a Freeform sheet it goes where the drag ended; on a Tidy sheet the layout places it.
 */
export function addConnectedAt(fromId: string, type: StepKind, at: { x: number; y: number }) {
  const sheet = getActiveSheet();
  if (!sheet || !findNode(sheet, fromId)) return;
  if (type === 'hubspot.trigger') {
    startSeparateFlow(at, type);
    return;
  }
  const sizes = store().sizes;
  let created = '';
  store().editSheet((s) => void (created = addChild(s, fromId, { type, sizes, position: at })), {
    layout: true,
    anchor: fromId,
  });
  startEditingNode(created, { isNew: true });
}

/** A step in the middle of a connector, which opens for typing. */
export function insertOnConnector(edgeId: string, type?: StepKind) {
  const sheet = getActiveSheet();
  const edge = sheet?.edges.find((e) => e.id === edgeId);
  if (!edge) return;
  if (type === 'hubspot.trigger') {
    startSeparateFlow(undefined, type);
    return;
  }
  if (findNode(sheet!, edge.target)?.type === 'hubspot.trigger') {
    sayTriggerFirst();
    return;
  }
  const sizes = store().sizes;
  let created = '';
  store().editSheet((s) => void (created = insertOnEdge(s, edgeId, { type, sizes })), {
    layout: true,
    anchor: edge.source,
  });
  startEditingNode(created, { isNew: true });
}

/** A connector's end dragged onto another step. */
export function reconnect(edgeId: string, source: string, target: string) {
  if (refused(source, target)) return;
  openBranch(source);
  store().editSheet((s) => void reconnectEdge(s, edgeId, source, target), {
    layout: true,
    anchor: target,
  });
}

/** Say so when a connector can't be: nothing leads to a trigger. */
function refused(source: string, target: string): boolean {
  const sheet = getActiveSheet();
  if (!sheet || source === target || canLead(sheet, source, target)) return false;
  sayTriggerFirst();
  return true;
}

export function connectNodes(source: string, target: string) {
  if (refused(source, target)) return;
  openBranch(source);
  store().editSheet((s) => void connect(s, source, target), { layout: true, anchor: source });
}

/**
 * Delete the selection. The flow closes over the gap when there is only one way it can;
 * otherwise a notice says which branches are now unconnected and offers to delete them too.
 */
export function deleteSelection() {
  const { nodes, edges } = store().selection;
  if (nodes.length === 0 && edges.length === 0) return;
  const sheet = getActiveSheet()!;
  const shown = getShownSheet()!.sheet;
  const removed = new Set(nodes);
  const nextSelected = nodes.flatMap((n) => parentsOf(shown, n)).find((p) => !removed.has(p));
  let left: Deletion = { unconnected: [], branches: [] };
  store().editSheet((s) => void (left = deleteElements(s, nodes, edges)), { layout: true });
  store().select({ nodes: nextSelected ? [nextSelected] : [], edges: [] });
  if (left.unconnected.length === 0) return;
  const only = nodes.length === 1 ? findNode(sheet, nodes[0]!) : undefined;
  useUi.getState().set({
    deletion: {
      what: only ? `“${only.label.trim() || 'Untitled'}”` : `${nodes.length} steps`,
      unconnected: left.unconnected.length,
      branches: left.branches,
      sheetId: sheet.id,
      after: store().past,
    },
  });
}

/** From the notice after a delete: remove the branches it left unconnected as well. */
export function deleteUnconnected(branches: string[]) {
  store().editSheet((s) => void deleteElements(s, branches), { layout: true });
}

export function setTypeOfSelection(kind: StepKind) {
  const sheet = getActiveSheet();
  const { type, symbol } = kindFields(kind);
  const chosen = store().selection.nodes;
  // A step that something leads to can't start a workflow.
  const ids = new Set(
    type === 'hubspot.trigger' && sheet
      ? chosen.filter((id) => parentsOf(sheet, id).every((from) => enrolls(findNode(sheet, from))))
      : chosen,
  );
  if (ids.size < chosen.length) sayTriggerFirst();
  if (ids.size === 0) return;
  store().editSheet(
    (s) => {
      // A group or lane in the selection stays one.
      for (const n of s.nodes) {
        if (!ids.has(n.id) || isContainer(n)) continue;
        n.type = type;
        if (symbol) n.symbol = symbol;
        else delete n.symbol;
      }
    },
    { layout: true },
  );
}

/** After changing how a step looks before it has a name: back to naming it. */
export function resumeNaming() {
  const id = singleSelectedNode();
  const sheet = getActiveSheet();
  if (id && sheet && !store().editing && unnamed(sheet, [id])) startEditingNode(id);
}

/** Color the selected steps. */
export function setColorOfSelection(color: PaletteColor) {
  const ids = new Set(store().selection.nodes);
  if (ids.size === 0) return;
  store().editSheet((s) => {
    for (const n of s.nodes) if (ids.has(n.id)) n.style = { ...n.style, color };
  });
}

/** Large or normal text on the selected steps. */
export function setTextSizeOfSelection(large: boolean) {
  const ids = new Set(store().selection.nodes);
  if (ids.size === 0) return;
  store().editSheet(
    (s) => {
      for (const n of s.nodes) {
        if (!ids.has(n.id)) continue;
        const style = { ...n.style };
        if (large) style.textSize = 'large';
        else delete style.textSize;
        n.style = style;
      }
    },
    { layout: true },
  );
}

/** Point a step at another sheet, or at none. */
export function setLinkOf(nodeId: string, sheetId: string | null) {
  store().editSheet(
    (s) => {
      const n = findNode(s, nodeId);
      if (!n) return;
      if (sheetId) n.linkToSheetId = sheetId;
      else delete n.linkToSheetId;
    },
    { layout: true, anchor: nodeId },
  );
}

/** Draw the selected connectors with right angles, straight or curved. */
export function setShapeOfSelection(shape: EdgeShape) {
  const ids = new Set(store().selection.edges);
  if (ids.size === 0) return;
  store().editSheet((s) => {
    for (const e of s.edges) if (ids.has(e.id)) e.style = { ...e.style, shape };
  });
}

/** Draw the selected connectors solid, dashed or dotted. */
export function setLineOfSelection(line: LineStyle) {
  const ids = new Set(store().selection.edges);
  if (ids.size === 0) return;
  store().editSheet((s) => {
    for (const e of s.edges) if (ids.has(e.id)) e.style = { ...e.style, line };
  });
}

/** Arrowheads on the selected connectors: where they lead, at both ends, or none. */
export function setArrowsOfSelection(arrows: Arrows) {
  const ids = new Set(store().selection.edges);
  if (ids.size === 0) return;
  store().editSheet((s) => {
    for (const e of s.edges) {
      if (!ids.has(e.id)) continue;
      const style = { ...e.style };
      if (arrows === 'end') delete style.arrows;
      else style.arrows = arrows;
      e.style = style;
    }
  });
}

/**
 * Whether turning a connector around would show: not without exactly one arrowhead, and not
 * when another connector already leads back.
 */
export function canFlip(sheet: SheetData, edge: FlowEdgeData): boolean {
  return (
    arrowsOf(edge) === 'end' &&
    !sheet.edges.some((e) => e.source === edge.target && e.target === edge.source)
  );
}

/**
 * Turn a connector around, so that the step it led to now leads to the other. The order of the
 * flow really changes, so what readers follow, the list and the layout all agree with the arrow.
 */
export function flipConnector(edgeId: string) {
  const edge = getActiveSheet()?.edges.find((e) => e.id === edgeId);
  if (edge) reconnect(edgeId, edge.target, edge.source);
}

// ---------------------------------------------------------------------------
// Selection and navigation

export function navigate(direction: Direction) {
  const sheet = getShownSheet()?.sheet;
  if (!sheet || sheet.nodes.length === 0) return;
  const current = store().selection.nodes.at(-1);
  if (!current) {
    store().select({ nodes: [sheet.nodes[0]!.id], edges: [] });
    return;
  }
  const next = nearestInDirection(sheet, store().sizes, current, direction);
  if (next) store().select({ nodes: [next], edges: [] });
}

/** How far an arrow key moves a step, on a sheet where steps stay where they are put. */
const NUDGE = 10;

/** Move the selected steps a little. A run of presses is one Undo. */
export function nudgeSelection(direction: Direction) {
  const { nodes } = store().selection;
  const dx = direction === 'left' ? -NUDGE : direction === 'right' ? NUDGE : 0;
  const dy = direction === 'up' ? -NUDGE : direction === 'down' ? NUDGE : 0;
  store().editSheet(
    (s) => {
      // A group takes its steps along.
      const ids = s.nodes
        .filter((n) => nodes.includes(n.id) || (n.parentId && nodes.includes(n.parentId)))
        .map((n) => n.id);
      movingBranches(s, ids, () => {
        for (const n of s.nodes)
          if (ids.includes(n.id)) n.position = { x: n.position.x + dx, y: n.position.y + dy };
      });
    },
    { merge: `nudge:${nodes.join()}` },
  );
}

export function selectParentOf(id: string) {
  const sheet = getShownSheet()?.sheet;
  const [parent] = sheet ? parentsOf(sheet, id) : [];
  if (parent) store().select({ nodes: [parent], edges: [] });
}

/** Everything on screen. Steps in collapsed branches stay out of it, so none change unseen. */
export function selectAll() {
  const sheet = getShownSheet()?.sheet;
  if (sheet)
    store().select({ nodes: sheet.nodes.map((n) => n.id), edges: sheet.edges.map((e) => e.id) });
}

/** Whether there is more to the selected step's workflow than what is selected. */
export function canSelectWorkflow(): boolean {
  const sheet = getActiveSheet();
  const { nodes } = store().selection;
  return !!sheet && nodes.length > 0 && wholeWorkflow(sheet, nodes).length > nodes.length;
}

/** Select everything in the workflow of the selected step, to copy, move or rename it. */
export function selectWorkflow() {
  const sheet = getActiveSheet();
  if (!sheet) return;
  // Selecting steps opens the branches that hide them, so none are left out unseen.
  store().select({ nodes: wholeWorkflow(sheet, store().selection.nodes), edges: [] });
}

// ---------------------------------------------------------------------------
// Collapsing branches (only this person's view; see model/branches.ts)

/** Whether the selection has a branch to collapse or expand, and which of the two. */
export function branchAction(ids = store().selection.nodes): 'collapse' | 'expand' | null {
  const sheet = getActiveSheet();
  if (!sheet) return null;
  const can = collapsibleSteps(sheet);
  const branches = ids.filter((id) => can.has(id));
  if (!branches.length) return null;
  const collapsed = getCollapsed();
  return branches.every((id) => collapsed.has(id)) ? 'expand' : 'collapse';
}

/** Collapse what comes after these steps, or show it again. */
export function toggleBranches(ids = store().selection.nodes) {
  const action = branchAction(ids);
  if (!action) return;
  const can = collapsibleSteps(getActiveSheet()!);
  const next = new Set(getCollapsed());
  for (const id of ids) {
    if (action === 'expand') next.delete(id);
    else if (can.has(id)) next.add(id);
  }
  store().setCollapsed(next, { anchor: ids.find((id) => can.has(id)) });
}

/** Collapse every branch, down to the steps the flow starts from. */
export function collapseAll() {
  const sheet = getActiveSheet();
  if (sheet) store().setCollapsed(collapsibleSteps(sheet), { fit: true });
}

export function expandAll() {
  store().setCollapsed(new Set(), { fit: true });
}

/** Show what comes after a step that is about to get something new after it. */
function openBranch(id: string) {
  const collapsed = getCollapsed();
  if (!collapsed.has(id)) return;
  store().setCollapsed(new Set([...collapsed].filter((c) => c !== id)), { anchor: id });
}

/**
 * Move steps by hand. A collapsed step brings the steps hidden under it along, so they are
 * still beside it when its branch opens. For use inside an edit.
 */
export function movingBranches(sheet: SheetData, ids: string[], move: () => void) {
  const shown = getShownSheet();
  const carried = ids.flatMap((id) =>
    shown ? hiddenAfter(sheet, shown, [id]).map((hidden) => ({ id, hidden })) : [],
  );
  const from = new Map(ids.map((id) => [id, { ...findNode(sheet, id)?.position }]));
  move();
  const moved = new Set(ids);
  for (const { id, hidden } of carried) {
    if (moved.has(hidden)) continue;
    moved.add(hidden);
    const to = findNode(sheet, id)!.position;
    const node = findNode(sheet, hidden)!;
    const { x = to.x, y = to.y } = from.get(id)!;
    node.position = { x: node.position.x + to.x - x, y: node.position.y + to.y - y };
  }
}

// ---------------------------------------------------------------------------
// Links between sheets

/** Go to a sheet, or to a step on it, selected and in view. */
export function goTo(sheetId: string, nodeId?: string) {
  if (store().activeSheetId !== sheetId) store().setActiveSheet(sheetId);
  if (nodeId) store().select({ nodes: [nodeId], edges: [] });
}

/** Show or hide the numbers on this sheet's steps, for readers too. */
export function toggleStepNumbers() {
  store().editSheet((s) => {
    if (s.numbered) delete s.numbered;
    else s.numbered = true;
  });
}

/** The sheet after this one, or before it. Stops at either end. */
export function goToNextSheet(by: 1 | -1) {
  const sheets = store().doc?.file.sheets ?? [];
  const next = sheets[sheets.findIndex((s) => s.id === getActiveSheet()?.id) + by];
  if (next) store().setActiveSheet(next.id);
}

/** Open the list of every sheet, when there is more than the one on screen. */
export function openSheetList() {
  if ((store().doc?.file.sheets.length ?? 0) > 1) useUi.getState().set({ sheetListOpen: true });
}

/** Open the sheet a step links to, remembering where to come back to. */
export function openLinkedSheet(nodeId: string) {
  const sheet = getActiveSheet();
  const target = sheet && findNode(sheet, nodeId)?.linkToSheetId;
  if (!sheet || !target) return;
  store().setActiveSheet(target, { sheetId: sheet.id, nodeId });
}

/** Return to the step whose link was followed. */
export function goBack() {
  const back = store().sheetBack;
  if (!back) return;
  store().setActiveSheet(back.sheetId);
  if (getActiveSheet()?.id === back.sheetId) store().select({ nodes: [back.nodeId], edges: [] });
}

/** Make a new sheet named after the step, link the step to it, and keep working here. */
export function linkToNewSheet(nodeId: string) {
  const sheet = getActiveSheet();
  const node = sheet && findNode(sheet, nodeId);
  if (!sheet || !node) return;
  const kind = node.type.startsWith('hubspot.') ? 'hubspotWorkflow' : sheet.kind;
  const created = createSheet(linkTitleFor(node.label), kind);
  store().edit(
    (file) => {
      const index = file.sheets.findIndex((s) => s.id === sheet.id);
      file.sheets.splice(index + 1, 0, created);
      const n = file.sheets.find((s) => s.id === sheet.id)?.nodes.find((x) => x.id === nodeId);
      if (n) n.linkToSheetId = created.id;
    },
    { layout: true, anchor: nodeId },
  );
}

/** "Enroll in SMB nurture" -> "SMB nurture": drop the verb people use for a jump. */
export function linkTitleFor(label: string): string {
  const title = label
    .trim()
    .replace(/^(enroll in|enrolls in|go to|goes to|see|continue in|continues in)\s+/i, '')
    .replace(/\s+/g, ' ')
    .slice(0, 200);
  return title || 'New sheet';
}

// ---------------------------------------------------------------------------
// Clipboard

export function copySelectionText(): string | null {
  const sheet = getActiveSheet();
  if (!sheet) return null;
  const fragment = copyFragment(sheet, store().selection.nodes);
  return fragment ? serializeFragment(fragment) : null;
}

/**
 * Read an outline for where it will go: a sheet, or under one of its steps. A list with a
 * trigger on an empty flowchart is read as a HubSpot workflow.
 */
export function readOutline(text: string, sheet: SheetData, parent: FlowNodeData | undefined) {
  const underDecision = isDecision(parent);
  const read = (hubspot: boolean) => parseOutline(text, { hubspot, underDecision });
  const hubspot = sheet.kind === 'hubspotWorkflow' || !!parent?.type.startsWith('hubspot.');
  const items = read(hubspot);
  if (hubspot || sheet.nodes.length > 0 || sheet.kind !== 'flowchart') return { items, hubspot };
  if (!items.some((i) => i.type === 'hubspot.trigger')) return { items, hubspot };
  return { items: read(true), hubspot: true };
}

/**
 * Add steps from an indented outline. With one step selected they hang from it; otherwise
 * they start at `origin`. Returns how many steps were added.
 */
export function addOutlineText(text: string, origin: { x: number; y: number }): number {
  const sheet = getActiveSheet();
  if (!sheet) return 0;
  const parentId = singleSelectedNode() ?? undefined;
  const parent = parentId ? findNode(sheet, parentId) : undefined;
  const { items, hubspot } = readOutline(text, sheet, parent);
  let ids: string[] = [];
  store().editSheet(
    (s) => {
      if (hubspot) becomeHubspot(s);
      ids = addOutline(s, items, {
        origin: parent ? parent.position : origin,
        ...(parent ? { parentId: parent.id } : {}),
      });
    },
    { layout: true, anchor: parent?.id },
  );
  // The last one is selected, so Enter goes on from the end of the list.
  if (ids.length) store().select({ nodes: [ids.at(-1)!], edges: [] });
  // On a sheet that was empty, show the whole new diagram.
  if (sheet.nodes.length === 0) store().requestLayout(null, { fit: true, arriving: true });
  else if (ids.length) store().showSteps(ids);
  return ids.length;
}

/** Copy the selected steps from a menu, where there is no copy event to hook into. */
export async function copySelectionToClipboard(): Promise<void> {
  const text = copySelectionText();
  if (text) await navigator.clipboard.writeText(text);
}

/**
 * Paste from a menu. Browsers may refuse to let a page read the clipboard: then say how to
 * paste with the keyboard, which always works.
 */
export async function pasteFromClipboard(origin: { x: number; y: number }): Promise<void> {
  let text: string;
  try {
    text = await navigator.clipboard.readText();
  } catch {
    const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';
    useUi.getState().set({
      error: `The browser didn’t allow pasting from the menu. Press ${mod}+V to paste instead.`,
    });
    return;
  }
  if (text && !pasteText(text) && !pasteLink(text)) addOutlineText(text, origin);
}

/** A web link pasted on one selected step becomes that step's link. False for anything else. */
export function pasteLink(text: string): boolean {
  const id = singleSelectedNode();
  const url = webLink(text);
  const sheet = getActiveSheet();
  const node = id && sheet ? findNode(sheet, id) : undefined;
  if (!url || !node || isContainer(node)) return false;
  store().editSheet(
    (s) => {
      const n = findNode(s, node.id);
      if (n) n.url = url;
    },
    { layout: true, anchor: node.id },
  );
  return true;
}

/** Paste copied Flowbook nodes. Returns false if the text isn't a Flowbook fragment. */
export function pasteText(text: string): boolean {
  const fragment = parseFragment(text);
  const doc = store().doc;
  if (!fragment || !doc) return false;
  const sheetIds = new Set(doc.file.sheets.map((s) => s.id));
  let ids: string[] = [];
  const sizes = store().sizes;
  store().editSheet(
    (s) => void (ids = pasteFragment(s, fragment, pasteOffset(s, fragment, sizes), sheetIds)),
    { layout: true },
  );
  store().select({ nodes: ids, edges: [] });
  // A pasted workflow lands beside the others, often out of sight.
  const steps = fragment.nodes.flatMap((n, i) => (isContainer(n) ? [] : [ids[i]!]));
  if (steps.length > 1) store().showSteps(steps);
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
  store().editSheet((s) => movingBranches(s, ids, () => alignNodes(s, ids, sizes, mode)));
}

export function distributeSelection(axis: DistributeAxis) {
  const ids = store().selection.nodes;
  const sizes = store().sizes;
  store().editSheet((s) => movingBranches(s, ids, () => distributeNodes(s, ids, sizes, axis)));
}

/**
 * Auto-arrange (Tidy) keeps every step in its row. Without it (Freeform), steps stay where they
 * are put. Turning it off moves nothing. Turning it on arranges them all, and one Undo brings
 * back the places they had.
 */
export function setAutoArrange(on: boolean) {
  const sheet = getActiveSheet();
  if (!sheet || (sheet.layoutMode === 'tidy') === on) return;
  if (on) {
    store().editSheet((s) => void (s.layoutMode = 'tidy'));
    if (!sheet.nodes.length) return;
    // The first step stays where it is, rather than the one that was put somewhere.
    store().requestLayout(sheet.nodes.find((n) => !isContainer(n))?.id ?? null, { all: true });
    useUi.getState().notify('Steps arranged. Undo puts them back where you had them.');
    return;
  }
  // With branches collapsed, steps are drawn closer together than they are in the file, which
  // keeps room for the hidden ones. Keep one step still, as the others make that room.
  const chosen = store().selection.nodes[0];
  const drawn = getShownSheet()?.sheet.nodes ?? [];
  const still = drawn.find((n) => n.id === chosen) ?? drawn.find((n) => !isContainer(n));
  const own = still && findNode(sheet, still.id);
  const dx = own ? still.position.x - own.position.x : 0;
  const dy = own ? still.position.y - own.position.y : 0;
  store().editSheet((s) => {
    s.layoutMode = 'freeform';
    if (dx || dy)
      for (const n of s.nodes) n.position = { x: n.position.x + dx, y: n.position.y + dy };
  });
  store().setPlaced(sheet.id, null);
}

/** One-off automatic layout (also used on Freeform sheets). */
export function tidyUp(options: { fit?: boolean } = {}) {
  // Record an undo step first, so the layout can be undone.
  store().editSheet((s) => void (s.nodes = [...s.nodes]));
  store().requestLayout(store().selection.nodes[0] ?? null, { ...options, all: true });
}

/** The two ways a sheet can run, as every control names them. */
export const directionNames = { down: 'Top to bottom', right: 'Left to right' } as const;

/** Turn the sheet to run this way, and show it whole from its start. */
export function turnSheet(direction: SheetData['layoutDirection']) {
  const sheet = getActiveSheet();
  if (!sheet || sheet.layoutDirection === direction) return;
  store().editSheet((s) => void (s.layoutDirection = direction));
  if (!sheet.nodes.length) return;
  store().requestLayout(null, { fit: true, all: true });
  if (sheet.layoutMode === 'freeform')
    useUi.getState().notify('Steps arranged. Undo puts them back where you had them.');
}

export const NEW_NODE_OFFSET = { x: DEFAULT_SIZE.width / 2, y: DEFAULT_SIZE.height / 2 };

/** Where a drop would move one step by itself. A collapsed one always brings its branch. */
function placeAlone(sheet: SheetData, nodeId: string, spot: DropSpot): DropSpot | null {
  return getCollapsed().has(nodeId) ? null : placeInRun(sheet, nodeId, spot);
}

const looseNote = (sheet: SheetData, id: string) =>
  findNode(sheet, id)?.type === 'note' && flowOf(sheet, id).length === 1;

/** Whether letting go of a dragged step here does anything, so the spot can be shown. */
export function canDrop(nodeId: string, spot: DropSpot): boolean {
  const sheet = getActiveSheet();
  if (!sheet) return false;
  // A loose note stays a note beside the flow, however close it is put.
  if (looseNote(sheet, nodeId)) return false;
  if (placeAlone(sheet, nodeId, spot)) return true;
  // With what follows it, a step can go under any step that isn't one of those.
  return (
    spot.kind === 'onto' &&
    canLead(sheet, spot.id, nodeId) &&
    !descendantsOf(sheet, nodeId).has(spot.id)
  );
}

/**
 * A step let go after a drag on a Tidy sheet. Dropped into a run (on a connector, say), it
 * moves there by itself. Dropped on another step, it follows that step (bringing what follows
 * it); dropped elsewhere, it takes its new place among the steps beside it. Either way,
 * layout then puts every step back in tidy rows. False when it only slides back.
 */
export function dropInTidy(nodeId: string, spot: DropSpot | null, merge: string): boolean {
  const sheet = getActiveSheet();
  if (!sheet || !findNode(sheet, nodeId)) return false;
  const place = spot && placeAlone(sheet, nodeId, spot);
  if (place) {
    const still =
      place.kind === 'edge' ? sheet.edges.find((e) => e.id === place.id)!.source : place.id;
    if (place.kind !== 'before') openBranch(still);
    store().editSheet((s) => void moveInRun(s, nodeId, place), { merge });
    store().requestLayout(still);
    return true;
  }
  const onto = spot?.kind === 'onto' ? spot.id : null;
  const grouped = findNode(sheet, nodeId)?.parentId;
  if (!onto && !grouped && !parentsOf(sheet, nodeId).length && !lanesOf(sheet).length) {
    // The start of a flow, or a loose step: it stays here, and its flow comes along.
    store().requestLayout(nodeId);
    return true;
  }
  let changed = false;
  if (onto) openBranch(onto);
  const [parent] = parentsOf(sheet, nodeId);
  const sizes = store().sizes;
  // Compare places as drawn: with branches collapsed, they aren't the sheet's own.
  const drawn = getShownSheet()!.sheet;
  store().editSheet(
    (s) => {
      if (onto) {
        changed = moveUnder(s, nodeId, onto);
        return;
      }
      if (!parent) return;
      const down = s.layoutDirection !== 'right';
      const middle = (id: string) => {
        const n = findNode(drawn, id) ?? findNode(s, id)!;
        const size = sizeOf(sizes, id);
        return down ? n.position.x + size.width / 2 : n.position.y + size.height / 2;
      };
      const before = childrenOf(s, parent)
        .filter((id) => id !== nodeId)
        .find((id) => middle(id) > middle(nodeId));
      changed = reorderSibling(s, nodeId, before ?? null);
    },
    { merge },
  );
  // Always lay out, so a drop that changes nothing still snaps back into place. The step it
  // now follows stays still, so the rest of the diagram doesn't move.
  const still = onto ?? parent ?? sheet.nodes.find((n) => n.id !== nodeId)?.id ?? null;
  store().requestLayout(still);
  return changed;
}

/**
 * A group or several steps let go after a drag on a Tidy sheet. A whole flow, or a group and
 * the flow it is part of, stays where it was put, and a lane takes its place among the lanes
 * (`lanes` is their order before the drag). False when the steps slide back into their rows.
 */
export function dropSeveralInTidy(ids: string[], lanes: string[]): boolean {
  const sheet = getActiveSheet();
  if (!sheet) return false;
  const dragged = new Set(ids);
  for (const n of sheet.nodes) if (n.parentId && dragged.has(n.parentId)) dragged.add(n.id);
  const resting = (among: string[]) =>
    among.find((id) => !dragged.has(id) && !isContainer(findNode(sheet, id))) ?? null;

  const order = lanesOf(sheet).map((n) => n.id);
  if (order.length) {
    store().requestLayout(resting(sheet.nodes.map((n) => n.id)));
    return order.join() !== lanes.join();
  }
  const flows = flowsOf(sheet);
  const held = ids.find((id) => {
    const flow = flows.get(id) ?? [];
    return isContainer(findNode(sheet, id)) || !resting(flow);
  });
  store().requestLayout(held ?? resting(flows.get(ids[0]!) ?? []));
  return !!held;
}

/**
 * Alt+drag, as in other diagram tools: the original stays where it was, connectors and all, and
 * the dragged step is the copy. Call the result once the copy is let go: it gives the ids that
 * the copies have from then on, for the ones that were dragged.
 */
export function startDragCopy(ids: string[], merge: string): () => StandIns {
  const sheet = getActiveSheet();
  if (!sheet) return () => new Map();
  const standIns = standInsFor(sheet, ids);
  // The copy looks the same, so it needn't be measured, and a collapsed step stays collapsed.
  const both = <T>(from: Record<string, T>) => {
    const next = { ...from };
    for (const [id, other] of standIns) if (from[id]) next[other] = from[id];
    return next;
  };
  const trade = (from: ReadonlyMap<string, string>) =>
    useEditor.setState(({ sizes, branches }) => {
      const own = branches[sheet.id];
      return {
        sizes: both(sizes),
        ...(own && {
          branches: {
            ...branches,
            [sheet.id]: {
              collapsed: new Set([...own.collapsed].map((id) => from.get(id) ?? id)),
              placed: own.placed && {
                ...own.placed,
                ...Object.fromEntries(
                  [...from].flatMap(([id, other]) =>
                    [
                      [other, own.placed![id]],
                      [id, own.placed![other] ?? own.placed![id]],
                    ].filter(([, at]) => at),
                  ),
                ),
              },
            },
          },
        }),
      };
    });
  const apply = (next: (s: SheetData) => SheetData) => {
    const { nodes, edges } = next(getActiveSheet()!);
    store().editSheet((s) => void Object.assign(s, { nodes, edges }), { merge, grow: false });
  };
  trade(standIns);
  apply((s) => leaveStandIns(s, standIns));
  return () => {
    trade(new Map([...standIns].map(([id, other]) => [other, id])));
    apply((s) => swapStandIns(s, standIns));
    store().select({ nodes: ids.map((id) => standIns.get(id)!), edges: [] });
    return standIns;
  };
}

// ---------------------------------------------------------------------------
// The details panel

/** Whether anyone has written something about a step, for clients or for the team. */
export const hasNotes = (node: FlowNodeData) =>
  !!(node.details.trim() || node.openQuestion || node.internalNotes);

/** Open the details panel (notes, HubSpot fields, links) and start writing the step's notes. */
export function openDetails() {
  showDetails();
  useUi.getState().set({ detailsAsked: useUi.getState().detailsAsked + 1 });
}

/** Open the details panel beside the canvas, and leave the keyboard where it is. */
export function showDetails() {
  const ui = useUi.getState();
  if (ui.detailsOpen) return;
  ui.setView({ detailsOpen: true });
  // The canvas got narrower: the selected steps may be behind its new edge.
  const { nodes } = store().selection;
  if (nodes.length) store().showSteps(nodes);
}

/** Close the details panel and put the keyboard back on the canvas. */
export function closeDetails() {
  useUi.getState().setView({ detailsOpen: false });
  focusCanvas();
}

// ---------------------------------------------------------------------------
// HubSpot actions

/** A HubSpot action's fields follow its label: "Set property: Lead status = New". */
function fillActionFields(node: FlowNodeData, guess = false) {
  const hubspot = { ...node.hubspot };
  if (guess && hubspot.actionType) {
    // Half a label can look like another action: "Create" before it says "Create task".
    for (const key of ['actionType', 'objectType', 'property', 'value'] as const)
      delete hubspot[key];
  }
  hubspot.actionType ??= inferActionType(node.label);
  const fields = fieldsFromLabel(hubspot.actionType, node.label);
  if (!hubspot.actionType && !node.hubspot) return;
  for (const [key, value] of Object.entries(fields ?? {})) {
    const k = key as 'objectType' | 'property' | 'value';
    if (value) hubspot[k] = value.slice(0, HUBSPOT_LIMITS[k]);
    else delete hubspot[k];
  }
  if (!hubspot.actionType) delete hubspot.actionType;
  node.hubspot = hubspot;
}

/**
 * Pick what a HubSpot action does. A step with no label yet gets the action's pattern, such
 * as "Set property: ___ = ___", ready to fill in; a label someone wrote is left alone.
 */
export function chooseAction(nodeId: string, action: ActionType) {
  const sheet = getActiveSheet();
  const node = sheet && findNode(sheet, nodeId);
  if (!node) return;
  const blank = !node.label.trim();
  store().editSheet(
    (s) => {
      const n = findNode(s, nodeId);
      if (!n) return;
      n.hubspot = { ...n.hubspot, actionType: action };
      if (blank) n.label = actionPatterns[action].label;
      fillActionFields(n);
    },
    { layout: true, anchor: nodeId },
  );
  if (blank) startEditingNode(nodeId);
}
