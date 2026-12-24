import type { FlowNodeData, SheetData } from '../format';
import { deleteElements } from './deleteSteps';
import {
  canLead,
  childrenOf,
  connect,
  descendantsOf,
  findNode,
  isDecision,
  parentsOf,
} from './graph';

/** Where a dragged step is let go on a Tidy sheet: on a connector or a step, or before one. */
export type DropSpot = { kind: 'edge' | 'onto' | 'before'; id: string };

/**
 * Whether a step can be lifted out of the flow by itself, with the flow closing up behind it:
 * at most one connector in and one out. A trigger always comes first, so it stays.
 */
export function canMoveAlone(sheet: SheetData, id: string): boolean {
  const node = findNode(sheet, id);
  if (!node || node.type === 'container' || node.type === 'hubspot.trigger') return false;
  const into = sheet.edges.filter((e) => e.target === id);
  const out = sheet.edges.filter((e) => e.source === id);
  return into.length <= 1 && out.length <= 1;
}

/**
 * The place in the flow a spot stands for, when only the step itself moves there: on a
 * connector, at the end of its own run, or at the start of it. A step dropped on one that
 * goes on to a single next step goes between the two. Null when the spot means something else.
 */
export function placeInRun(sheet: SheetData, id: string, spot: DropSpot): DropSpot | null {
  if (spot.id === id || !canMoveAlone(sheet, id)) return null;
  if (spot.kind === 'edge') {
    const edge = sheet.edges.find((e) => e.id === spot.id);
    if (!edge || edge.source === id || edge.target === id) return null;
    return canLead(sheet, id, edge.target) ? spot : null;
  }
  const target = findNode(sheet, spot.id);
  if (!target) return null;
  if (spot.kind === 'before') {
    const starts = target.type !== 'hubspot.trigger' && !parentsOf(sheet, target.id).length;
    return starts && descendantsOf(sheet, target.id).has(id) ? spot : null;
  }
  // A question's steps are its answers, so a drop on one means another answer.
  if (isDecision(target)) return null;
  const next = childrenOf(sheet, target.id);
  if (next.length === 1 && next[0] !== id && canLead(sheet, id, next[0]!))
    return { kind: 'edge', id: sheet.edges.find((e) => e.source === target.id)!.id };
  return !next.length && descendantsOf(sheet, id).has(target.id) ? spot : null;
}

/**
 * Move one step to a place from `placeInRun`. What led to it leads on to what followed it, as
 * when a step is deleted, and a connector it lands on keeps its label ("Yes") on the way in.
 */
export function moveInRun(sheet: SheetData, id: string, place: DropSpot): boolean {
  const node = findNode(sheet, id);
  if (!node || !placeInRun(sheet, id, place)) return false;
  const step: FlowNodeData = { ...node };
  deleteElements(sheet, [id]);
  const insert = (at: string, offset: 0 | 1) =>
    sheet.nodes.splice(sheet.nodes.findIndex((n) => n.id === at) + offset, 0, step);
  if (place.kind === 'edge') {
    const edge = sheet.edges.find((e) => e.id === place.id)!;
    const target = edge.target;
    insert(target, 0);
    edge.target = id;
    const onward = connect(sheet, id, target);
    if (onward && edge.style) onward.style = { ...edge.style };
  } else if (place.kind === 'onto') {
    insert(place.id, 1);
    connect(sheet, place.id, id);
  } else {
    insert(place.id, 0);
    connect(sheet, id, place.id);
  }
  return true;
}
