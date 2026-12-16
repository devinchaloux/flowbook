import type { BranchKind, DelayKind, FlowNodeData, HubspotFieldsData, NodeType } from '../format';

/** What each HubSpot step type records, and how its fields read to people. */

export type HubspotKey = keyof HubspotFieldsData;

export const hubspotFieldLabels: Record<HubspotKey, string> = {
  objectType: 'Object',
  actionType: 'Action',
  property: 'Property',
  value: 'Value',
  criteria: 'Criteria',
  reenrollment: 'Re-enrollment',
  branchKind: 'Branch type',
  delayKind: 'Delay type',
  delay: 'Wait',
};

export const branchKindLabels: Record<BranchKind, string> = {
  ifThen: 'If/then',
  valueEquals: 'One path per value',
};

export const delayKindLabels: Record<DelayKind, string> = {
  fixed: 'For a set time',
  untilDate: 'Until a date',
  untilDayTime: 'Until a day or time',
};

/** Suggestions for the action type. Authors can still type anything. */
export const actionTypes = [
  'Set property',
  'Copy property value',
  'Create record',
  'Create task',
  'Send email',
  'Send internal notification',
  'Rotate owner',
  'Add to list',
  'Remove from list',
  'Webhook',
  'Custom code',
  'Enroll in another workflow',
] as const;

export type ActionType = (typeof actionTypes)[number];

/** A blank in a label pattern, for the person to fill in. */
export const BLANK = '___';

type TextKey = 'objectType' | 'property' | 'value';

/**
 * How a label for each action reads, with blanks to fill in, and the fields the blanks fill.
 * "Set property: Lead status = New" fills Property and Value.
 */
export const actionPatterns: Record<ActionType, { label: string; fields: TextKey[] }> = {
  'Set property': { label: `Set property: ${BLANK} = ${BLANK}`, fields: ['property', 'value'] },
  'Copy property value': { label: `Copy ${BLANK} to ${BLANK}`, fields: ['property', 'value'] },
  'Create record': { label: `Create ${BLANK}`, fields: ['objectType'] },
  'Create task': { label: `Create task: ${BLANK}`, fields: ['value'] },
  'Send email': { label: `Send email: ${BLANK}`, fields: ['value'] },
  'Send internal notification': { label: `Notify ${BLANK}`, fields: ['value'] },
  'Rotate owner': { label: `Rotate owner among ${BLANK}`, fields: ['value'] },
  'Add to list': { label: `Add to list: ${BLANK}`, fields: ['value'] },
  'Remove from list': { label: `Remove from list: ${BLANK}`, fields: ['value'] },
  Webhook: { label: `Webhook: ${BLANK}`, fields: ['value'] },
  'Custom code': { label: `Custom code: ${BLANK}`, fields: ['value'] },
  'Enroll in another workflow': { label: `Enroll in ${BLANK}`, fields: ['value'] },
};

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The fields a label fills in, read against its action's pattern, e.g. "Set property: Lead
 * status = New" gives Property "Lead status" and Value "New". Blanks still to fill come back
 * empty. Null when the label doesn't follow the pattern (someone wrote their own).
 */
export function fieldsFromLabel(
  actionType: string | undefined,
  label: string,
): Partial<Record<TextKey, string>> | null {
  const pattern = actionType ? actionPatterns[actionType as ActionType] : undefined;
  if (!pattern) return null;
  const parts = pattern.label.split(BLANK).map(escapeRegex);
  const source = parts.map((part, i) => (i < parts.length - 1 ? `${part}(.*?)` : part)).join('');
  // The last blank takes the rest of the label.
  const match = new RegExp(`^${source.replace(/\(\.\*\?\)$/, '(.*)')}$`, 'is').exec(label.trim());
  if (!match) return null;
  const fields: Partial<Record<TextKey, string>> = {};
  pattern.fields.forEach((key, i) => {
    const value = match[i + 1]!.trim();
    fields[key] = value === BLANK ? '' : value;
  });
  return fields;
}

/** The fields offered for each type, in order. Other fields still show once they have a value. */
export const hubspotFieldsFor: Record<NodeType, HubspotKey[]> = {
  process: [],
  decision: [],
  terminal: [],
  note: [],
  container: [],
  'hubspot.trigger': ['objectType', 'criteria', 'reenrollment'],
  'hubspot.branch': ['branchKind', 'property', 'criteria'],
  'hubspot.delay': ['delayKind', 'delay'],
  'hubspot.action': ['actionType', 'property', 'value'],
  'hubspot.goal': ['criteria'],
  'hubspot.end': [],
};

/** A field value as people read it. */
export function formatHubspotValue(key: HubspotKey, value: unknown): string {
  if (typeof value === 'boolean') return value ? 'On' : 'Off';
  if (key === 'branchKind') return branchKindLabels[value as BranchKind] ?? String(value);
  if (key === 'delayKind') return delayKindLabels[value as DelayKind] ?? String(value);
  return String(value);
}

/** Filled-in fields in display order, for the viewer's details panel. */
export function hubspotEntries(node: FlowNodeData): [HubspotKey, string][] {
  const fields = node.hubspot ?? {};
  const order = Object.keys(hubspotFieldLabels) as HubspotKey[];
  return order
    .filter((key) => fields[key] !== undefined && fields[key] !== '')
    .map((key) => [key, formatHubspotValue(key, fields[key])]);
}

/** The short line under the type name on a step, e.g. "Set property" or "2 days". */
export function hubspotSubline(node: FlowNodeData): string | undefined {
  const line = sublineFor(node);
  // Skip it when the label already says it.
  return line && !node.label.toLowerCase().includes(line.toLowerCase()) ? line : undefined;
}

function sublineFor(node: FlowNodeData): string | undefined {
  const h = node.hubspot;
  if (!h) return undefined;
  switch (node.type) {
    case 'hubspot.trigger':
      return h.objectType;
    case 'hubspot.branch':
      return h.branchKind === 'valueEquals' && h.property ? h.property : undefined;
    case 'hubspot.delay':
      return h.delay;
    case 'hubspot.action':
      return h.actionType;
    default:
      return undefined;
  }
}

/** The action type a label starts with, e.g. "Rotate owner among SMB reps" -> "Rotate owner". */
export function inferActionType(label: string): string | undefined {
  const text = label.trim().toLowerCase();
  return actionTypes.find((a) => text.startsWith(a.toLowerCase()));
}
