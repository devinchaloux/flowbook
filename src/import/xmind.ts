import {
  createSheet,
  LIMITS,
  newId,
  type FlowEdgeData,
  type FlowNodeData,
  type HubspotFieldsData,
  type NodeType,
  type PaletteColor,
  type SheetData,
  type SymbolKind,
} from '../format';
import { makeNode } from '../model/graph';
import { prefillHubspot } from '../model/outline';
import { inferActionType, isEndLabel } from '../shared/hubspot';
import type { Lost } from './lost';
import { readZipText } from './zip';

/**
 * Xmind maps as sheets. Each topic becomes a step, connected to the topic it hangs from, and each
 * map a sheet. Topics keep their words and their order; what they say decides the kind of step,
 * the way it does in a pasted list:
 *
 *   - From "Trigger: …" or "Enrollment criteria: …" on, topics are HubSpot steps, in a box of
 *     their own. The topics that only lead up to the trigger, such as "Title: …" and "Type: …",
 *     name the box and fill in the trigger (see workflowAt).
 *   - "If/then …", or a topic with a "Yes" or "No" under it, is a question.
 *   - A "Yes" or "No" with more under it becomes the label on the connector.
 *
 * Files from Xmind 2020 and later hold their maps as JSON, in content.json.
 */

export const isXmindName = (name: string) => /\.xmind$/i.test(name);

export interface XmindImport {
  sheets: SheetData[];
  lost: Lost;
}

/** What is read from a topic. It comes from a file, so anything can be missing or odd. */
interface Topic {
  id?: string;
  title?: string;
  titleUnedited?: boolean;
  attributedTitle?: { text?: string; 'fo:text-decoration'?: string }[];
  structureClass?: string;
  branch?: string;
  href?: string;
  labels?: string[];
  markers?: unknown[];
  image?: unknown;
  notes?: { plain?: { content?: string } };
  style?: { properties?: Record<string, string | undefined> };
  children?: { attached?: Topic[]; detached?: Topic[]; summary?: Topic[]; callout?: Topic[] };
  boundaries?: { range?: string; title?: string }[];
  summaries?: { range?: string; topicId?: string }[];
}

interface XmindSheet {
  title?: string;
  rootTopic?: Topic;
  relationships?: { end1Id?: string; end2Id?: string; title?: string }[];
}

const CANT_READ = 'Flowbook can’t read this Xmind file. It may be damaged.';

/** Read an .xmind file. Throws an error whose message can be shown as it is. */
export async function readXmind(data: ArrayBuffer): Promise<XmindImport> {
  let content: string | null;
  let manifest: string | null;
  let old: string | null = null;
  try {
    content = await readZipText(data, 'content.json');
    manifest = await readZipText(data, 'manifest.json');
    if (content === null) old = await readZipText(data, 'content.xml');
  } catch (cause) {
    throw new Error(CANT_READ, { cause });
  }
  if (manifest?.includes('"encryption-data"'))
    throw new Error(
      'This Xmind file has a password. Remove the password in Xmind, save it, and try again.',
    );
  if (old !== null)
    throw new Error(
      'This file is from an older Xmind. Open it in the current Xmind, save it, and try again.',
    );
  let maps: unknown;
  try {
    maps = JSON.parse(content ?? '');
  } catch (cause) {
    throw new Error(CANT_READ, { cause });
  }
  const read = Array.isArray(maps) ? (maps as XmindSheet[]).filter((m) => m?.rootTopic) : [];
  if (!read.length) throw new Error(CANT_READ);
  return convertXmind(read);
}

export function convertXmind(maps: XmindSheet[]): XmindImport {
  const lost: Lost = new Map();
  const sheets = maps.map((m, i) =>
    createSheet(clean(m.title).slice(0, LIMITS.sheetTitle) || `Sheet ${i + 1}`),
  );
  // Topics can link to a topic on another map: that becomes a link to its sheet.
  const sheetOf = new Map<string, string>();
  maps.forEach((m, i) =>
    everyTopic(m.rootTopic!, (t) => void (t.id && sheetOf.set(t.id, sheets[i]!.id))),
  );
  maps.forEach((m, i) => fillSheet(sheets[i]!, m, sheetOf, lost));
  return { sheets, lost };
}

const list = <T>(value: T[] | undefined): T[] =>
  Array.isArray(value) ? value.filter((v) => typeof v === 'object' && v !== null) : [];

function everyTopic(topic: Topic, visit: (t: Topic) => void) {
  visit(topic);
  for (const kind of ['attached', 'detached', 'summary', 'callout'] as const)
    for (const child of list(topic.children?.[kind])) everyTopic(child, visit);
}

/** Text as typed, without stray spaces and runs of blank lines. */
const clean = (text: unknown): string =>
  typeof text === 'string'
    ? text
        .replace(/\r\n?/g, '\n')
        .replace(/[^\S\n]+$/gm, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
    : '';

const TRIGGER = /^(?:enrol?lment\s+)?(?:trigger|criteria)\s*:\s*/i;
const IF_THEN = /^if\s*\/\s*then\b/i;
/** Only within a workflow: elsewhere these start plenty of ordinary topics. */
const WORKFLOW_BRANCH = /^(?:if|branch)\b/i;
const ANSWER = /^(yes|no|otherwise|else)[.:]?$/i;
const OBJECT_TYPE = /^(?:object\s+)?type\s*:\s*(\S.*)$/i;
const REENROLL = /^re-?\s?enrol?lment\s*:\s*(on|off|yes|no)\b/i;
const REENROLL_ONLY = /^re-?\s?enrol?lment\s*:\s*(?:on|off|yes|no)\.?$/i;
/** Topics that describe a workflow rather than being one of its steps. */
const ABOUT = /^(?:title|name|description|note)\s*:/i;
/** "Contact owner is unknown": what has to be true, not something the workflow does. */
const CONDITION =
  /^[^:=]*?\b(?:is|are)\s+(?:not\s+)?(?:(?:un)?known|any of|none of|empty|equal)\b/i;

/** Says a workflow follows, not which one. */
const GENERIC = /^(?:automations?|workflows?)$/i;
const TITLE = /^(?:title|name)\s*:\s*/i;
const DESCRIPTION = /^(?:description|note)\s*:\s*/i;

const DIAMOND = /\.(?:diamond|rhombus)\b/;

/** Topic shapes that mean something in a flowchart. The rest are only a look. */
const SYMBOLS: [RegExp, SymbolKind][] = [
  [/\.parallelogram\b/, 'symbol.data'],
  [/\.cylinder\b/, 'symbol.database'],
];

/** A workflow, and the topics that only lead up to it. */
interface Workflow {
  trigger: Topic;
  lead: Topic[];
}

/** Where a topic is: what it hangs from, and what was said above it. */
interface Place {
  /** The step it follows, if any. */
  from?: string;
  /** For the connector to it: the "Yes" or "No" it hung from. */
  answer?: string;
  /** Under a trigger. */
  workflow: boolean;
  /** One of several under a question: a name for the branch, unless it reads as an action. */
  branch: boolean;
  /** What the topics above say about the workflow, for its trigger. */
  about: HubspotFieldsData;
  /** The trigger just above, for a "Re-enrollment: On" that comes after it. */
  trigger?: FlowNodeData;
  group?: string;
}

function fillSheet(sheet: SheetData, map: XmindSheet, sheetOf: Map<string, string>, lost: Lost) {
  const root = map.rootTopic!;
  // Org charts and trees go down the page; every other kind of map reads outward.
  sheet.layoutDirection = /org-chart|tree/.test(root.structureClass ?? '') ? 'down' : 'right';
  const groups: FlowNodeData[] = [];
  const stepOf = new Map<string, string>();
  const relations = list(map.relationships);
  const related = new Set(relations.flatMap((r) => [r.end1Id, r.end2Id]));
  const lose = (what: string) => void lost.set(what, (lost.get(what) ?? 0) + 1);

  const connect = (source: string, target: string, label = '', style?: FlowEdgeData['style']) => {
    if (source === target) return;
    if (sheet.edges.some((e) => e.source === source && e.target === target)) return;
    const text = label.slice(0, LIMITS.edgeLabel);
    sheet.edges.push({
      id: newId(),
      source,
      target,
      ...(text ? { label: text } : {}),
      ...(style ? { style } : {}),
    });
  };

  const addGroup = (title: string): string => {
    const box = makeNode('container', title.replace(/\s+/g, ' ').slice(0, LIMITS.label), {
      x: 0,
      y: 0,
    });
    groups.push(box);
    return box.id;
  };

  const titleOf = (t: Topic) =>
    t === root && t.titleUnedited ? sheet.title : clean(t.title).replace(TITLE, '');
  /** Says nothing that can't go on the trigger, and no line leads to it. */
  const canFold = (t: Topic) => isPlain(t, { notes: true }) && !related.has(t.id);

  /** The workflow this topic leads to and nothing else, if there is one. */
  const workflowAt = (topic: Topic): Workflow | null => {
    const lead: Topic[] = [];
    for (let at = topic; ;) {
      const under = list(at.children?.attached);
      if (TRIGGER.test(clean(at.title)) && under.length) return { trigger: at, lead };
      if (under.length !== 1 || !canFold(at)) return null;
      lead.push(at);
      at = under[0]!;
    }
  };

  /** Whether there is nothing but workflows under a topic. */
  const onlyWorkflows = (topic: Topic): boolean => {
    if (workflowAt(topic)) return true;
    const under = list(topic.children?.attached);
    return under.length > 0 && canFold(topic) && under.every(onlyWorkflows);
  };

  /** What was said above the workflows, and has no step to say it. */
  const above: string[] = [];

  /** Add a workflow that starts at its trigger, in a box with its name. */
  const addWorkflow = ({ trigger, lead }: Workflow, place: Place): string[] => {
    const titled = lead.findLast((t) => TITLE.test(clean(t.title)));
    const isName = (t: Topic) => {
      const text = clean(t.title);
      return (
        !!text && ![GENERIC, OBJECT_TYPE, REENROLL, DESCRIPTION].some((other) => other.test(text))
      );
    };
    const generic = lead.findLast((t) => GENERIC.test(clean(t.title)));
    const named = titled ?? lead.findLast(isName) ?? generic;
    const name = named ? titleOf(named) : '';
    let about: HubspotFieldsData = {};
    const notes: string[] = [];
    for (const t of lead) {
      const text = clean(t.title);
      about = { ...about, ...aboutWorkflow(text) };
      if (DESCRIPTION.test(text)) notes.push(text.replace(DESCRIPTION, ''));
      else if (t === root) above.push(titleOf(t));
      else if (t !== named && isName(t)) notes.push(titleOf(t));
      // "Re-enrollment: On, when the owner changes" says more than on or off.
      else if (REENROLL.test(text) && !REENROLL_ONLY.test(text)) notes.push(text);
      notes.push(...notesOf(t));
    }
    // Groups don't nest: inside a box from the map, the trigger's notes have the name.
    const group = place.group ?? addGroup(name);
    if (place.group && name) notes.unshift(name);
    const [id] = add(trigger, { ...place, from: undefined, about, group });
    const node = sheet.nodes.find((n) => n.id === id)!;
    node.details = [...notes, node.details].filter(Boolean).join('\n\n').slice(0, LIMITS.details);
    if (lead.some((t) => t.branch === 'folded')) node.defaultCollapsed = true;
    return [];
  };

  /** Add a topic and all that hangs from it. Returns the steps that stand for it. */
  const add = (topic: Topic, place: Place): string[] => {
    const title = clean(topic.title);
    const under = list(topic.children?.attached);
    if (!place.workflow) {
      const found = workflowAt(topic);
      if (found && (found.lead.length || !place.group)) return addWorkflow(found, place);
      if (!found && onlyWorkflows(topic)) {
        if (!GENERIC.test(title)) above.push(titleOf(topic));
        above.push(...notesOf(topic));
        return under.flatMap((t) => add(t, place));
      }
    }
    // "Re-enrollment: On" just after the trigger is on the trigger instead.
    if (place.trigger && REENROLL_ONLY.test(title) && isPlain(topic) && !related.has(topic.id)) {
      place.trigger.hubspot = { ...place.trigger.hubspot, ...aboutWorkflow(title) };
      return under.flatMap((t) => add(t, place));
    }
    const answer = ANSWER.exec(title);
    if (answer && place.branch && under.length && isPlain(topic) && !related.has(topic.id)) {
      const word = answer[1]!;
      const label = word[0]!.toUpperCase() + word.slice(1).toLowerCase();
      return under.flatMap((t) => add(t, { ...place, branch: false, answer: label }));
    }

    const { node, workflow } = stepFor(topic, title, under, place);
    if (topic === root && topic.titleUnedited) node.label = sheet.title;
    decorate(node, topic, lose);
    linkTo(node, topic, sheet.id, sheetOf, lose);
    if (topic.branch === 'folded' && under.length) node.defaultCollapsed = true;
    sheet.nodes.push(node);
    if (topic.id) stepOf.set(topic.id, node.id);
    if (place.from) connect(place.from, node.id, place.answer);

    // Boxes drawn around topics become groups. Groups don't nest: the outer one stays.
    const boxes = list(topic.boundaries);
    let group = place.group;
    for (const box of boxes.filter((b) => b.range === 'master')) {
      if (group) lose('box inside a box');
      else group = addGroup(clean(box.title));
    }
    if (group) node.parentId = group;
    const boxOf = new Map<number, string>();
    for (const box of boxes.filter((b) => b.range !== 'master')) {
      const range = rangeOf(box.range, under.length);
      if (!range.length) continue;
      if (group || range.some((i) => boxOf.has(i))) lose('box inside a box');
      else {
        const id = addGroup(clean(box.title));
        for (const i of range) boxOf.set(i, id);
      }
    }

    const question = node.type === 'decision' || node.type === 'hubspot.branch';
    const next = {
      from: node.id,
      workflow,
      branch: question && (under.length > 1 || under.some((t) => ANSWER.test(clean(t.title)))),
      about: { ...place.about, ...aboutWorkflow(title) },
      ...(node.type === 'hubspot.trigger' ? { trigger: node } : {}),
    };
    const steps = under.map((t, i) => add(t, { ...next, group: boxOf.get(i) ?? group }));

    // A summary stands beside the topics it sums up, and follows from each of them.
    for (const t of list(topic.children?.summary)) {
      const about = list(topic.summaries).find((s) => s.topicId === t.id);
      const [first] = add(t, { ...next, from: undefined, branch: false, group });
      if (!first) continue;
      const sources = rangeOf(about?.range, under.length).flatMap((i) => steps[i]!);
      for (const from of sources.length ? sources : [node.id])
        connect(from, first, '', { line: 'dashed' });
    }
    return [node.id];
  };

  const start: Place = { workflow: false, branch: false, about: {} };
  add(root, start);
  // Topics that stand on their own, wherever they were put.
  everyTopic(root, (t) => {
    for (const loose of list(t.children?.detached)) add(loose, start);
  });
  for (const r of relations) {
    const [from, to] = [stepOf.get(r.end1Id ?? ''), stepOf.get(r.end2Id ?? '')];
    if (from && to) connect(from, to, clean(r.title), { line: 'dashed' });
    else lose('line to a box');
  }
  // The map's own name goes at the top of the sheet, unless the sheet or a box says it already.
  const same = (text: string) => text.toLowerCase().replace(/\W+/g, ' ').trim();
  const said = new Set([sheet.title, ...groups.map((g) => g.label)].map(same));
  const summary = above.filter((text) => text && !said.has(same(text))).join('\n');
  if (summary) sheet.metadata.summary = summary.slice(0, LIMITS.summary);
  sheet.nodes.unshift(...groups);
  if (sheet.nodes.some((n) => n.type === 'hubspot.trigger')) sheet.kind = 'hubspotWorkflow';
}

/** Nothing on it but its title (and `notes`, if allowed), so no step is needed to hold more. */
const isPlain = (t: Topic, { notes = false } = {}) =>
  (notes || !clean(t.notes?.plain?.content)) &&
  !t.href &&
  !t.image &&
  !t.labels?.length &&
  !t.markers?.length &&
  !t.boundaries?.length &&
  !t.children?.summary?.length &&
  !t.children?.callout?.length;

/** The places a range such as "(1,3)" covers, among `count` topics. */
function rangeOf(range: string | undefined, count: number): number[] {
  const m = /^\((\d+),(\d+)\)$/.exec(range ?? '');
  if (!m) return [];
  return Array.from({ length: count }, (_, i) => i).filter((i) => i >= +m[1]! && i <= +m[2]!);
}

/** What a topic says about its workflow: the object it is for, and whether records re-enroll. */
function aboutWorkflow(title: string): HubspotFieldsData {
  const type = OBJECT_TYPE.exec(title);
  const again = REENROLL.exec(title);
  return {
    ...(type ? { objectType: type[1]!.slice(0, 100) } : {}),
    ...(again ? { reenrollment: /^(?:on|yes)$/i.test(again[1]!) } : {}),
  };
}

/** The step for a topic, with the kind of step its words and shape say it is. */
function stepFor(topic: Topic, title: string, under: Topic[], place: Place) {
  const step = (kind: NodeType | SymbolKind, label = title) =>
    makeNode(kind, label, { x: 0, y: 0 });
  const shape = topic.style?.properties?.['shape-class'] ?? '';
  const answers = under.some((t) => ANSWER.test(clean(t.title)));

  if (TRIGGER.test(title) && under.length) {
    const node = step('hubspot.trigger', title.replace(TRIGGER, '') || title);
    if (Object.keys(place.about).length) node.hubspot = { ...place.about };
    return { node, workflow: true };
  }
  const { workflow } = place;
  if (!under.length && isEndLabel(title))
    return { node: step(workflow ? 'hubspot.end' : 'terminal'), workflow };
  if (
    DIAMOND.test(shape) ||
    (under.length && (answers || IF_THEN.test(title) || (workflow && WORKFLOW_BRANCH.test(title))))
  )
    return { node: step(workflow ? 'hubspot.branch' : 'decision'), workflow };
  if (workflow) {
    const about = aboutWorkflow(title);
    if (place.trigger && about.reenrollment !== undefined)
      place.trigger.hubspot = { ...place.trigger.hubspot, ...about };
    const node = step('hubspot.action');
    prefillHubspot(node);
    const says = node.type === 'hubspot.delay' || !!inferActionType(title);
    const other =
      Object.keys(about).length > 0 || [ABOUT, ANSWER, CONDITION].some((r) => r.test(title));
    if (!says && (place.branch || other)) node.type = 'process';
    return { node, workflow };
  }
  const symbol = SYMBOLS.find(([look]) => look.test(shape))?.[1];
  return { node: step(symbol ?? 'process'), workflow };
}

/** A topic's notes, and what was crossed out on it. */
function notesOf(topic: Topic): string[] {
  const parts = [clean(topic.notes?.plain?.content)];
  // Crossing out changes what a topic says, so it is kept in words.
  const struck = list(topic.attributedTitle).filter(
    (run) => run['fo:text-decoration'] === 'line-through' && clean(run.text),
  );
  const whole = clean(struck.map((run) => run.text).join('')) === clean(topic.title);
  if (
    topic.style?.properties?.['fo:text-decoration'] === 'line-through' ||
    (struck.length && whole)
  )
    parts.push('Crossed out');
  else for (const run of struck) parts.push(`Crossed out: “${clean(run.text)}”`);
  return parts.filter(Boolean);
}

/** A topic's color, notes and other text, on its step. */
function decorate(node: FlowNodeData, topic: Topic, lose: (what: string) => void) {
  const style = topic.style?.properties ?? {};
  const color =
    (style['fill-pattern'] !== 'none' && colorFrom(style['svg:fill'], true)) ||
    colorFrom(style['border-line-color']) ||
    colorFrom(style['fo:color']);
  if (color) node.style = { color };

  const parts = notesOf(topic);
  if (node.label.length > LIMITS.label) {
    parts.unshift(node.label);
    node.label = `${node.label.slice(0, LIMITS.label - 1).trimEnd()}…`;
  }
  if (Array.isArray(topic.labels) && topic.labels.length)
    parts.push(`Labels: ${topic.labels.join(', ')}`);
  for (const callout of list(topic.children?.callout))
    everyTopic(callout, (t) => void parts.push(clean(t.title)));
  node.details = parts.filter(Boolean).join('\n\n').slice(0, LIMITS.details);

  if (topic.image) lose('picture');
  for (let i = 0; i < (topic.markers?.length ?? 0); i++) lose('icon');
}

/** A topic's link: a web page, a topic on another map, or a file inside the Xmind file. */
function linkTo(
  node: FlowNodeData,
  topic: Topic,
  sheetId: string,
  sheetOf: Map<string, string>,
  lose: (what: string) => void,
) {
  const { href } = topic;
  if (typeof href !== 'string' || !href) return;
  if (href.startsWith('xmind:#')) {
    const target = sheetOf.get(href.slice('xmind:#'.length));
    if (target && target !== sheetId) node.linkToSheetId = target;
    else lose('link within a map');
  } else if (/^https?:\/\//i.test(href) && URL.canParse(href) && href.length <= 2000) {
    node.url = new URL(href).href;
  } else if (/^(?:xap|file):/i.test(href)) lose('attached file');
  else
    node.details = [node.details, `Link: ${href}`]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, LIMITS.details);
}

/** Where each of Flowbook's colors ends, going round the color wheel. */
const HUES: [number, PaletteColor][] = [
  [15, 'red'],
  [42, 'orange'],
  [68, 'yellow'],
  [160, 'green'],
  [195, 'teal'],
  [250, 'blue'],
  [330, 'purple'],
  [360, 'red'],
];

/**
 * The closest of Flowbook's colors. Nothing for black, white and the grays that lines and text
 * have anyway; as a `fill`, gray is a choice too.
 */
export function colorFrom(hex: string | undefined, fill = false): PaletteColor | undefined {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?$/i.exec(hex ?? '');
  if (!m || m[4] === '00') return undefined;
  const [r, g, b] = [m[1]!, m[2]!, m[3]!].map((c) => parseInt(c, 16) / 255) as [
    number,
    number,
    number,
  ];
  const max = Math.max(r, g, b);
  const range = max - Math.min(r, g, b);
  if (range < 0.12 || max < 0.35) return fill && max < 0.97 ? 'neutral' : undefined;
  const sector =
    max === r ? ((g - b) / range + 6) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
  return HUES.find(([end]) => sector * 60 <= end)![1];
}
