import type { NodeType, PaletteColor, StepKind } from '../format';

export type StepGroupName = 'Shapes' | 'Flowchart symbols' | 'HubSpot';

/** Display names and short tags for node types. */
export const nodeTypeInfo: Record<
  StepKind,
  {
    label: string;
    tag?: string;
    group: StepGroupName;
    /** Other names people look for. */ also?: string;
  }
> = {
  process: { label: 'Process step', group: 'Shapes' },
  decision: { label: 'Decision', group: 'Shapes' },
  terminal: { label: 'Start / end', group: 'Shapes' },
  note: { label: 'Note', group: 'Shapes' },
  container: { label: 'Container', group: 'Shapes' },
  'symbol.subprocess': {
    label: 'Subprocess',
    group: 'Flowchart symbols',
    also: 'predefined process',
  },
  'symbol.data': { label: 'Input / output', group: 'Flowchart symbols', also: 'data' },
  'symbol.document': { label: 'Document', group: 'Flowchart symbols' },
  'symbol.documents': { label: 'Multiple documents', group: 'Flowchart symbols' },
  'symbol.database': { label: 'Database', group: 'Flowchart symbols', also: 'stored data' },
  'symbol.manual': { label: 'Manual step', group: 'Flowchart symbols', also: 'manual operation' },
  'symbol.manualInput': { label: 'Manual input', group: 'Flowchart symbols' },
  'symbol.preparation': { label: 'Preparation', group: 'Flowchart symbols', also: 'setup' },
  // Not "Delay": that is HubSpot's step, on the same menus.
  'symbol.wait': { label: 'Wait', group: 'Flowchart symbols', also: 'delay' },
  'symbol.onPage': {
    label: 'On-page reference',
    group: 'Flowchart symbols',
    also: 'connector circle',
  },
  'symbol.offPage': { label: 'Off-page reference', group: 'Flowchart symbols', also: 'connector' },
  'hubspot.trigger': { label: 'Enrollment trigger', tag: 'Trigger', group: 'HubSpot' },
  'hubspot.branch': { label: 'Branch', tag: 'Branch', group: 'HubSpot' },
  'hubspot.delay': { label: 'Delay', tag: 'Delay', group: 'HubSpot' },
  'hubspot.action': { label: 'Action', tag: 'Action', group: 'HubSpot' },
  'hubspot.goal': { label: 'Goal / unenrollment', tag: 'Goal', group: 'HubSpot' },
  'hubspot.end': { label: 'End', tag: 'End', group: 'HubSpot' },
};

/** CSS shape class for each type. */
export function shapeOf(type: NodeType): 'box' | 'diamond' | 'pill' | 'note' | 'container' {
  switch (type) {
    case 'decision':
    case 'hubspot.branch':
      return 'diamond';
    case 'terminal':
    case 'hubspot.end':
    case 'hubspot.trigger':
      return 'pill';
    case 'note':
      return 'note';
    case 'container':
      return 'container';
    default:
      return 'box';
  }
}

export const paletteColors: PaletteColor[] = [
  'neutral',
  'blue',
  'green',
  'yellow',
  'orange',
  'red',
  'purple',
  'teal',
];

export const paletteNames: Record<PaletteColor, string> = {
  neutral: 'Gray',
  blue: 'Blue',
  green: 'Green',
  yellow: 'Yellow',
  orange: 'Orange',
  red: 'Red',
  purple: 'Purple',
  teal: 'Teal',
};

/**
 * Default color per type when the author hasn't picked one. Each HubSpot type has its own, so
 * a wait doesn't look like an action and the legend can name every color.
 */
export function defaultColor(type: NodeType): PaletteColor {
  if (type === 'note' || type === 'hubspot.goal') return 'yellow';
  if (type === 'container' || type === 'hubspot.end') return 'neutral';
  if (type === 'terminal' || type === 'hubspot.trigger') return 'teal';
  if (type === 'decision' || type === 'hubspot.branch') return 'purple';
  if (type === 'hubspot.action') return 'orange';
  return 'blue';
}

/** A sheet's status, as people read it. */
export const statusLabels = {
  live: 'Live',
  draft: 'Draft',
  proposed: 'Proposed',
  deprecated: 'Deprecated',
} as const;
