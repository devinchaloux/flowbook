import type { StepKind } from '../format';
import { containerRects } from '../model/containers';
import { getActiveSheet, useEditor } from '../store/editorStore';
import { canvasHandle } from './canvasHandle';
import {
  NEW_NODE_OFFSET,
  addChildOfSelection,
  addFreeNode,
  commitEditing,
  currentLabel,
  insertOnConnector,
  resumeNaming,
  setTypeOfSelection,
} from './commands';

/** Add a step of this type: after the selected step, on the selected connector, or in view. */
export function insertStep(type: StepKind) {
  const { nodes, edges } = useEditor.getState().selection;
  if (nodes.length === 1) addChildOfSelection(type);
  else if (nodes.length === 0 && edges.length === 1) insertOnConnector(edges[0]!, type);
  else addFreeNode(canvasHandle()?.center() ?? { x: 0, y: 0 }, type);
}

/**
 * The step being named, if it has no name yet and a click on a step type should change it
 * rather than add another. A blank start of a flow keeps its type: what is clicked comes next.
 */
export function blankBeingNamed(): string | null {
  const { editing } = useEditor.getState();
  if (editing?.kind !== 'node' || currentLabel('node', editing.id)?.trim()) return null;
  const type = getActiveSheet()?.nodes.find((n) => n.id === editing.id)?.type;
  return type === 'hubspot.trigger' || type === 'terminal' ? null : editing.id;
}

/** A step type was clicked while this blank step was being named: make it that, and go on. */
export function retypeBlank(id: string, type: StepKind) {
  useEditor.getState().select({ nodes: [id], edges: [] });
  setTypeOfSelection(type);
  resumeNaming();
}

/** What a step type dragged from the step bar carries. */
export const STEP_DRAG = 'application/x-flowbook-step';

/** What a new step was let go on: a step (it goes after it), a connector, or neither. */
export type NewStepSpot = { kind: 'onto' | 'edge'; id: string } | null;

/** Add a step of this type where it was let go; `at` is the pointer's place in the sheet. */
export function dropNewStep(type: StepKind, spot: NewStepSpot, at: { x: number; y: number }) {
  commitEditing();
  const sheet = getActiveSheet();
  if (!sheet) return;
  if (spot?.kind === 'edge') {
    insertOnConnector(spot.id, type);
    return;
  }
  // Let go in a group or swimlane, it goes inside.
  const box = [...containerRects(sheet, useEditor.getState().sizes)].find(
    ([, r]) => at.x >= r.x && at.x <= r.x + r.width && at.y >= r.y && at.y <= r.y + r.height,
  );
  const onto = spot?.id ?? box?.[0];
  if (onto) {
    useEditor.getState().select({ nodes: [onto], edges: [] });
    addChildOfSelection(type);
  } else addFreeNode({ x: at.x - NEW_NODE_OFFSET.x, y: at.y - NEW_NODE_OFFSET.y }, type);
}
