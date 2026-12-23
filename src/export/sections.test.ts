import { describe, expect, it } from 'vitest';
import { createSheet, type FlowNodeData, type SheetData } from '../format';
import { extentOf, sectionSheet, Splitter, type Extent } from './sections';

const step = (id: string): FlowNodeData => ({
  id,
  type: 'process',
  label: id,
  details: '',
  position: { x: 0, y: 0 },
});

/** A sheet from connectors written "a>b" or "a>b:label". */
const flow = (...links: string[]): SheetData => {
  const edges = links.map((link, i) => {
    const [ends, label] = link.split(':') as [string, string?];
    const [source, target] = ends.split('>') as [string, string];
    return { id: `e${i}`, source, target, ...(label ? { label } : {}) };
  });
  const ids = [...new Set(edges.flatMap((e) => [e.source, e.target]))];
  return {
    ...createSheet('Flow', 'flowchart'),
    nodes: ids.map(step),
    edges,
  };
};

const sectionsOf = (sheet: SheetData, page: Extent) => {
  const splitter = new Splitter(sheet);
  return splitter.split(splitter.whole, page);
};

/** A question with three branches, each splitting in two. */
const wide = flow(
  'start>q',
  ...['a', 'b', 'c'].flatMap((x) => [`q>${x}:${x} it is`, `${x}>${x}1`, `${x}>${x}2`]),
);

describe('sections of a large flow', () => {
  it('measures how wide and long a flow is', () => {
    expect(extentOf(wide, new Set(wide.nodes.map((n) => n.id)), ['start'])).toEqual({
      across: 6,
      along: 4,
    });
  });

  it('splits at branches, with every step in exactly one section', () => {
    const sections = sectionsOf(wide, { across: 3, along: 6 });
    expect(sections.length).toBeGreaterThan(1);
    const all = sections.flatMap((s) => [...s.steps]);
    expect(all).toHaveLength(wide.nodes.length);
    expect(new Set(all).size).toBe(wide.nodes.length);
    expect(sections[0]!.root).toBeNull();
    expect(sections[0]!.steps.has('start')).toBe(true);
    for (const s of sections.slice(1)) {
      expect(s.steps).toEqual(new Set([s.root, `${s.root}1`, `${s.root}2`]));
    }
  });

  it('has nothing to split when the flow fits, or has no branch to split at', () => {
    expect(sectionsOf(wide, { across: 10, along: 10 })).toHaveLength(1);
    const fan = flow('start>a', 'start>b', 'start>c', 'start>d');
    expect(sectionsOf(fan, { across: 2, along: 5 })).toHaveLength(1);
  });

  it('ends when the flow loops back', () => {
    const loop = flow('start>q', 'q>a', 'a>a1', 'a>a2', 'a2>q', 'q>b', 'b>b1', 'b>b2', 'b1>b');
    const sections = sectionsOf(loop, { across: 3, along: 5 });
    expect(sections.flatMap((s) => [...s.steps]).sort()).toEqual(
      loop.nodes.map((n) => n.id).sort(),
    );
  });

  it('says which page a connector goes on to, and which it came from', () => {
    const sections = sectionsOf(wide, { across: 3, along: 6 });
    const pages = sections.map((_, i) => 2 + i);
    const first = sectionSheet(wide, sections, 0, pages);
    const second = sectionSheet(wide, sections, 1, pages);
    const root = sections[1]!.root!;
    expect(first.nodes.map((n) => n.label)).toContain(`Page 3: ${root}`);
    expect(second.nodes[0]!.label).toBe('From page 2: q');
    // The branch's own label is on both sides of the page turn.
    const label = `${root} it is`;
    expect(first.edges.map((e) => e.label)).toContain(label);
    expect(second.edges.map((e) => e.label)).toContain(label);
  });

  it('keeps every connector', () => {
    const merging = flow(
      ...['a', 'b'].flatMap((x) => [`start>${x}`, `${x}>${x}1`, `${x}>${x}2`, `${x}1>end`]),
      'end>e1',
      'end>e2',
    );
    const sections = sectionsOf(merging, { across: 3, along: 4 });
    const pages = sections.map((_, i) => i + 1);
    const drawn = sections.flatMap((_, i) =>
      sectionSheet(merging, sections, i, pages).edges.map((e) => e.id),
    );
    for (const e of merging.edges) expect(drawn).toContain(e.id);
  });
});
