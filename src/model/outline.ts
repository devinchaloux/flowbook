import type { FlowNodeData, NodeType, SheetData } from '../format';
import { delayFromLabel, inferActionType } from '../shared/hubspot';
import { connect, DEFAULT_SIZE, makeNode } from './graph';

/**
 * Outline to tree: turn an indented list (from Google Docs, Notion, Slack, email or a text
 * file) into steps. Indentation makes parent and child.
 *
 *   ? Is the owner assigned?        a decision (so is a line ending in "?")
 *     Yes: Notify the owner         "Yes" labels the connector
 *     No:                           a label on its own applies to the lines under it
 *       [Action] Rotate owner       [Type] sets the step type
 *   > A note                        notes for the step above
 */

export const MAX_OUTLINE_STEPS = 500;

export interface OutlineItem {
  label: string;
  /** Null means "the sheet's usual step type". */
  type: NodeType | null;
  details: string;
  /** Label for the connector from the parent. */
  edgeLabel?: string;
  /** A "No:" line on its own: no step, its children hang from the parent with this label. */
  passThrough?: boolean;
  children: OutlineItem[];
}

const BULLET = /^(?:[-*+•●○◦■□▪▫‣⁃–—]|\d{1,3}[.)]|[a-zA-Z][.)]|[ivxIVX]{1,4}[.)])\s+/;
const CHECKBOX = /^\[[ xX]\]\s+/;
const GLYPH_DEPTH: Record<string, number> = { '○': 1, '◦': 1, '■': 2, '▪': 2, '□': 2, '▫': 2 };

const TYPE_WORDS: Record<string, 'process' | 'decision' | 'note' | 'start' | 'end' | NodeType> = {
  step: 'process',
  process: 'process',
  action: 'hubspot.action',
  decision: 'decision',
  question: 'decision',
  branch: 'hubspot.branch',
  trigger: 'hubspot.trigger',
  enroll: 'hubspot.trigger',
  enrollment: 'hubspot.trigger',
  delay: 'hubspot.delay',
  wait: 'hubspot.delay',
  goal: 'hubspot.goal',
  note: 'note',
  start: 'start',
  end: 'end',
  stop: 'end',
};

function indentOf(raw: string): number {
  let cols = 0;
  for (const ch of raw) {
    if (ch === ' ' || ch === ' ') cols += 1;
    else if (ch === '\t') cols += 4;
    else break;
  }
  return cols;
}

/** Resolve "[End]" and friends for the kind of sheet the steps land on. */
function typeFromWord(word: string, hubspot: boolean): NodeType | undefined {
  const t = TYPE_WORDS[word.toLowerCase()];
  if (!t) return undefined;
  if (t === 'start') return hubspot ? 'hubspot.trigger' : 'terminal';
  if (t === 'end') return hubspot ? 'hubspot.end' : 'terminal';
  if (t === 'decision' && hubspot) return 'hubspot.branch';
  if (t === 'process' && hubspot) return 'hubspot.action';
  return t;
}

const isDecisionType = (t: NodeType | null) => t === 'decision' || t === 'hubspot.branch';

/** Parse an outline. Returns the top-level items. */
export function parseOutline(text: string, options: { hubspot?: boolean } = {}): OutlineItem[] {
  const hubspot = !!options.hubspot;
  const lines = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((l) => l.trim() !== '');
  // Google Docs copies nested bullets as ● ○ ■ with no indentation, so use the glyph.
  const flat = lines.every((l) => indentOf(l) === 0);

  const roots: OutlineItem[] = [];
  const stack: { indent: number; item: OutlineItem }[] = [];
  let count = 0;

  for (const raw of lines) {
    let indent = indentOf(raw);
    let body = raw.trim();
    if (flat) indent += (GLYPH_DEPTH[body[0] ?? ''] ?? 0) * 4;

    // Notes: "> text" adds to the step above.
    if (body.startsWith('>')) {
      const target = stack.at(-1)?.item;
      if (target && !target.passThrough) {
        const note = body.replace(/^>\s?/, '');
        target.details = target.details ? `${target.details}\n${note}` : note;
      }
      continue;
    }

    body = body
      .replace(BULLET, '')
      .replace(CHECKBOX, '')
      .replace(/^#{1,6}\s+/, '');
    while (stack.length && stack.at(-1)!.indent >= indent) stack.pop();
    const parent = stack.at(-1)?.item;
    // Under a pass-through line, the real parent is the step above it.
    const parentStep = parent?.passThrough
      ? [...stack].reverse().find((s) => !s.item.passThrough)?.item
      : parent;

    let type: NodeType | null = null;
    let edgeLabel: string | undefined;
    let passThrough = false;

    // "Yes: Notify owner" or "No:" under a decision labels the connector.
    if (parentStep && isDecisionType(parentStep.type) && !parent?.passThrough) {
      const m = /^([^:[\]]{1,40}?):\s*(.*)$/.exec(body);
      if (m && !/^https?$/i.test(m[1]!)) {
        edgeLabel = m[1]!.trim();
        body = m[2]!.trim();
        if (!body) passThrough = true;
      }
    }

    const typed = /^\[([a-zA-Z ]{2,20})\]\s*(.*)$/.exec(body);
    if (typed) {
      const t = typeFromWord(typed[1]!.trim(), hubspot);
      if (t) {
        type = t;
        body = typed[2]!.trim();
      }
    }
    if (body.startsWith('?')) {
      type = hubspot ? 'hubspot.branch' : 'decision';
      body = body.slice(1).trim();
    } else if (type === null && body.endsWith('?')) {
      type = hubspot ? 'hubspot.branch' : 'decision';
    }

    if (!passThrough && ++count > MAX_OUTLINE_STEPS) break;
    const item: OutlineItem = {
      label: body.slice(0, 500),
      type,
      details: '',
      children: [],
      ...(edgeLabel ? { edgeLabel } : {}),
      ...(passThrough ? { passThrough } : {}),
    };
    (parent ? parent.children : roots).push(item);
    stack.push({ indent, item });
  }
  return roots;
}

/** Number of steps an outline will add. */
export function countSteps(items: OutlineItem[]): { steps: number; decisions: number } {
  let steps = 0;
  let decisions = 0;
  const walk = (list: OutlineItem[]) => {
    for (const item of list) {
      if (!item.passThrough) {
        steps++;
        if (isDecisionType(item.type)) decisions++;
      }
      walk(item.children);
    }
  };
  walk(items);
  return { steps, decisions };
}

/** Fill in what a HubSpot step's label already says: its action type, or how long to wait. */
function prefillHubspot(node: FlowNodeData) {
  const delay = delayFromLabel(node);
  if (delay) {
    node.type = 'hubspot.delay';
    if (delay.delay) node.hubspot = delay;
    return;
  }
  if (node.type === 'hubspot.action') {
    const actionType = inferActionType(node.label);
    if (actionType) node.hubspot = { actionType };
  } else if (node.type === 'hubspot.delay' && /^\d/.test(node.label)) {
    node.hubspot = { delayKind: 'fixed', delay: node.label };
  }
}

const LAYER_GAP = 80;
const SIBLING_GAP = 40;

/** Width of a subtree in sibling slots, so branches never overlap. */
function slots(item: OutlineItem): number {
  return Math.max(
    1,
    item.children.reduce((sum, c) => sum + slots(c), 0),
  );
}

/**
 * Add the outline's steps to a sheet as a tree. Without `parentId` the tree starts at
 * `origin`; with it, the top-level steps connect from that step (placed at `origin`) and go
 * one level below it. Returns the new steps' ids.
 */
export function addOutline(
  sheet: SheetData,
  items: OutlineItem[],
  options: { origin: { x: number; y: number }; parentId?: string },
): string[] {
  const hubspot = sheet.kind === 'hubspotWorkflow';
  const down = sheet.layoutDirection !== 'right';
  const firstSteps = sheet.nodes.length === 0 && !options.parentId;
  const across = (down ? DEFAULT_SIZE.width : DEFAULT_SIZE.height) + SIBLING_GAP;
  const along = (down ? DEFAULT_SIZE.height : DEFAULT_SIZE.width) + LAYER_GAP;
  const created: string[] = [];
  const nodes: FlowNodeData[] = [];

  const place = (
    list: OutlineItem[],
    parentId: string | undefined,
    depth: number,
    start: number,
    inheritedLabel?: string,
  ) => {
    let offset = start;
    for (const item of list) {
      const width = slots(item);
      if (item.passThrough) {
        place(item.children, parentId, depth, offset, item.edgeLabel);
      } else {
        const center = offset + (width - 1) / 2;
        const { x, y } = options.origin;
        const position = down
          ? { x: x + center * across, y: y + depth * along }
          : { x: x + depth * along, y: y + center * across };
        // A HubSpot sheet starts with its enrollment trigger.
        const fallback: NodeType = hubspot
          ? firstSteps && depth === 0
            ? 'hubspot.trigger'
            : 'hubspot.action'
          : 'process';
        const node = makeNode(item.type ?? fallback, item.label, position);
        if (item.details) node.details = item.details;
        prefillHubspot(node);
        nodes.push(node);
        created.push(node.id);
        if (parentId) connect(sheet, parentId, node.id, item.edgeLabel ?? inheritedLabel);
        place(item.children, node.id, depth + 1, offset);
      }
      offset += width;
    }
  };

  place(items, options.parentId, options.parentId ? 1 : 0, 0);
  sheet.nodes.push(...nodes);
  return created;
}
