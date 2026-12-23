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

/** What to replace, ignoring upper and lower case as Find does. Null for a blank query. */
function patternFor(query: string): RegExp | null {
  const q = query.trim();
  return q ? new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi') : null;
}

/** Text with the query replaced, or null when it isn't there or the result is too long to save. */
function replaced(text: string | undefined, pattern: RegExp, to: string, limit: number) {
  if (!text) return null;
  // As a function, so "$&" in the new text is only text.
  const next = text.replace(pattern, () => to);
  return next === text || next.length > limit ? null : next;
}

/** Replace in one step, in place. Returns whether anything changed. */
function replaceInNode(node: FlowNodeData, pattern: RegExp, to: string): boolean {
  let changed = false;
  for (const key of keysOf(NODE_LIMITS)) {
    const next = replaced(node[key], pattern, to, NODE_LIMITS[key]);
    if (next === null) continue;
    changed = true;
    // An optional note left with nothing in it leaves the file.
    if (next || key === 'label' || key === 'details') node[key] = next;
    else delete node[key];
  }
  for (const key of keysOf(HUBSPOT_TEXT)) {
    const next = replaced(node.hubspot?.[key], pattern, to, HUBSPOT_TEXT[key]);
    if (next === null) continue;
    changed = true;
    if (next) node.hubspot![key] = next;
    else delete node.hubspot![key];
  }
  return changed;
}

function replaceInEdge(edge: FlowEdgeData, pattern: RegExp, to: string): boolean {
  const next = replaced(edge.label, pattern, to, LIMITS.edgeLabel);
  if (next === null) return false;
  if (next) edge.label = next;
  else delete edge.label;
  return true;
}

/** Replace in one step of the workbook. Returns whether anything changed. */
export function replaceInStep(
  file: FlowbookFile,
  at: { sheetId: string; nodeId: string },
  query: string,
  to: string,
): boolean {
  const pattern = patternFor(query);
  const node = file.sheets.find((s) => s.id === at.sheetId)?.nodes.find((n) => n.id === at.nodeId);
  return !!pattern && !!node && replaceInNode(node, pattern, to);
}

export interface Replaced {
  steps: number;
  connectors: number;
}

/** Replace on every sheet. Returns how many steps and connectors changed. */
export function replaceEverywhere(file: FlowbookFile, query: string, to: string): Replaced {
  const pattern = patternFor(query);
  const count: Replaced = { steps: 0, connectors: 0 };
  if (!pattern) return count;
  for (const sheet of file.sheets) {
    for (const node of sheet.nodes) if (replaceInNode(node, pattern, to)) count.steps++;
    for (const edge of sheet.edges) if (replaceInEdge(edge, pattern, to)) count.connectors++;
  }
  return count;
}
