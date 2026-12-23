import type { FlowEdgeData, FlowNodeData, SheetData } from '../format';
import { graphOf, startsOf } from '../model/visibility';

/**
 * Splitting a large flow the way a person would: at its branches. Each section is a step with
 * everything that only it leads to, small enough to read on one page. Where a connector leaves a
 * section, a marker says which page it goes on to, and where one arrives, which page it is from.
 * (tiles.ts cuts the picture at the paper's edge instead, for sheets this can't split.)
 */

export interface Section {
  /** The step this section starts from; null for the one that starts the flow. */
  root: string | null;
  steps: ReadonlySet<string>;
}

/** Steps side by side, and rows from first to last: how big a flow is, before it is laid out. */
export interface Extent {
  across: number;
  along: number;
}

/** The size of the flow from `starts`, with only these steps in it. */
export function extentOf(sheet: SheetData, steps: ReadonlySet<string>, starts: string[]): Extent {
  return measure(graphOf(sheet).out, steps, starts);
}

function measure(
  out: ReadonlyMap<string, readonly string[]>,
  steps: ReadonlySet<string>,
  starts: readonly string[],
): Extent {
  // A step in another section is drawn as a marker, with nothing after it.
  const after = (id: string) => (steps.has(id) ? (out.get(id) ?? []) : []);
  const seen = new Set<string>();
  const finished: string[] = [];
  let ends = 0;
  const visit = (id: string) => {
    seen.add(id);
    const next = after(id);
    if (!next.some((n) => !seen.has(n))) ends++;
    for (const n of next) if (!seen.has(n)) visit(n);
    finished.push(id);
  };
  for (const id of starts) if (!seen.has(id)) visit(id);
  // Each step goes below everything that leads to it, apart from loops back.
  const place = new Map(finished.reverse().map((id, i) => [id, i]));
  const row = new Map<string, number>();
  for (const id of finished) {
    const at = row.get(id) ?? 1;
    row.set(id, at);
    for (const n of after(id))
      if (place.get(n)! > place.get(id)!) row.set(n, Math.max(row.get(n) ?? 1, at + 1));
  }
  return { across: Math.max(1, ends), along: Math.max(1, ...row.values()) };
}

/** Splits a sheet into sections. Give it the sheet without anything that isn't drawn. */
export class Splitter {
  /** The whole flow, as one section. */
  readonly whole: Section;
  private readonly out: ReadonlyMap<string, readonly string[]>;
  private readonly starts: readonly string[];
  /** The steps that each step alone decides whether you get to: its own branches, mostly. */
  private readonly led = new Map<string | null, string[]>();
  /** Steps in the order someone following the flow comes to them. */
  private readonly met: string[] = [];

  constructor(sheet: SheetData) {
    const graph = graphOf(sheet);
    this.out = graph.out;
    this.starts = startsOf(sheet);
    this.whole = { root: null, steps: new Set(graph.order) };

    const seen = new Set<string>();
    const finished: string[] = [];
    const follow = (id: string) => {
      if (seen.has(id)) return;
      seen.add(id);
      this.met.push(id);
      graph.out.get(id)?.forEach(follow);
      finished.push(id);
    };
    this.starts.forEach(follow);

    // The last step that every way to a step goes through (its immediate dominator); null
    // where different starts lead to it.
    const order = finished.reverse();
    const place = new Map<string | null, number>(order.map((id, i) => [id, i]));
    place.set(null, -1);
    const before = new Map<string, (string | null)[]>(this.starts.map((id) => [id, [null]]));
    for (const id of order)
      for (const n of graph.out.get(id) ?? []) before.set(n, [...(before.get(n) ?? []), id]);
    const leads = new Map<string | null, string | null>();
    const common = (a: string | null, b: string | null) => {
      while (a !== b) {
        if (place.get(a)! > place.get(b)!) a = leads.get(a)!;
        else b = leads.get(b)!;
      }
      return a;
    };
    for (let changed = true; changed;) {
      changed = false;
      for (const id of order) {
        const known = before.get(id)!.filter((b) => b === null || leads.has(b));
        const lead = known.reduce(common);
        if (leads.has(id) && leads.get(id) === lead) continue;
        leads.set(id, lead);
        changed = true;
      }
    }
    for (const id of this.met) {
      const lead = leads.get(id)!;
      this.led.set(lead, [...(this.led.get(lead) ?? []), id]);
    }
  }

  extentOf({ root, steps }: Section): Extent {
    return measure(this.out, steps, root ? [root] : this.starts.filter((id) => steps.has(id)));
  }

  /**
   * One section as several that are no bigger than `page`, where its branches allow that. Works
   * from the ends of the branches up, cutting off the largest whenever there is too much.
   */
  split(section: Section, page: Extent): Section[] {
    const cut: Section[] = [];
    const gather = (root: string | null): Section => {
      const parts = (this.led.get(root) ?? []).filter((id) => section.steps.has(id)).map(gather);
      const joined = () => ({
        root,
        steps: new Set([...(root ? [root] : []), ...parts.flatMap((p) => [...p.steps])]),
      });
      let all = joined();
      for (;;) {
        const { across, along } = this.extentOf(all);
        if (across <= page.across && along <= page.along) return all;
        // A single step would only make way for a marker as big as itself.
        const largest = parts.reduce<Section | null>(
          (a, b) => (b.steps.size > Math.max(1, a?.steps.size ?? 0) ? b : a),
          null,
        );
        if (!largest) return all;
        parts.splice(parts.indexOf(largest), 1);
        cut.push(largest);
        all = joined();
      }
    };
    const first = gather(section.root);
    return this.inOrder(first.steps.size ? [first, ...cut] : cut);
  }

  /** Sections in the order someone following the flow comes to them. */
  inOrder(sections: Section[]): Section[] {
    const at = ({ root }: Section) => (root ? this.met.indexOf(root) : -1);
    return [...sections].sort((a, b) => at(a) - at(b));
  }
}

const short = (label: string) => {
  const text = label.replace(/\s+/g, ' ').trim() || 'Untitled';
  return text.length > 48 ? `${text.slice(0, 46).trimEnd()}…` : text;
};

/** One section as a sheet of its own, with markers for the connectors that cross to others. */
export function sectionSheet(
  sheet: SheetData,
  sections: readonly Section[],
  index: number,
  /** The page each section is on. */
  pages: readonly number[],
): SheetData {
  const { steps } = sections[index]!;
  const byId = new Map(sheet.nodes.map((n) => [n.id, n]));
  const pageOf = (id: string) => pages[sections.findIndex((s) => s.steps.has(id))]!;
  const marker = (id: string, label: string): FlowNodeData => ({
    id,
    type: 'terminal',
    label,
    details: '',
    position: { x: 0, y: 0 },
    style: { color: 'neutral' },
  });

  const nodes: FlowNodeData[] = [];
  const edges: FlowEdgeData[] = [];
  const arrivals = new Map<string, FlowEdgeData[]>();
  for (const edge of sheet.edges) {
    const leaves = steps.has(edge.source);
    const arrives = steps.has(edge.target);
    if (leaves && arrives) edges.push(edge);
    else if (leaves) {
      // Branches that rejoin at the same step share one marker, as they would share the step.
      const id = `to:${edge.target}`;
      const label = `Page ${pageOf(edge.target)}: ${short(byId.get(edge.target)!.label)}`;
      if (!nodes.some((n) => n.id === id)) nodes.push(marker(id, label));
      edges.push({ ...edge, target: id });
    } else if (arrives) {
      arrivals.set(edge.target, [...(arrivals.get(edge.target) ?? []), edge]);
    }
  }
  const before: FlowNodeData[] = [];
  for (const [target, from] of arrivals) {
    const id = `from:${target}`;
    const only = from.length === 1 ? from[0]! : null;
    const numbers = [...new Set(from.map((e) => pageOf(e.source)))].sort((a, b) => a - b);
    const label = only
      ? `From page ${numbers[0]}: ${short(byId.get(only.source)!.label)}`
      : numbers.length === 1
        ? `From page ${numbers[0]}`
        : `From pages ${numbers.slice(0, -1).join(', ')} and ${numbers.at(-1)}`;
    before.push(marker(id, label));
    edges.push({ id, source: id, target, ...(only?.label ? { label: only.label } : {}) });
  }
  return {
    ...sheet,
    nodes: [...before, ...sheet.nodes.filter((n) => steps.has(n.id)), ...nodes],
    edges,
  };
}
