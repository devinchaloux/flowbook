import type { FlowNodeData, SheetData } from '../format';

/**
 * Step numbers, so people on a call can say "step 12". They follow the flow: each branch is
 * counted to its end before the next one, and where branches meet again the count goes on after
 * the last of them. Nothing is stored but whether they show, so they are always in order.
 */

/** Steps that get a number: not groups, and not notes, which nobody walks through. */
const counts = (n: FlowNodeData) => n.type !== 'container' && n.type !== 'note';

/** Connectors that lead back to a step before them. They don't hold up the count. */
function loopsBack(starts: string[], next: Map<string, string[]>): Set<string> {
  const loops = new Set<string>();
  const state = new Map<string, 'open' | 'done'>();
  for (const start of starts) {
    if (state.has(start)) continue;
    state.set(start, 'open');
    const path = [{ id: start, at: 0 }];
    while (path.length) {
      const here = path.at(-1)!;
      const to = next.get(here.id)![here.at++];
      if (to === undefined) {
        state.set(here.id, 'done');
        path.pop();
      } else if (state.get(to) === 'open') loops.add(`${here.id}>${to}`);
      else if (!state.has(to)) {
        state.set(to, 'open');
        path.push({ id: to, at: 0 });
      }
    }
  }
  return loops;
}

function numberSteps(sheet: SheetData): Map<string, number> {
  const steps = sheet.nodes.filter(counts);
  const byId = new Map(steps.map((n) => [n.id, n]));
  const down = sheet.layoutDirection === 'down';
  // As read on the sheet: side by side first, then along the flow.
  const inPlace = (a: string, b: string) => {
    const [p, q] = [byId.get(a)!.position, byId.get(b)!.position];
    return down ? p.x - q.x || p.y - q.y : p.y - q.y || p.x - q.x;
  };
  const next = new Map(steps.map((n) => [n.id, [] as string[]]));
  const led = new Set<string>();
  for (const { source, target } of sheet.edges) {
    if (!byId.has(source) || !byId.has(target) || source === target) continue;
    if (!next.get(source)!.includes(target)) next.get(source)!.push(target);
    led.add(target);
  }
  for (const to of next.values()) to.sort(inPlace);

  // Flows first, then steps on their own, such as a goal. Then any flow that is all loop.
  const ids = steps.map((n) => n.id).sort(inPlace);
  const goesOn = (id: string) => next.get(id)!.length > 0;
  const starts = [
    ...ids.filter((id) => !led.has(id) && goesOn(id)),
    ...ids.filter((id) => !led.has(id) && !goesOn(id)),
    ...ids.filter((id) => led.has(id)),
  ];
  const loops = loopsBack(starts, next);
  const waiting = new Map<string, number>();
  for (const [from, targets] of next)
    for (const to of targets)
      if (!loops.has(`${from}>${to}`)) waiting.set(to, (waiting.get(to) ?? 0) + 1);

  const numbers = new Map<string, number>();
  for (const start of starts) {
    const ready = waiting.get(start) ? [] : [start];
    while (ready.length) {
      const id = ready.pop()!;
      if (numbers.has(id)) continue;
      numbers.set(id, numbers.size + 1);
      for (const to of [...next.get(id)!].reverse()) {
        if (loops.has(`${id}>${to}`)) continue;
        const left = waiting.get(to)! - 1;
        waiting.set(to, left);
        if (left === 0) ready.push(to);
      }
    }
  }
  return numbers;
}

const none: ReadonlyMap<string, number> = new Map();
const cache = new WeakMap<SheetData, ReadonlyMap<string, number>>();

/** Each step's number. Empty when the sheet doesn't show them. */
export function stepNumbers(sheet: SheetData): ReadonlyMap<string, number> {
  if (!sheet.numbered) return none;
  // Only sheets that can't change under us: edits in progress are counted afresh.
  if (!Object.isFrozen(sheet)) return numberSteps(sheet);
  const known = cache.get(sheet);
  if (known) return known;
  const numbers = numberSteps(sheet);
  cache.set(sheet, numbers);
  return numbers;
}

/** The step a search such as "12", "#12" or "step 12" means, on a sheet that shows numbers. */
export function stepNumbered(sheet: SheetData, query: string): string | undefined {
  const wanted = /^(?:step\s*|#\s*)?(\d{1,5})$/i.exec(query.trim())?.[1];
  if (!wanted) return undefined;
  for (const [id, number] of stepNumbers(sheet)) if (number === Number(wanted)) return id;
  return undefined;
}
