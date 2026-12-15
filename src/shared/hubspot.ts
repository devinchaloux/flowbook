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
