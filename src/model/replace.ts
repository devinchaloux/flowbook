import {
  HUBSPOT_LIMITS,
  LIMITS,
  type FlowbookFile,
  type FlowEdgeData,
  type FlowNodeData,
} from '../format';

/**
 * Find and replace, e.g. after a property or a team is renamed. It covers what people type:
 * labels, notes, open questions, HubSpot fields and connector labels. Choices from a list (a
 * step's action, or its kind of delay) and web links are left alone.
 */

/** The fields covered, each with the longest text it takes. */
const { label, details, internalNotes, openQuestion } = LIMITS;
const NODE_LIMITS = { label, details, internalNotes, openQuestion };
const { actionType: _choice, ...HUBSPOT_TEXT } = HUBSPOT_LIMITS;
void _choice;

const keysOf = <T extends object>(o: T) => Object.keys(o) as (keyof T)[];

/** "contact" to "contacts", "company" to "companies". A word already ending in "s" stays. */
function pluralOf(text: string): string {
  if (!/\p{L}$/u.test(text)) return text;
  if (/[^aeiou]y$/i.test(text)) return `${text.slice(0, -1)}ies`;
  if (/(ss|us|x|z|ch|sh)$/i.test(text)) return `${text}es`;
  return /s$/i.test(text) ? text : `${text}s`;
}

const isUpper = (s: string) => s.length > 1 && s === s.toUpperCase() && s !== s.toLowerCase();
const isLower = (s: string) => s === s.toLowerCase();
/** Words such as "Lead" or "lead", rather than "SMB" or "HubSpot". */
const isPlain = (s: string) => /^(\p{Lu}?\p{Ll}*(\P{L}+|$))+$/u.test(s);

/**
 * The new text in the capitals of the text it replaces, where those differ from what was
 * typed: "contact" to "company" also turns "Contact" into "Company" and "CONTACT" into
 * "COMPANY". Names such as "SMB" keep theirs.
 */
function inCaseOf(found: string, query: string, to: string): string {
  if (found === query) return to;
  if (isUpper(found)) return to.toUpperCase();
  if (isLower(found)) return isPlain(to) ? to.toLowerCase() : to;
  return isLower(query) ? to.charAt(0).toUpperCase() + to.slice(1) : to;
}

/** Puts the new text in place of the old. */
type Swap = (text: string) => string;

/**
 * Whole words only, so changing "contact" leaves "Last contacted" alone, in any capitals, and
 * in the plural too ("contacts" becomes "companies"). Null for a blank query.
 */
function swapFor(query: string, to: string): Swap | null {
  const q = query.trim();
  if (!q) return null;
  const many = pluralOf(q);
  const exact = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const before = /^\p{L}/u.test(q) ? '(?<!\\p{L})' : '';
  const after = /\p{L}$/u.test(q) ? '(?!\\p{L})' : '';
  const pattern = new RegExp(`${before}(?:${exact(many)}|${exact(q)})${after}`, 'giu');
  return (text) =>
    // As a function, so "$&" in the new text is only text.
    text.replace(pattern, (found) =>
      found.length === many.length && many !== q
        ? inCaseOf(found, many, pluralOf(to))
        : inCaseOf(found, q, to),
    );
}

/** The new text, or null when nothing changes or the result is too long to save. */
function replaced(text: string | undefined, swap: Swap, limit: number) {
  if (!text) return null;
  const next = swap(text);
  return next === text || next.length > limit ? null : next;
}

/** Replace in one step, in place. Returns whether anything changed. */
function replaceInNode(node: FlowNodeData, swap: Swap): boolean {
  let changed = false;
  for (const key of keysOf(NODE_LIMITS)) {
    const next = replaced(node[key], swap, NODE_LIMITS[key]);
    if (next === null) continue;
    changed = true;
    // An optional note left with nothing in it leaves the file.
    if (next || key === 'label' || key === 'details') node[key] = next;
    else delete node[key];
  }
  for (const key of keysOf(HUBSPOT_TEXT)) {
    const next = replaced(node.hubspot?.[key], swap, HUBSPOT_TEXT[key]);
    if (next === null) continue;
    changed = true;
    if (next) node.hubspot![key] = next;
    else delete node.hubspot![key];
  }
  return changed;
}

function replaceInEdge(edge: FlowEdgeData, swap: Swap): boolean {
  const next = replaced(edge.label, swap, LIMITS.edgeLabel);
  if (next === null) return false;
  if (next) edge.label = next;
  else delete edge.label;
  return true;
}

/** Whether a step has the text somewhere it can be replaced. */
export function canReplaceIn(node: FlowNodeData, query: string): boolean {
  // Any other text will do: this only looks for a change.
  const swap = swapFor(query, '\u0000');
  if (!swap) return false;
  return [
    ...keysOf(NODE_LIMITS).map((key) => node[key]),
    ...keysOf(HUBSPOT_TEXT).map((key) => node.hubspot?.[key]),
  ].some((text) => !!text && swap(text) !== text);
}

/** Replace in one step of the workbook. Returns whether anything changed. */
export function replaceInStep(
  file: FlowbookFile,
  at: { sheetId: string; nodeId: string },
  query: string,
  to: string,
): boolean {
  const swap = swapFor(query, to);
  const node = file.sheets.find((s) => s.id === at.sheetId)?.nodes.find((n) => n.id === at.nodeId);
  return !!swap && !!node && replaceInNode(node, swap);
}

export interface Replaced {
  steps: number;
  connectors: number;
}

/**
 * Replace on every sheet, or only in some steps and the connectors between them. Returns how
 * many steps and connectors changed.
 */
export function replaceEverywhere(
  file: FlowbookFile,
  query: string,
  to: string,
  only?: { sheetId: string; nodes: ReadonlySet<string> } | null,
): Replaced {
  const swap = swapFor(query, to);
  const count: Replaced = { steps: 0, connectors: 0 };
  if (!swap) return count;
  const covered = (id: string) => !only || only.nodes.has(id);
  for (const sheet of file.sheets) {
    if (only && only.sheetId !== sheet.id) continue;
    for (const node of sheet.nodes)
      if (covered(node.id) && replaceInNode(node, swap)) count.steps++;
    for (const edge of sheet.edges)
      if (covered(edge.source) && covered(edge.target) && replaceInEdge(edge, swap))
        count.connectors++;
  }
  return count;
}
