import {
  newId,
  type FlowEdgeData,
  type FlowNodeData,
  type LayoutDirection,
  type NodeType,
  type SheetData,
} from '../format';

/**
 * Pure operations on a sheet's nodes and edges. Each mutates the sheet passed in, which is
 * an Immer draft in the app and a plain object in tests.
 */

export interface Size {
  width: number;
  height: number;
}
export type Sizes = Record<string, Size | undefined>;

/** Where a layout puts a step. Groups and lanes get a size as well. */
export interface Placement {
  x: number;
  y: number;
  width?: number;
  height?: number;
}
export type Positions = Record<string, Placement>;

export const DEFAULT_SIZE: Size = { width: 160, height: 48 };
const LAYER_GAP = 80;
const SIBLING_GAP = 40;

export function sizeOf(sizes: Sizes, id: string): Size {
  return sizes[id] ?? DEFAULT_SIZE;
}

/** Do any two steps cover each other where they are, at these sizes? Groups don't count. */
export function stepsOverlap(sheet: SheetData, sizes: Sizes): boolean {
  const boxes = sheet.nodes
    .filter((n) => n.type !== 'container')
    .map((n) => ({ ...n.position, ...sizeOf(sizes, n.id) }))
    .sort((a, b) => a.y - b.y);
  return boxes.some((a, i) => {
    for (const b of boxes.slice(i + 1)) {
      if (b.y >= a.y + a.height) return false;
      if (a.x < b.x + b.width && b.x < a.x + a.width) return true;
    }
    return false;
  });
}

export function findNode(sheet: SheetData, id: string): FlowNodeData | undefined {
  return sheet.nodes.find((n) => n.id === id);
}

/** Source nodes of edges coming into `id`, in edge order. */
export function parentsOf(sheet: SheetData, id: string): string[] {
  return sheet.edges.filter((e) => e.target === id).map((e) => e.source);
}

/** Target nodes of edges leaving `id`, in edge order. */
export function childrenOf(sheet: SheetData, id: string): string[] {
  return sheet.edges.filter((e) => e.source === id).map((e) => e.target);
}

export function makeNode(
  type: NodeType,
  label: string,
  position: { x: number; y: number },
): FlowNodeData {
  return { id: newId(), type, label, details: '', position: { ...position } };
}

export function connect(
  sheet: SheetData,
  source: string,
  target: string,
  label?: string,
): FlowEdgeData | null {
  if (source === target) return null;
  if (sheet.edges.some((e) => e.source === source && e.target === target)) return null;
  const edge: FlowEdgeData = { id: newId(), source, target };
  if (label) edge.label = label;
  sheet.edges.push(edge);
  return edge;
}

/** Where to put the next child of `parent`, so a freeform sheet stays readable without a layout. */
function nextChildPosition(
  sheet: SheetData,
  parent: FlowNodeData,
  direction: LayoutDirection,
  sizes: Sizes,
): { x: number; y: number } {
  const parentSize = sizeOf(sizes, parent.id);
  const existing = childrenOf(sheet, parent.id)
    .map((id) => findNode(sheet, id))
    .filter((n): n is FlowNodeData => !!n);
  if (direction === 'down') {
    const y = parent.position.y + parentSize.height + LAYER_GAP;
    if (existing.length === 0) return { x: parent.position.x, y };
    const last = existing.reduce((a, b) => (b.position.x > a.position.x ? b : a));
    return { x: last.position.x + sizeOf(sizes, last.id).width + SIBLING_GAP, y };
  }
  const x = parent.position.x + parentSize.width + LAYER_GAP;
  if (existing.length === 0) return { x, y: parent.position.y };
  const last = existing.reduce((a, b) => (b.position.y > a.position.y ? b : a));
  return { x, y: last.position.y + sizeOf(sizes, last.id).height + SIBLING_GAP };
}

/** Default type for a new node, based on the node it grows from. */
function childType(parent: FlowNodeData | undefined, sheetKind: SheetData['kind']): NodeType {
  if (parent?.type.startsWith('hubspot.') || sheetKind === 'hubspotWorkflow')
    return 'hubspot.action';
  return 'process';
}

export interface AddOptions {
  type?: NodeType;
  label?: string;
  edgeLabel?: string;
  direction?: LayoutDirection;
  sizes?: Sizes;
  /** Where to put it, instead of after the parent's other children. */
  position?: { x: number; y: number };
  /**
   * Put it just before this sibling in the file. Tidy layout keeps file order, so the new
   * step lands on that side of it.
   */
  before?: string;
}

/** Add a node connected from `parentId`. Returns the new node's id. */
export function addChild(sheet: SheetData, parentId: string, options: AddOptions = {}): string {
  const parent = findNode(sheet, parentId);
  if (!parent) throw new Error(`No node ${parentId}`);
  const direction = options.direction ?? sheet.layoutDirection;
  const node = makeNode(
    options.type ?? childType(parent, sheet.kind),
    options.label ?? '',
    options.position ?? nextChildPosition(sheet, parent, direction, options.sizes ?? {}),
  );
  if (parent.parentId) node.parentId = parent.parentId;
  const at = options.before ? sheet.nodes.findIndex((n) => n.id === options.before) : -1;
  if (at >= 0) sheet.nodes.splice(at, 0, node);
  else sheet.nodes.push(node);
  const edge = connect(sheet, parentId, node.id, options.edgeLabel);
  if (edge && options.before) {
    const edgeAt = sheet.edges.findIndex(
      (e) => e.source === parentId && e.target === options.before,
    );
    if (edgeAt >= 0) sheet.edges.splice(edgeAt, 0, sheet.edges.pop()!);
  }
  return node.id;
}

/**
 * Add a node next to `nodeId`: connected from the same parent when there is one,
 * otherwise as a new unconnected node beside it. Returns the new node's id.
 */
export function addSibling(
  sheet: SheetData,
  nodeId: string,
  options: Omit<AddOptions, 'before'> & { side?: 'after' | 'before' } = {},
): string {
  const node = findNode(sheet, nodeId);
  if (!node) throw new Error(`No node ${nodeId}`);
  const { side = 'after', ...rest } = options;
  const direction = rest.direction ?? sheet.layoutDirection;
  const size = sizeOf(rest.sizes ?? {}, nodeId);
  const [parentId] = parentsOf(sheet, nodeId);
  if (parentId) {
    return addChild(sheet, parentId, {
      ...rest,
      type: rest.type ?? node.type,
      ...(side === 'before'
        ? { before: nodeId, position: rest.position ?? besideBefore(node, direction) }
        : {}),
    });
  }

  const position =
    rest.position ??
    (side === 'before'
      ? besideBefore(node, direction)
      : direction === 'down'
        ? { x: node.position.x + size.width + SIBLING_GAP, y: node.position.y }
        : { x: node.position.x, y: node.position.y + size.height + SIBLING_GAP });
  const sibling = makeNode(rest.type ?? node.type, rest.label ?? '', position);
  // A lane is shared, but a group holds one flow, and this starts another.
  const container = sheet.nodes.find((n) => n.id === node.parentId);
  if (container?.containerStyle === 'lane') sibling.parentId = node.parentId;
  const at = side === 'before' ? sheet.nodes.indexOf(node) : -1;
  if (at >= 0) sheet.nodes.splice(at, 0, sibling);
  else sheet.nodes.push(sibling);
  return sibling.id;
}

/** Where a new step goes to the left of (or above, left to right) `node`. */
function besideBefore(node: FlowNodeData, direction: LayoutDirection) {
  return direction === 'down'
    ? { x: node.position.x - DEFAULT_SIZE.width - SIBLING_GAP, y: node.position.y }
    : { x: node.position.x, y: node.position.y - DEFAULT_SIZE.height - SIBLING_GAP };
}

/**
 * Add a step in front of `nodeId`: whatever led to it now leads to the new step (keeping
 * connector labels such as "Yes"), and the new step leads on to it. Returns the new id.
 */
export function insertBefore(sheet: SheetData, nodeId: string, options: AddOptions = {}): string {
  const node = findNode(sheet, nodeId);
  if (!node) throw new Error(`No node ${nodeId}`);
  const direction = options.direction ?? sheet.layoutDirection;
  const position =
    options.position ??
    (direction === 'down'
      ? { x: node.position.x, y: node.position.y - DEFAULT_SIZE.height - LAYER_GAP }
      : { x: node.position.x - DEFAULT_SIZE.width - LAYER_GAP, y: node.position.y });
  const fresh = makeNode(
    options.type ?? childType(node, sheet.kind),
    options.label ?? '',
    position,
  );
  if (node.parentId) fresh.parentId = node.parentId;
  sheet.nodes.splice(sheet.nodes.indexOf(node), 0, fresh);
  for (const edge of sheet.edges) if (edge.target === nodeId) edge.target = fresh.id;
  connect(sheet, fresh.id, nodeId);
  return fresh.id;
}

/**
 * Add a step in the middle of one connector. The connector's label (such as "Yes") stays on
 * the way in, and any other connectors to the same step are left alone. On a Freeform sheet,
 * what follows moves along when there isn't room for the new step. Returns the new id.
 */
export function insertOnEdge(sheet: SheetData, edgeId: string, options: AddOptions = {}): string {
  const edge = sheet.edges.find((e) => e.id === edgeId);
  const source = edge && findNode(sheet, edge.source);
  const target = edge && findNode(sheet, edge.target);
  if (!edge || !source || !target) throw new Error(`No connector ${edgeId}`);
  if (sheet.layoutMode === 'freeform' && !options.position)
    makeRoom(sheet, source, target, options);
  const middle = (axis: 'x' | 'y', side: 'width' | 'height') => {
    const center = (n: FlowNodeData) =>
      n.position[axis] + sizeOf(options.sizes ?? {}, n.id)[side] / 2;
    return Math.round((center(source) + center(target)) / 2 - DEFAULT_SIZE[side] / 2);
  };
  const fresh = makeNode(
    options.type ?? childType(source, sheet.kind),
    options.label ?? '',
    options.position ?? { x: middle('x', 'width'), y: middle('y', 'height') },
  );
  if (source.parentId && source.parentId === target.parentId) fresh.parentId = source.parentId;
  sheet.nodes.splice(sheet.nodes.indexOf(target), 0, fresh);
  edge.target = fresh.id;
  const onward = connect(sheet, fresh.id, target.id);
  if (onward && edge.style) onward.style = { ...edge.style };
  return fresh.id;
}

/** Move `target`, and what follows it, along the flow until a step fits after `source`. */
function makeRoom(
  sheet: SheetData,
  source: FlowNodeData,
  target: FlowNodeData,
  { direction = sheet.layoutDirection, sizes = {} }: AddOptions,
) {
  const [axis, side] =
    direction === 'down' ? (['y', 'height'] as const) : (['x', 'width'] as const);
  const end = source.position[axis] + sizeOf(sizes, source.id)[side];
  const gap = target.position[axis] - end;
  const missing = DEFAULT_SIZE[side] + LAYER_GAP - gap;
  // A connector that goes back up the flow has nothing to push along.
  if (gap < 0 || missing <= 0) return;
  const following = descendantsOf(sheet, target.id).add(target.id);
  for (const node of sheet.nodes)
    if (following.has(node.id) && node.id !== source.id && node.position[axis] >= end)
      node.position = { ...node.position, [axis]: node.position[axis] + Math.round(missing) };
}

/**
 * Move a connector's ends. Refused (false) for a loop back to the same step or a copy of a
 * connector that already exists.
 */
export function reconnectEdge(
  sheet: SheetData,
  edgeId: string,
  source: string,
  target: string,
): boolean {
  const edge = sheet.edges.find((e) => e.id === edgeId);
  if (!edge || source === target) return false;
  if (!findNode(sheet, source) || !findNode(sheet, target)) return false;
  if (sheet.edges.some((e) => e.id !== edgeId && e.source === source && e.target === target))
    return false;
  edge.source = source;
  edge.target = target;
  return true;
}

/** Every step reachable from `id` along connectors, not counting `id` itself. */
export function descendantsOf(sheet: SheetData, id: string): Set<string> {
  const seen = new Set<string>();
  const queue = [id];
  while (queue.length) {
    for (const child of childrenOf(sheet, queue.shift()!)) {
      if (child === id || seen.has(child)) continue;
      seen.add(child);
      queue.push(child);
    }
  }
  return seen;
}

/** The whole flow a step is part of: every step connected to it, whichever way, in file order. */
export function flowOf(sheet: SheetData, id: string): string[] {
  const seen = new Set([id]);
  const queue = [id];
  while (queue.length) {
    const at = queue.pop()!;
    for (const next of [...childrenOf(sheet, at), ...parentsOf(sheet, at)])
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
  }
  return sheet.nodes.filter((n) => seen.has(n.id)).map((n) => n.id);
}

/** Move `id` in the file to just before `beforeId`, or to the end when that is null. */
function moveInList<T extends { id: string }>(list: T[], item: T, before: T | null) {
  list.splice(list.indexOf(item), 1);
  const at = before ? list.indexOf(before) : -1;
  if (at >= 0) list.splice(at, 0, item);
  else list.push(item);
}

/**
 * Dragging a step onto another in Tidy layout: it now follows `targetId`, after the target's
 * other steps, and whatever follows it comes along. The connectors that led to it go.
 * Refused (false) for the step itself, a step that follows it (a loop), or no change.
 */
export function moveUnder(sheet: SheetData, nodeId: string, targetId: string): boolean {
  const node = findNode(sheet, nodeId);
  const target = findNode(sheet, targetId);
  if (!node || !target || nodeId === targetId) return false;
  if (descendantsOf(sheet, nodeId).has(targetId)) return false;
  const parents = parentsOf(sheet, nodeId);
  if (parents.length === 1 && parents[0] === targetId) return false;
  sheet.edges = sheet.edges.filter((e) => e.target !== nodeId);
  // In the file, just after the target's last step, so Tidy puts it last among them.
  const last = childrenOf(sheet, targetId).at(-1);
  const after = findNode(sheet, last ?? targetId)!;
  const next = sheet.nodes[sheet.nodes.indexOf(after) + 1] ?? null;
  if (next !== node) moveInList(sheet.nodes, node, next);
  connect(sheet, targetId, nodeId);
  return true;
}

/**
 * Dragging a step along its row in Tidy layout: put it just before `beforeId` among the
 * steps that follow the same step, or last when that is null. False when nothing changes.
 */
export function reorderSibling(sheet: SheetData, nodeId: string, beforeId: string | null) {
  const [parentId] = parentsOf(sheet, nodeId);
  if (!parentId || beforeId === nodeId) return false;
  const siblings = childrenOf(sheet, parentId);
  if (beforeId && !siblings.includes(beforeId)) return false;
  const order = siblings.filter((id) => id !== nodeId);
  const at = beforeId ? order.indexOf(beforeId) : order.length;
  order.splice(at, 0, nodeId);
  if (order.every((id, i) => id === siblings[i])) return false;
  const edgeTo = (id: string) => sheet.edges.find((e) => e.source === parentId && e.target === id)!;
  const node = findNode(sheet, nodeId)!;
  const before = beforeId ? findNode(sheet, beforeId)! : null;
  // Tidy keeps file order, of steps and of connectors, so move both.
  moveInList(sheet.nodes, node, before);
  moveInList(sheet.edges, edgeTo(nodeId), before ? edgeTo(beforeId!) : null);
  return true;
}

/** Give a decision its first two branches, labelled Yes and No. Returns [yesId, noId]. */
export function addDecisionBranches(
  sheet: SheetData,
  decisionId: string,
  options: AddOptions = {},
): [string, string] {
  const yes = addChild(sheet, decisionId, { ...options, edgeLabel: 'Yes' });
  const no = addChild(sheet, decisionId, { ...options, edgeLabel: 'No' });
  return [yes, no];
}

export function isDecision(node: FlowNodeData | undefined): boolean {
  return node?.type === 'decision' || node?.type === 'hubspot.branch';
}

/** Remove links to sheets that don't exist, e.g. after pasting into another workbook. */
export function dropMissingSheetLinks(sheet: SheetData, sheetIds: Set<string>): void {
  for (const n of sheet.nodes) {
    if (n.linkToSheetId && !sheetIds.has(n.linkToSheetId)) delete n.linkToSheetId;
  }
}
