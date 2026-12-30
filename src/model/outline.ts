import { LIMITS, type FlowNodeData, type NodeType, type SheetData } from '../format';
import { delayFromLabel, inferActionType, isEndLabel } from '../shared/hubspot';
import { connect, findNode, DEFAULT_SIZE, makeNode } from './graph';

/**
 * Outline to tree: turn an indented list (from Google Docs, Notion, Slack, email or a text
 * file) into steps. Lines at the outer level follow one another; indentation makes branches.
 *
 *   Trigger: Form submitted         a type and a colon, or [Trigger], sets the step type
 *   ? Is the owner assigned?        a decision (so is a line ending in "?")
 *     Yes: Notify the owner         "Yes" labels the connector
 *     No:                           a label on its own: the lines under it follow in order
 *       Rotate owner
 *       Create task
 *   Send email                      where the branches meet again
 *   > A note                        notes for the step above
 *   > Question: Which team?         an open question on the step above
 *
 * An AI assistant's answer works too: only the list in its code block is read. The instructions
 * people give one are in editor/listInstructions.ts.
 */

export const MAX_OUTLINE_STEPS = 500;

export interface OutlineItem {
  label: string;
  /** Null means "the sheet's usual step type". */
  type: NodeType | null;
  details: string;
  openQuestion?: string;
  /** Label for the connector from the parent. */
  edgeLabel?: string;
  /** A "No:" line on its own: no step, its children hang from the parent with this label. */
  passThrough?: boolean;
  /** The flow stops here: the next line in the list doesn't follow it. */
  ends?: boolean;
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
  'enrollment trigger': 'hubspot.trigger',
  delay: 'hubspot.delay',
  wait: 'hubspot.delay',
  goal: 'hubspot.goal',
  note: 'note',
  start: 'start',
  end: 'end',
  stop: 'end',
};

/** The type words that also work without brackets, as in "Trigger: Form submitted". */
const TYPE_PREFIX =
  /^(enrollment trigger|trigger|action|delay|wait|branch|decision|question|goal|start|end)\s*:\s*(\S.*)$/i;
/** Answers that label a branch however they are written: "Yes", "If no, …", "Else: …". */
const ANSWER =
  /^(?:if\s+)?(yes|no|otherwise|else)(?:\s*$|(?:\s*(?:[:,;]|->|→|=>)|\s+[–—-]\s)\s*(.*)$)/i;

/** "> Question: …" is an open question, not a note. */
const QUESTION_NOTE = /^(?:open\s+)?question\s*:\s*(?=\S)/i;

/** The lines to read: those inside a ``` code block when there is one, else all of them. */
function listLines(text: string): string[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const isFence = (l: string) => /^\s*```/.test(l);
  if (!lines.some(isFence)) return lines;
  let inside = false;
  const fenced = lines.filter((l) => {
    if (isFence(l)) inside = !inside;
    return inside && !isFence(l);
  });
  // A stray closing fence, from selecting a little too much.
  return fenced.some((l) => l.trim()) ? fenced : lines.filter((l) => !isFence(l));
}

/** One line such as "Receive invoice → Check it → Pay" is a chain: a step for each part. */
function chainLines(lines: string[]): string[] {
  if (lines.length !== 1) return lines;
  const parts = lines[0]!.split(/\s*(?:-+>|=+>|[→➔➜➡]\uFE0F?)\s*/).filter(Boolean);
  return parts.length > 2 ? parts : lines;
}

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

/** "yes" and "If yes" both read "Yes" on the connector. */
const answerLabel = (word: string) => word[0]!.toUpperCase() + word.slice(1).toLowerCase();

/**
 * Parse an outline. Returns the top-level items. `underDecision` reads them as the branches
 * of a decision that is already on the sheet.
 */
export function parseOutline(
  text: string,
  options: { hubspot?: boolean; underDecision?: boolean } = {},
): OutlineItem[] {
  const hubspot = !!options.hubspot;
  const lines = chainLines(listLines(text).filter((l) => l.trim() !== ''));
  // Google Docs copies nested bullets as ● ○ ■ with no indentation, so use the glyph.
  const flat = lines.every((l) => indentOf(l) === 0);
  const decisionType: NodeType = hubspot ? 'hubspot.branch' : 'decision';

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
        const add = (to: string | undefined, line: string) => (to ? `${to}\n${line}` : line);
        if (QUESTION_NOTE.test(note)) {
          const question = note.replace(QUESTION_NOTE, '');
          target.openQuestion = add(target.openQuestion, question).slice(0, LIMITS.openQuestion);
        } else target.details = add(target.details, note);
      }
      continue;
    }

    body = body
      .replace(BULLET, '')
      .replace(CHECKBOX, '')
      .replace(/^#{1,6}\s+/, '');
    const answer = ANSWER.exec(body);
    while (stack.length && stack.at(-1)!.indent > indent) stack.pop();
    const level = stack.at(-1);
    if (level?.indent === indent) {
      // "Yes: …" right under its question, without indentation, still belongs to it.
      if (answer && isDecisionType(level.item.type)) indent += 0.5;
      else while (stack.length && stack.at(-1)!.indent >= indent) stack.pop();
    }
    const parent = stack.at(-1)?.item;
    // Under a pass-through line, the real parent is the step above it.
    const parentStep = parent?.passThrough
      ? [...stack].reverse().find((s) => !s.item.passThrough)?.item
      : parent;

    // "If country is US" with a Yes or No under it is a question too.
    if (answer && parent && !parent.passThrough && parent.type === null) {
      parent.type = decisionType;
      parent.label = parent.label.replace(/:$/, '');
    }

    let type: NodeType | null = null;
    let edgeLabel: string | undefined;
    let passThrough = false;
    let ends = false;

    // "Yes: Notify owner" or "No:" under a decision labels the connector.
    const underDecision = parentStep
      ? isDecisionType(parentStep.type) && !parent?.passThrough
      : options.underDecision;
    if (underDecision) {
      const m = answer ? null : /^([^:[\]]{1,40}?):\s*(.*)$/.exec(body);
      if (answer) {
        edgeLabel = answerLabel(answer[1]!);
        body = (answer[2] ?? '').trim();
      } else if (m && !/^https?$/i.test(m[1]!) && !TYPE_PREFIX.test(body)) {
        edgeLabel = m[1]!.trim();
        body = m[2]!.trim();
      }
      passThrough = edgeLabel !== undefined && !body;
    }

    const typed = /^\[([a-zA-Z ]{2,20})\]\s*(.*)$/.exec(body) ?? TYPE_PREFIX.exec(body);
    if (typed) {
      const word = typed[1]!.trim().toLowerCase();
      const t = typeFromWord(word, hubspot);
      if (t) {
        type = t;
        body = typed[2]!.trim();
        ends = TYPE_WORDS[word] === 'end';
      }
    } else if (isEndLabel(body)) {
      type = hubspot ? 'hubspot.end' : 'terminal';
      ends = true;
    }
    if (body.startsWith('?')) {
      type = decisionType;
      body = body.slice(1).trim();
    } else if (type === null && body.endsWith('?')) {
      type = decisionType;
    }

    if (!passThrough && ++count > MAX_OUTLINE_STEPS) break;
    const item: OutlineItem = {
      label: body.slice(0, 500),
      type,
      details: '',
      children: [],
      ...(edgeLabel ? { edgeLabel } : {}),
      ...(passThrough ? { passThrough } : {}),
      ...(ends ? { ends } : {}),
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
export function prefillHubspot(node: FlowNodeData) {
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

/** Whether the lines under an item follow one another, rather than each being a branch. */
function inOrder(item: OutlineItem, hubspot: boolean): boolean {
  if (item.passThrough) return true;
  // "Yes: Assign to team A" with more lines under it: that branch's next steps.
  if (item.edgeLabel && !isDecisionType(item.type)) return true;
  // In HubSpot only a branch splits the flow, so lines under any other step are its next steps.
  return hubspot && !isDecisionType(item.type);
}

/** Room a list of items needs, in steps across and along, so branches never overlap. */
function room(
  items: OutlineItem[],
  ordered: boolean,
  hubspot: boolean,
): { across: number; along: number } {
  let across = 0;
  let along = 0;
  for (const item of items) {
    const under = room(item.children, inOrder(item, hubspot), hubspot);
    const own = under.along + (item.passThrough ? 0 : 1);
    across = ordered ? Math.max(across, under.across, 1) : across + Math.max(under.across, 1);
    along = ordered ? along + own : Math.max(along, own);
  }
  return { across, along };
}

/** A step the next line in the list follows, with the label of the connector to it. */
interface Loose {
  id: string;
  label?: string;
}

/**
 * Add the outline's steps to a sheet. Lines at the outer level follow one another, and after a
 * decision the branches meet again at the next line, except the ones that end. A goal or a
 * note at the outer level stands on its own. Without `parentId` the flow starts at `origin`;
 * with it, it goes on from that step (placed at `origin`), or, when that is a decision, each
 * outer line is one of its branches. Returns the new steps' ids.
 */
export function addOutline(
  sheet: SheetData,
  items: OutlineItem[],
  options: { origin: { x: number; y: number }; parentId?: string },
): string[] {
  const parent = options.parentId ? sheet.nodes.find((n) => n.id === options.parentId) : undefined;
  const hubspot = sheet.kind === 'hubspotWorkflow' || !!parent?.type.startsWith('hubspot.');
  const down = sheet.layoutDirection !== 'right';
  const firstSteps = sheet.nodes.length === 0 && !options.parentId;
  const acrossStep = (down ? DEFAULT_SIZE.width : DEFAULT_SIZE.height) + SIBLING_GAP;
  const alongStep = (down ? DEFAULT_SIZE.height : DEFAULT_SIZE.width) + LAYER_GAP;
  const nodes: FlowNodeData[] = [];
  const goals = items.filter((i) => i.type === 'hubspot.goal' || i.type === 'note');

  const add = (item: OutlineItem, depth: number, center: number): string => {
    const { x, y } = options.origin;
    const position = down
      ? { x: x + center * acrossStep, y: y + depth * alongStep }
      : { x: x + depth * alongStep, y: y + center * acrossStep };
    // A HubSpot sheet starts with its enrollment trigger.
    const first = firstSteps && depth === 0 && !nodes.length;
    const fallback: NodeType = hubspot ? (first ? 'hubspot.trigger' : 'hubspot.action') : 'process';
    const node = makeNode(item.type ?? fallback, item.label, position);
    if (item.details) node.details = item.details;
    if (item.openQuestion) node.openQuestion = item.openQuestion;
    prefillHubspot(node);
    nodes.push(node);
    sheet.nodes.push(node);
    return node.id;
  };

  /** Place items after `from`. Returns what the next line after them follows. */
  const place = (
    list: OutlineItem[],
    from: Loose[],
    ordered: boolean,
    depth: number,
    start: number,
  ): Loose[] => {
    const width = room(list, ordered, hubspot).across;
    let offset = start;
    let level = depth;
    let open = from;
    const branchEnds: Loose[] = [];
    for (const item of list) {
      const under = inOrder(item, hubspot);
      const size = room([item], ordered, hubspot);
      const at = ordered ? start + (width - size.across) / 2 : offset;
      const before = item.edgeLabel ? open.map((o) => ({ ...o, label: item.edgeLabel })) : open;
      let after: Loose[];
      if (item.passThrough) {
        after = place(item.children, before, under, level, at);
      } else {
        const id = add(item, level, at + (size.across - 1) / 2);
        for (const o of before) connect(sheet, o.id, id, o.label);
        // Nothing leads to a trigger. Two in a row are two ways into the same workflow.
        const alsoStarts =
          item.type === 'hubspot.trigger'
            ? before.filter((o) => findNode(sheet, o.id)?.type === 'hubspot.trigger')
            : [];
        // A note beside the flow doesn't carry it on.
        if (ordered && item.type === 'note') continue;
        after = place(item.children, [...alsoStarts, { id }], under, level + 1, at);
        if (item.ends && !item.children.length) after = [];
        else after = [...after, ...missingAnswer(item, id)];
      }
      if (ordered) {
        open = after;
        level += size.along;
      } else {
        branchEnds.push(...after);
        offset += size.across;
      }
    }
    return ordered ? open : list.length ? branchEnds : from;
  };

  const flow = items.filter((i) => !goals.includes(i));
  const branches = isDecisionType(parent?.type ?? null);
  place(flow, parent ? [{ id: parent.id }] : [], !branches, parent ? 1 : 0, 0);
  let beside = room(flow, !branches, hubspot).across;
  for (const goal of goals) {
    place([goal], [], true, parent ? 1 : 0, beside);
    beside += room([goal], true, hubspot).across;
  }
  return nodes.map((n) => n.id);
}

/** A question with only a Yes (or only a No) goes straight on to the next line for the other. */
function missingAnswer(item: OutlineItem, id: string): Loose[] {
  if (!isDecisionType(item.type) || item.children.length !== 1) return [];
  const [only] = item.children;
  if (only!.edgeLabel === 'Yes') return [{ id, label: 'No' }];
  if (only!.edgeLabel === 'No') return [{ id, label: 'Yes' }];
  return [];
}
