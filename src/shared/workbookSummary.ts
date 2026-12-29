import type { FlowbookFile, FlowNodeData, SheetData } from '../format';
import { actionTypes, fieldsFromLabel, inferActionType, type ActionType } from './hubspot';

/**
 * What a workbook documents, gathered from its sheets and steps: the sheets themselves, every
 * property, list, email and so on that the HubSpot steps name, and the questions still open.
 * Nothing here is stored: it always matches the diagrams.
 */

export type AssetKind =
  'property' | 'list' | 'email' | 'workflow' | 'people' | 'webhook' | 'customCode';

/** Kinds in the order they are shown. */
export const assetKindNames: Record<AssetKind, string> = {
  property: 'Properties',
  list: 'Lists',
  email: 'Emails',
  workflow: 'Workflows enrolled in',
  people: 'Teams and people',
  webhook: 'Webhooks',
  customCode: 'Custom code',
};

/** A step, and where to find it. */
export interface StepRef {
  sheetId: string;
  sheetTitle: string;
  nodeId: string;
  label: string;
}

export interface AssetUse extends StepRef {
  /** What the step does with it, e.g. "Set to New". */
  how: string;
}

export interface Asset {
  kind: AssetKind;
  name: string;
  uses: AssetUse[];
}

export interface OpenQuestion extends StepRef {
  question: string;
}

const refTo = (sheet: SheetData, node: FlowNodeData): StepRef => ({
  sheetId: sheet.id,
  sheetTitle: sheet.title,
  nodeId: node.id,
  label: node.label.trim() || 'Untitled',
});

/** "Lifecycle stage", "lifecyclestage" and "lifecycle_stage" are one property. */
const keyOf = (name: string) => name.toLowerCase().replace(/[\s_-]+/g, '');

interface Named {
  kind: AssetKind;
  name: string;
  how: string;
}

/** Other ways people write an action, that its label pattern doesn't cover. */
const SPOKEN: Partial<Record<ActionType, RegExp>> = {
  'Send internal notification': /^send internal notification to\s+(?<value>.+)$/is,
  'Rotate owner': /^rotate owner to\s+(?<value>.+)$/is,
  'Set property': /^set property:?\s+(?<property>.+?)\s+to\s+(?<value>.+)$/is,
};
function spokenFields(action: ActionType | undefined, label: string) {
  const match = action && SPOKEN[action]?.exec(label.trim());
  return match ? (match.groups as { property?: string; value?: string }) : null;
}

/** What one step names in its own fields. A field left empty is read from the label. */
function namedBy(node: FlowNodeData): Named[] {
  const h = node.hubspot ?? {};
  if (node.type === 'hubspot.branch') {
    return h.property ? [{ kind: 'property', name: h.property, how: 'Checked' }] : [];
  }
  if (node.type !== 'hubspot.action') return [];
  const typed = (h.actionType ?? inferActionType(node.label))?.trim().toLowerCase();
  const action: ActionType | undefined = actionTypes.find((a) => a.toLowerCase() === typed);
  const read = fieldsFromLabel(action, node.label) ?? spokenFields(action, node.label);
  const property = h.property || read?.property || '';
  const value = h.value || read?.value || '';
  switch (action) {
    case 'Create record':
      return [];
    case 'Set property':
      return [{ kind: 'property', name: property, how: value ? `Set to ${value}` : 'Set' }];
    case 'Copy property value':
      return [
        { kind: 'property', name: property, how: value ? `Copied to ${value}` : 'Copied' },
        { kind: 'property', name: value, how: property ? `Copied from ${property}` : 'Set' },
      ];
    case 'Create task':
      return [{ kind: 'people', name: h.assignee ?? '', how: 'Gets a task' }];
    case 'Send email':
      return [{ kind: 'email', name: value, how: 'Sent' }];
    case 'Send internal notification':
      return [{ kind: 'people', name: value, how: 'Notified' }];
    case 'Rotate owner':
      return [{ kind: 'people', name: value, how: 'Assigned records' }];
    case 'Add to list':
      return [{ kind: 'list', name: value, how: 'Added to' }];
    case 'Remove from list':
      return [{ kind: 'list', name: value, how: 'Removed from' }];
    case 'Webhook':
      return [{ kind: 'webhook', name: value, how: 'Called' }];
    case 'Custom code':
      return [{ kind: 'customCode', name: value, how: 'Run' }];
    case 'Enroll in another workflow':
      return [{ kind: 'workflow', name: value, how: 'Enrolled in' }];
    default:
      // An action HubSpot's list doesn't have: its property still counts.
      return [{ kind: 'property', name: property, how: 'Used' }];
  }
}

/** The kind of thing each action's `value` names, for the actions where it names one. */
const valueKinds: Partial<Record<ActionType, AssetKind>> = {
  'Copy property value': 'property',
  'Send email': 'email',
  'Send internal notification': 'people',
  'Rotate owner': 'people',
  'Add to list': 'list',
  'Remove from list': 'list',
  'Enroll in another workflow': 'workflow',
};

/**
 * What the workbook's other steps have in a field like this one, most used first, so a
 * property or a list is called the same everywhere. For "Set property", the values that
 * property is set to elsewhere.
 */
export function usedElsewhere(file: FlowbookFile, step: FlowNodeData, key: string): string[] {
  const others = file.sheets.flatMap((s) => s.nodes).filter((n) => n.id !== step.id);
  const action = actionTypes.find((a) => a === step.hubspot?.actionType);
  const kind =
    key === 'property'
      ? 'property'
      : key === 'assignee'
        ? 'people'
        : key === 'value' && action
          ? valueKinds[action]
          : undefined;
  let names: string[] = [];
  if (kind) names = others.flatMap(namedBy).flatMap((n) => (n.kind === kind ? [n.name] : []));
  else if (key === 'value' && action === 'Set property' && step.hubspot?.property) {
    const property = keyOf(step.hubspot.property);
    names = others
      .flatMap(namedBy)
      .filter((n) => n.kind === 'property' && keyOf(n.name) === property)
      .flatMap((n) => (n.how.startsWith('Set to ') ? [n.how.slice('Set to '.length)] : []));
  }
  const found = new Map<string, { name: string; times: number }>();
  for (const name of names.map((n) => n.trim()).filter(Boolean)) {
    const same = found.get(keyOf(name)) ?? { name, times: 0 };
    found.set(keyOf(name), { ...same, times: same.times + 1 });
  }
  return [...found.values()]
    .sort((a, b) => b.times - a.times || a.name.localeCompare(b.name))
    .map((f) => f.name);
}

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Finds a name in free text as a whole, however its words are joined: "lead_status" too. */
const mentionOf = (name: string) =>
  new RegExp(
    `(?<![\\p{L}\\p{N}_])${name
      .split(/[\s_-]+/)
      .filter(Boolean)
      .map(escapeRegex)
      .join('[\\s_-]*')}(?![\\p{L}\\p{N}_])`,
    'iu',
  );

/** Steps that check something: their criteria and labels are read for names. */
const CHECKS: Partial<Record<FlowNodeData['type'], string>> = {
  'hubspot.trigger': 'In the trigger',
  'hubspot.branch': 'In the branch',
  'hubspot.delay': 'In the delay',
  'hubspot.goal': 'In the goal',
};

/**
 * Every property, list, email and so on that steps name, with each step that uses it. Criteria
 * and labels are free text, so they can't add names of their own, but they do count as a use of
 * any property or list another step names.
 */
export function assetsOf(file: FlowbookFile): Asset[] {
  const found = new Map<string, Asset>();
  for (const sheet of file.sheets) {
    for (const node of sheet.nodes) {
      for (const { kind, name: raw, how } of namedBy(node)) {
        const name = raw.trim();
        if (!name) continue;
        const key = `${kind}:${keyOf(name)}`;
        const asset = found.get(key) ?? { kind, name, uses: [] };
        asset.uses.push({ ...refTo(sheet, node), how });
        found.set(key, asset);
      }
    }
  }

  for (const asset of found.values()) {
    if (asset.kind !== 'property' && asset.kind !== 'list') continue;
    const mention = mentionOf(asset.name);
    for (const sheet of file.sheets) {
      for (const node of sheet.nodes) {
        const inCriteria = mention.test(node.hubspot?.criteria ?? '');
        const how = inCriteria ? 'In the criteria' : CHECKS[node.type];
        const delay = node.type === 'hubspot.delay' ? (node.hubspot?.delay ?? '') : '';
        if (!how || (!inCriteria && !mention.test(`${node.label}\n${delay}`))) continue;
        if (asset.uses.some((u) => u.sheetId === sheet.id && u.nodeId === node.id)) continue;
        asset.uses.push({ ...refTo(sheet, node), how });
      }
    }
  }

  const kinds = Object.keys(assetKindNames);
  return [...found.values()].sort(
    (a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || a.name.localeCompare(b.name),
  );
}

export interface Gap extends StepRef {
  /** What the step doesn't say, e.g. "Which list". */
  missing: string;
}

const MISSING: Partial<Record<ActionType, string>> = {
  'Set property': 'Which property it sets',
  'Copy property value': 'Which properties it copies',
  'Send email': 'Which email',
  'Send internal notification': 'Who is notified',
  'Rotate owner': 'Which team or users',
  'Add to list': 'Which list',
  'Remove from list': 'Which list',
  Webhook: 'Which URL',
  'Custom code': 'What the code does',
  'Enroll in another workflow': 'Which workflow',
};

/**
 * HubSpot steps the lists can't read in full, so nobody takes the lists as complete when they
 * aren't. `assets` is what `assetsOf` found.
 */
export function gapsOf(file: FlowbookFile, assets: readonly Asset[]): Gap[] {
  const listed = new Set(assets.flatMap((a) => a.uses.map((u) => `${u.sheetId}:${u.nodeId}`)));
  const missing = (sheet: SheetData, node: FlowNodeData): string | undefined => {
    const h = node.hubspot ?? {};
    switch (node.type) {
      case 'hubspot.trigger':
        return h.criteria?.trim() ? undefined : 'Enrollment criteria';
      case 'hubspot.branch':
        return listed.has(`${sheet.id}:${node.id}`) ? undefined : 'Which property it checks';
      case 'hubspot.action': {
        const typed = (h.actionType ?? inferActionType(node.label))?.trim().toLowerCase();
        const action = actionTypes.find((a) => a.toLowerCase() === typed);
        const named = namedBy(node);
        if (!action) {
          // Someone's own action type is fine, as long as it says what it works on.
          if (named.some((n) => n.name.trim()) || h.value?.trim()) return undefined;
          return h.actionType ? 'What it uses' : 'Which action it is';
        }
        return named.every((n) => n.name.trim()) ? undefined : MISSING[action];
      }
      default:
        return undefined;
    }
  };
  return file.sheets.flatMap((sheet) =>
    sheet.nodes.flatMap((node) => {
      const what = missing(sheet, node);
      return what ? [{ ...refTo(sheet, node), missing: what }] : [];
    }),
  );
}

export function openQuestionsOf(file: FlowbookFile): OpenQuestion[] {
  return file.sheets.flatMap((sheet) =>
    sheet.nodes
      .filter((n) => n.openQuestion?.trim())
      .map((n) => ({ ...refTo(sheet, n), question: n.openQuestion!.trim() })),
  );
}

/** What starts a sheet's flow: its enrollment triggers. */
export function triggersOf(sheet: SheetData): string {
  return sheet.nodes
    .filter((n) => n.type === 'hubspot.trigger' && n.label.trim())
    .map((n) => n.label.trim())
    .join('; ');
}

/**
 * Rows as text that pastes into Google Sheets or Excel as a table. Text that a spreadsheet
 * would run as a formula is marked as text.
 */
export function toTable(rows: readonly (readonly string[])[]): string {
  return rows
    .map((row) =>
      row
        .map((cell) => cell.replace(/\s+/g, ' ').trim())
        .map((cell) => (/^[=+\-@]/.test(cell) ? `'${cell}` : cell))
        .join('\t'),
    )
    .join('\n');
}
