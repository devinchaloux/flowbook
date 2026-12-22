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

/** What one step names in its own fields. A field left empty is read from the label. */
function namedBy(node: FlowNodeData): Named[] {
  const h = node.hubspot ?? {};
  if (node.type === 'hubspot.branch') {
    return h.property ? [{ kind: 'property', name: h.property, how: 'Checked' }] : [];
  }
  if (node.type !== 'hubspot.action') return [];
  const typed = (h.actionType ?? inferActionType(node.label))?.trim().toLowerCase();
  const action: ActionType | undefined = actionTypes.find((a) => a.toLowerCase() === typed);
  const read = fieldsFromLabel(action, node.label);
  const property = h.property || read?.property || '';
  const value = h.value || read?.value || '';
  switch (action) {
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

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Every property, list, email and so on that steps name, with each step that uses it. Criteria
 * are free text, so they can't add names of their own, but they do count as a use of any
 * property another step names.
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
    if (asset.kind !== 'property') continue;
    const mention = new RegExp(
      `(?<![\\p{L}\\p{N}_])${escapeRegex(asset.name)}(?![\\p{L}\\p{N}_])`,
      'iu',
    );
    for (const sheet of file.sheets) {
      for (const node of sheet.nodes) {
        if (!mention.test(node.hubspot?.criteria ?? '')) continue;
        if (asset.uses.some((u) => u.sheetId === sheet.id && u.nodeId === node.id)) continue;
        asset.uses.push({ ...refTo(sheet, node), how: 'In the criteria' });
      }
    }
  }

  const kinds = Object.keys(assetKindNames);
  return [...found.values()].sort(
    (a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || a.name.localeCompare(b.name),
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
