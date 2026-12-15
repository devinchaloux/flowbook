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

export const DEFAULT_SIZE: Size = { width: 160, height: 48 };
const LAYER_GAP = 80;
const SIBLING_GAP = 40;

export function sizeOf(sizes: Sizes, id: string): Size {
  return sizes[id] ?? DEFAULT_SIZE;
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
}

/** Add a node connected from `parentId`. Returns the new node's id. */
export function addChild(sheet: SheetData, parentId: string, options: AddOptions = {}): string {
  const parent = findNode(sheet, parentId);
  if (!parent) throw new Error(`No node ${parentId}`);
  const direction = options.direction ?? sheet.layoutDirection;
  const node = makeNode(
    options.type ?? childType(parent, sheet.kind),
    options.label ?? '',
    nextChildPosition(sheet, parent, direction, options.sizes ?? {}),
  );
  if (parent.parentId) node.parentId = parent.parentId;
  sheet.nodes.push(node);
  connect(sheet, parentId, node.id, options.edgeLabel);
  return node.id;
}

/**
 * Add a node next to `nodeId`: connected from the same parent when there is one,
 * otherwise as a new unconnected node beside it. Returns the new node's id.
 */
export function addSibling(sheet: SheetData, nodeId: string, options: AddOptions = {}): string {
  const node = findNode(sheet, nodeId);
  if (!node) throw new Error(`No node ${nodeId}`);
  const [parentId] = parentsOf(sheet, nodeId);
  if (parentId) return addChild(sheet, parentId, { ...options, type: options.type ?? node.type });

  const direction = options.direction ?? sheet.layoutDirection;
  const size = sizeOf(options.sizes ?? {}, nodeId);
  const position =
    direction === 'down'
      ? { x: node.position.x + size.width + SIBLING_GAP, y: node.position.y }
      : { x: node.position.x, y: node.position.y + size.height + SIBLING_GAP };
  const sibling = makeNode(options.type ?? node.type, options.label ?? '', position);
  sheet.nodes.push(sibling);
  return sibling.id;
}

/** Give a decision its first two branches, labelled Yes and No. Returns [yesId, noId]. */
export function addDecisionBranches(
  sheet: SheetData,
  decisionId: string,
  options: AddOptions = {},
): [string, string] {
  const yes = addChild(sheet, decisionId, {
    ...options,
    type: options.type ?? 'process',
    edgeLabel: 'Yes',
  });
  const no = addChild(sheet, decisionId, {
    ...options,
    type: options.type ?? 'process',
    edgeLabel: 'No',
  });
  return [yes, no];
}

export function isDecision(node: FlowNodeData | undefined): boolean {
  return node?.type === 'decision' || node?.type === 'hubspot.branch';
}

/** Remove nodes (with their connectors) and edges. Nodes inside a removed container are kept. */
export function deleteElements(
  sheet: SheetData,
  nodeIds: Iterable<string>,
  edgeIds: Iterable<string> = [],
): void {
  const nodes = new Set(nodeIds);
  const edges = new Set(edgeIds);
  sheet.nodes = sheet.nodes.filter((n) => !nodes.has(n.id));
  for (const n of sheet.nodes) {
    if (n.parentId && nodes.has(n.parentId)) delete n.parentId;
  }
  sheet.edges = sheet.edges.filter(
    (e) => !edges.has(e.id) && !nodes.has(e.source) && !nodes.has(e.target),
  );
}

/** Remove links to sheets that don't exist, e.g. after pasting into another workbook. */
export function dropMissingSheetLinks(sheet: SheetData, sheetIds: Set<string>): void {
  for (const n of sheet.nodes) {
    if (n.linkToSheetId && !sheetIds.has(n.linkToSheetId)) delete n.linkToSheetId;
  }
}
