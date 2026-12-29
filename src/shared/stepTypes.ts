import { symbolNames, type SheetKind, type StepKind } from '../format';
import type { StepGroupName } from './theme';

/**
 * The step types people choose from, in the one order every menu and picker uses. HubSpot's
 * follow a workflow from start to end.
 */
const shapes: StepKind[] = ['process', 'decision', 'terminal', 'note'];
const symbols = symbolNames.map((name): StepKind => `symbol.${name}`);
const hubspot: StepKind[] = [
  'hubspot.trigger',
  'hubspot.action',
  'hubspot.delay',
  'hubspot.branch',
  'hubspot.goal',
  'hubspot.end',
];

export interface StepTypeGroup {
  name: StepGroupName;
  types: StepKind[];
}

/** Every group, the one that fits the sheet first. */
export function stepTypeGroups(kind: SheetKind | undefined): StepTypeGroup[] {
  const general: StepTypeGroup = { name: 'Shapes', types: shapes };
  const flowchart: StepTypeGroup = { name: 'Flowchart symbols', types: symbols };
  const kit: StepTypeGroup = { name: 'HubSpot', types: hubspot };
  return kind === 'hubspotWorkflow' ? [kit, general, flowchart] : [general, flowchart, kit];
}
