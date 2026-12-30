import type { BranchKind, DelayKind, FlowNodeData, HubspotFieldsData, NodeType } from '../format';

/** What each HubSpot step type records, and how its fields read to people. */

export type HubspotKey = keyof HubspotFieldsData;

/** What each field is called, unless the step's action has its own name for it. */
const hubspotFieldLabels: Record<HubspotKey, string> = {
  objectType: 'Object',
  actionType: 'Action',
  property: 'Property',
  value: 'Value',
  assignee: 'Assigned to',
  due: 'Due',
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

interface ActionField {
  key: HubspotKey;
  label: string;
  placeholder: string;
}

/**
 * The fields each action asks for, under names that fit it. Most name the one thing the action
 * needs, which is kept in `value` whatever it is called: that is where labels put it too, so
 * workbooks saved before these names existed read correctly.
 */
export const actionFields: Record<ActionType, ActionField[]> = {
  'Set property': [
    { key: 'property', label: 'Property', placeholder: 'e.g. Lifecycle stage' },
    { key: 'value', label: 'Value', placeholder: 'e.g. Marketing qualified lead' },
  ],
  'Copy property value': [
    { key: 'property', label: 'Copy from', placeholder: 'e.g. Company owner' },
    { key: 'value', label: 'Copy to', placeholder: 'e.g. Contact owner' },
  ],
  'Create record': [
    { key: 'objectType', label: 'Record type', placeholder: 'Contact, Company, Deal…' },
  ],
  'Create task': [
    { key: 'value', label: 'Title', placeholder: 'e.g. Call the new lead' },
    { key: 'assignee', label: 'Assigned to', placeholder: 'e.g. Contact owner' },
    { key: 'due', label: 'Due', placeholder: 'e.g. 1 business day after' },
  ],
  'Send email': [{ key: 'value', label: 'Email name', placeholder: 'e.g. Welcome series 1' }],
  'Send internal notification': [
    { key: 'value', label: 'Send to', placeholder: 'e.g. The sales manager' },
  ],
  'Rotate owner': [{ key: 'value', label: 'Team or users', placeholder: 'e.g. SMB reps' }],
  'Add to list': [{ key: 'value', label: 'List', placeholder: 'e.g. Newsletter subscribers' }],
  'Remove from list': [{ key: 'value', label: 'List', placeholder: 'e.g. Open leads' }],
  Webhook: [{ key: 'value', label: 'URL', placeholder: 'https://…' }],
  'Custom code': [
    { key: 'value', label: 'What it does', placeholder: 'e.g. Looks up the territory' },
  ],
  'Enroll in another workflow': [
    { key: 'value', label: 'Workflow', placeholder: 'e.g. SMB nurture' },
  ],
};

/** The step's action's own fields. None for other steps, or an action someone made up. */
function ownFields(node: FlowNodeData): ActionField[] | undefined {
  if (node.type !== 'hubspot.action') return undefined;
  const name = node.hubspot?.actionType?.trim().toLowerCase();
  const known = actionTypes.find((a) => a.toLowerCase() === name);
  return known && actionFields[known];
}

/** What a field is called on this step: a Webhook's value is its "URL". */
export function hubspotFieldLabel(node: FlowNodeData, key: HubspotKey): string {
  return ownFields(node)?.find((f) => f.key === key)?.label ?? hubspotFieldLabels[key];
}

export function hubspotPlaceholder(node: FlowNodeData, key: HubspotKey): string | undefined {
  return ownFields(node)?.find((f) => f.key === key)?.placeholder ?? placeholders[key];
}

const placeholders: Partial<Record<HubspotKey, string>> = {
  objectType: 'Contact, Company, Deal…',
  property: 'Internal name, e.g. lifecyclestage',
  value: 'e.g. Marketing qualified lead',
  delay: 'e.g. 2 days, Close date, Weekdays at 9am',
};

/** The fields to show for a step: those that fit it, plus any others that hold something. */
export function hubspotFieldsOf(node: FlowNodeData): HubspotKey[] {
  const own = ownFields(node);
  const offered = own ? ['actionType', ...own.map((f) => f.key)] : hubspotFieldsFor[node.type];
  return (Object.keys(hubspotFieldLabels) as HubspotKey[]).filter((key) => {
    const value = node.hubspot?.[key];
    return offered.includes(key) || (value !== undefined && value !== '');
  });
}

/** The fields offered for each type. An action HubSpot's list doesn't have gets general ones. */
const hubspotFieldsFor: Record<NodeType, HubspotKey[]> = {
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

/**
 * The action type a label says: by its name, as in "Rotate owner among SMB reps", or by its
 * pattern, as in "Notify the deal owner" or "Copy Company owner to Contact owner".
 */
export function inferActionType(label: string): ActionType | undefined {
  const text = label.trim().toLowerCase();
  // A sequence isn't a workflow, though the label starts the same way.
  if (/^enroll in (?:an? |the )?sequence\b/.test(text)) return undefined;
  // Nor is an association a record.
  if (/^create (?:an? )?association\b/.test(text)) return undefined;
  return (
    actionTypes.find((a) => text.startsWith(a.toLowerCase())) ??
    actionTypes.find((a) => fieldsFromLabel(a, label) !== null)
  );
}

/** A step called just "End", "Stop" or "End of the workflow" is where the flow ends. */
export function isEndLabel(label: string): boolean {
  return /^(?:end|stop)(?:\s+(?:of\s+)?(?:the\s+)?(?:workflow|flow|process))?[.!]?$/i.test(
    label.trim(),
  );
}

/** "Wait 2 days", "Delay for 1 business day": how long, or nothing for "Wait until Monday". */
const DELAY_LABEL =
  /^(?:wait|delay)(?::|\s+for)?\s+(?:((?:\d+|an?|one|two|three)\s+(?:business\s+)?(?:min|minute|hr|hour|day|week|month)s?)\b|until\b)/i;

/**
 * A HubSpot action whose label says to wait is a delay, with its time filled in. Null when it
 * isn't, or when an action was already picked for it.
 */
export function delayFromLabel(node: Pick<FlowNodeData, 'type' | 'label' | 'hubspot'>) {
  if (node.type !== 'hubspot.action' || node.hubspot?.actionType) return null;
  return delayIn(node.label);
}

/** How long a label says to wait: null when it says nothing, no time for "Wait until Monday". */
function delayIn(label: string) {
  const match = DELAY_LABEL.exec(label.trim());
  if (!match) return null;
  return match[1] ? { delayKind: 'fixed' as const, delay: match[1] } : {};
}

type ReadFields = Pick<HubspotFieldsData, 'actionType' | 'delayKind' | 'delay' | TextKey>;

/** The fields a step's label fills in by itself, or null when it says nothing about them. */
function fieldsRead(type: NodeType, label: string): ReadFields | null {
  if (type === 'hubspot.delay') return delayIn(label);
  if (type !== 'hubspot.action') return null;
  const actionType = inferActionType(label);
  return actionType ? { actionType, ...fieldsFromLabel(actionType, label) } : null;
}

const readKeys = ['actionType', 'delayKind', 'delay', 'objectType', 'property', 'value'] as const;

/**
 * A renamed step's fields, when the old label had filled them in and the new one says
 * something else: "Wait 3 days" that becomes "Wait 1 week". Null when they should stay:
 * someone set them by hand, or the new label says nothing about them.
 */
export function fieldsAfterRename(
  was: Pick<FlowNodeData, 'type' | 'label' | 'hubspot'>,
  label: string,
): HubspotFieldsData | null {
  const before = fieldsRead(was.type, was.label);
  const after = fieldsRead(was.type, label);
  if (!before || !after) return null;
  if (readKeys.some((key) => (was.hubspot?.[key] || undefined) !== (before[key] || undefined)))
    return null;
  const fields: HubspotFieldsData = { ...was.hubspot };
  for (const key of readKeys) delete fields[key];
  for (const [key, value] of Object.entries(after))
    if (value) Object.assign(fields, { [key]: value });
  return fields;
}
