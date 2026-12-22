import {
  newId,
  type ContainerStyle,
  type FlowNodeData,
  type LayoutDirection,
  type SheetData,
} from '../format';
import { sizeOf, type Size, type Sizes } from './graph';

/**
 * Containers: groups and swimlanes. A step belongs to a container when its `parentId` names
 * one. Containers don't nest (one level keeps diagrams readable), and positions in the file
 * are always absolute, so a container never moves its steps' coordinates around.
 */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const DEFAULT_CONTAINER_SIZE: Size = { width: 320, height: 200 };

/**
 * Space between a container's edge and its steps. Groups, and lanes in a top-to-bottom flow,
 * have their title on top; lanes in a left-to-right flow have it on a rail down the left.
 * The top leaves room for the title and, under it, the label of a connector coming in from
 * above (labels sit just over the step they lead to).
 */
export function paddingOf(style: ContainerStyle | undefined, direction: LayoutDirection) {
  return style === 'lane' && direction === 'right'
    ? { top: 20, right: 24, bottom: 20, left: 56 }
    : { top: 66, right: 24, bottom: 24, left: 24 };
}

export function isContainer(node: FlowNodeData | undefined): boolean {
  return node?.type === 'container';
}

/** The container a step is in, if any. A parentId naming anything else counts as none. */
export function containerIdOf(sheet: SheetData, node: FlowNodeData): string | undefined {
  if (!node.parentId || isContainer(node)) return undefined;
  const parent = sheet.nodes.find((n) => n.id === node.parentId);
  return isContainer(parent) ? parent!.id : undefined;
}

/** Each container's steps, in sheet order. */
export function membersByContainer(sheet: SheetData): Map<string, string[]> {
  const members = new Map<string, string[]>();
  const containers = new Set(sheet.nodes.filter(isContainer).map((n) => n.id));
  for (const id of containers) members.set(id, []);
  for (const node of sheet.nodes) {
    if (node.parentId && containers.has(node.parentId) && !isContainer(node)) {
      members.get(node.parentId)!.push(node.id);
    }
  }
  return members;
}

export function storedRect(node: FlowNodeData): Rect {
  const size = node.size ?? DEFAULT_CONTAINER_SIZE;
  return { x: node.position.x, y: node.position.y, width: size.width, height: size.height };
}

function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

/** The box around a container's steps, with room for its title. */
export function membersRect(
  sheet: SheetData,
  ids: string[],
  sizes: Sizes,
  style: ContainerStyle | undefined,
): Rect | null {
  let rect: Rect | null = null;
  for (const id of ids) {
    const node = sheet.nodes.find((n) => n.id === id);
    if (!node) continue;
    const s = sizeOf(sizes, id);
    const r = { x: node.position.x, y: node.position.y, width: s.width, height: s.height };
    rect = rect ? union(rect, r) : r;
  }
  if (!rect) return null;
  const pad = paddingOf(style, sheet.layoutDirection);
  return {
    x: rect.x - pad.left,
    y: rect.y - pad.top,
    width: rect.width + pad.left + pad.right,
    height: rect.height + pad.top + pad.bottom,
  };
}

/** Where each container is drawn: its own box, grown to hold all its steps. */
export function containerRects(sheet: SheetData, sizes: Sizes): Map<string, Rect> {
  const rects = new Map<string, Rect>();
  for (const [id, members] of membersByContainer(sheet)) {
    const node = sheet.nodes.find((n) => n.id === id)!;
    const around = membersRect(sheet, members, sizes, node.containerStyle);
    rects.set(id, around ? union(storedRect(node), around) : storedRect(node));
  }
  return rects;
}

/** Save the drawn boxes, so the file matches what people see. */
export function growContainers(sheet: SheetData, sizes: Sizes): void {
  const rects = containerRects(sheet, sizes);
  for (const node of sheet.nodes) {
    const r = rects.get(node.id);
    if (!r) continue;
    const stored = storedRect(node);
    if (
      r.x === stored.x &&
      r.y === stored.y &&
      r.width === stored.width &&
      r.height === stored.height
    )
      continue;
    node.position = { x: Math.round(r.x), y: Math.round(r.y) };
    node.size = { width: Math.round(r.width), height: Math.round(r.height) };
  }
}

/**
 * Put steps in a new container drawn around them. Containers in the selection are left out.
 * Returns the new container's id, or null if there was nothing to group.
 */
export function groupNodes(
  sheet: SheetData,
  ids: string[],
  sizes: Sizes,
  style: ContainerStyle = 'group',
  label = '',
): string | null {
  const chosen = new Set(ids);
  const members = sheet.nodes.filter((n) => chosen.has(n.id) && !isContainer(n)).map((n) => n.id);
  const rect = membersRect(sheet, members, sizes, style);
  if (!rect) return null;
  const container: FlowNodeData = {
    id: newId(),
    type: 'container',
    label,
    details: '',
    position: { x: Math.round(rect.x), y: Math.round(rect.y) },
    size: { width: Math.round(rect.width), height: Math.round(rect.height) },
    ...(style === 'lane' ? { containerStyle: 'lane' as const } : {}),
  };
  for (const node of sheet.nodes) if (members.includes(node.id)) node.parentId = container.id;
  // Containers go first, so they are drawn behind steps.
  sheet.nodes.unshift(container);
  return container.id;
}

/** Remove containers, keeping their steps where they are. */
export function ungroup(sheet: SheetData, containerIds: string[]): void {
  const ids = new Set(
    containerIds.filter((id) => isContainer(sheet.nodes.find((n) => n.id === id))),
  );
  sheet.nodes = sheet.nodes.filter((n) => !ids.has(n.id));
  for (const n of sheet.nodes) if (n.parentId && ids.has(n.parentId)) delete n.parentId;
  sheet.edges = sheet.edges.filter((e) => !ids.has(e.source) && !ids.has(e.target));
}

function contains(r: Rect, x: number, y: number) {
  return x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;
}

/**
 * After dragging steps: a step dropped inside a container joins it, and a step dropped
 * outside its container's saved box leaves it. The smallest container under a step wins.
 * `drawn` is the sheet as it is on screen, where that differs. Returns true if anything
 * changed.
 */
export function updateMembership(
  sheet: SheetData,
  movedIds: string[],
  sizes: Sizes,
  drawn: SheetData = sheet,
): boolean {
  const containers = drawn.nodes.filter(isContainer);
  let changed = false;
  for (const id of movedIds) {
    const node = sheet.nodes.find((n) => n.id === id);
    if (!node || isContainer(node)) continue;
    const s = sizeOf(sizes, id);
    const at = (drawn.nodes.find((n) => n.id === id) ?? node).position;
    const cx = at.x + s.width / 2;
    const cy = at.y + s.height / 2;
    const target = containers
      .map((c) => ({ id: c.id, rect: storedRect(c) }))
      .filter((c) => contains(c.rect, cx, cy))
      .sort((a, b) => a.rect.width * a.rect.height - b.rect.width * b.rect.height)[0];
    const current = containerIdOf(sheet, node);
    if (target?.id === current) continue;
    if (target) node.parentId = target.id;
    else delete node.parentId;
    changed = true;
  }
  return changed;
}

/** Move a step into a container (or out, with null), placing it inside the box on Freeform sheets. */
export function setContainer(
  sheet: SheetData,
  nodeId: string,
  containerId: string | null,
  sizes: Sizes,
  place: boolean,
): void {
  const node = sheet.nodes.find((n) => n.id === nodeId);
  if (!node || isContainer(node)) return;
  if (!containerId) {
    delete node.parentId;
    return;
  }
  const container = sheet.nodes.find((n) => n.id === containerId);
  if (!isContainer(container)) return;
  node.parentId = containerId;
  if (!place) return;
  const rect = containerRects(sheet, sizes).get(containerId) ?? storedRect(container!);
  const pad = paddingOf(container!.containerStyle, sheet.layoutDirection);
  const s = sizeOf(sizes, nodeId);
  const inside =
    node.position.x >= rect.x &&
    node.position.y >= rect.y &&
    node.position.x + s.width <= rect.x + rect.width &&
    node.position.y + s.height <= rect.y + rect.height;
  if (!inside) node.position = { x: rect.x + pad.left, y: rect.y + rect.height };
}

/** Lanes in reading order: top to bottom for left-to-right flows, left to right otherwise. */
export function lanesOf(sheet: SheetData): FlowNodeData[] {
  const across = sheet.layoutDirection === 'right' ? 'y' : 'x';
  return sheet.nodes
    .filter((n) => isContainer(n) && n.containerStyle === 'lane')
    .sort((a, b) => a.position[across] - b.position[across]);
}

/** Containers first (drawn behind), each followed by nothing else changing order. */
export function containersFirst(sheet: SheetData): void {
  const containers = sheet.nodes.filter(isContainer);
  if (sheet.nodes.slice(0, containers.length).every(isContainer)) return;
  sheet.nodes = [...containers, ...sheet.nodes.filter((n) => !isContainer(n))];
}
