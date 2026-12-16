import type { FlowNodeData, SheetData } from '../format';
import { isContainer } from '../model/containers';
import { childrenOf } from '../model/graph';
import { startsOf } from '../model/visibility';
import { hubspotEntries, hubspotFieldLabels } from '../shared/hubspot';
import { nodeTypeInfo } from '../shared/theme';

/** The PDF's "Step details" appendix: what each step says beyond its label. */

/** A step's type and settings, leaving out what its label already says. */
export function describeStep(node: FlowNodeData, titles: ReadonlyMap<string, string>): string[] {
  const label = node.label.toLowerCase();
  const type = isContainer(node)
    ? node.containerStyle === 'lane'
      ? 'Swimlane'
      : 'Group'
    : nodeTypeInfo[node.type].label;
  const fields = hubspotEntries(node)
    .filter(([, value]) => !label.includes(value.toLowerCase()))
    .map(([key, value]) => `${hubspotFieldLabels[key]}: ${value}`);
  const link = node.linkToSheetId && titles.get(node.linkToSheetId);
  // "Action: Set property" already says it's an action.
  const typeSaid = fields.some((f) => f.startsWith(`${type}:`));
  return [...(typeSaid ? [] : [type]), ...fields, ...(link ? [`Continues on “${link}”`] : [])];
}

/** Steps (and groups) with something to say beyond their label, in reading order. */
export function stepsWithDetails(sheet: SheetData): FlowNodeData[] {
  const byId = new Map(sheet.nodes.map((n) => [n.id, n]));
  const seen = new Set<string>();
  const order: string[] = [];
  const queue = startsOf(sheet).filter((id) => !isContainer(byId.get(id)));
  while (queue.length) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    order.push(id);
    queue.push(...childrenOf(sheet, id));
  }
  for (const node of sheet.nodes) if (!seen.has(node.id)) order.push(node.id);
  const steps = order.map((id) => byId.get(id)!).filter((n) => !isContainer(n));
  const groups = sheet.nodes.filter(isContainer);
  return [...steps, ...groups].filter(
    (n) =>
      n.details.trim() ||
      n.linkToSheetId ||
      hubspotEntries(n).some(([, v]) => !n.label.toLowerCase().includes(v.toLowerCase())),
  );
}
