import type { SheetData } from '../format';
import { isContainer } from './containers';

/**
 * A sheet can hold several related workflows, such as one for contacts and one for companies.
 * Each is a set of steps joined by connectors. A step with no connectors, such as a goal or a
 * note, belongs to the workflow it stands beside in the file: the one after it on a sheet that
 * opens with such a step, otherwise the one before it.
 */
export function workflowsOf(sheet: SheetData): string[][] {
  const steps = sheet.nodes.filter((n) => !isContainer(n));
  const ids = new Set(steps.map((n) => n.id));
  const near = new Map(steps.map((n) => [n.id, [] as string[]]));
  for (const e of sheet.edges) {
    if (!ids.has(e.source) || !ids.has(e.target)) continue;
    near.get(e.source)!.push(e.target);
    near.get(e.target)!.push(e.source);
  }

  const alone = (id: string) => near.get(id)!.length === 0;
  const lonersFirst = steps.length > 0 && alone(steps[0]!.id);
  const workflows: string[][] = [];
  const seen = new Set<string>();
  let waiting: string[] = [];
  for (const { id } of steps) {
    if (seen.has(id)) continue;
    if (alone(id)) {
      const last = workflows.at(-1);
      if (lonersFirst || !last) waiting.push(id);
      else last.push(id);
      continue;
    }
    const joined = [id];
    seen.add(id);
    for (const at of joined) {
      for (const next of near.get(at)!) {
        if (seen.has(next)) continue;
        seen.add(next);
        joined.push(next);
      }
    }
    workflows.push([...waiting, ...joined]);
    waiting = [];
  }
  if (waiting.length) {
    const last = workflows.at(-1);
    if (last) last.push(...waiting);
    else workflows.push(waiting);
  }
  return workflows;
}

/** The whole workflow around some steps, with each group whose steps are all part of it. */
export function wholeWorkflow(sheet: SheetData, from: string[]): string[] {
  const start = new Set(from);
  for (const n of sheet.nodes) if (n.parentId && start.has(n.parentId)) start.add(n.id);
  const chosen = new Set(
    workflowsOf(sheet)
      .filter((ids) => ids.some((id) => start.has(id)))
      .flat(),
  );
  for (const box of sheet.nodes.filter(isContainer)) {
    const inside = sheet.nodes.filter((n) => n.parentId === box.id);
    if (inside.length ? inside.every((n) => chosen.has(n.id)) : start.has(box.id))
      chosen.add(box.id);
  }
  return sheet.nodes.filter((n) => chosen.has(n.id)).map((n) => n.id);
}
