import type { NodeType, SheetKind } from '../format';

/**
 * The step types people choose from, in the one order every menu and picker uses. HubSpot's
 * follow a workflow from start to end.
 */
const shapes: NodeType[] = ['process', 'decision', 'terminal', 'note'];
const hubspot: NodeType[] = [
  'hubspot.trigger',
  'hubspot.action',
  'hubspot.delay',
  'hubspot.branch',
  'hubspot.goal',
  'hubspot.end',
];

export interface StepTypeGroup {
  name: 'Shapes' | 'HubSpot';
  types: NodeType[];
}

/** Both groups, the one that fits the sheet first. */
export function stepTypeGroups(kind: SheetKind | undefined): StepTypeGroup[] {
  const general: StepTypeGroup = { name: 'Shapes', types: shapes };
  const kit: StepTypeGroup = { name: 'HubSpot', types: hubspot };
  return kind === 'hubspotWorkflow' ? [kit, general] : [general, kit];
}
