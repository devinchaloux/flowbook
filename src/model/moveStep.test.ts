import { describe, expect, it } from 'vitest';
import { createSheet, type NodeType, type SheetData } from '../format';
import { connect, makeNode } from './graph';
import { moveInRun, placeInRun, type DropSpot } from './moveStep';

/** Steps named by letter, and connectors such as "A>B" or "A>B:Yes". */
function flow(links: string, types: Record<string, NodeType> = {}): SheetData {
  const sheet = createSheet('Test');
  const add = (id: string) => {
    if (sheet.nodes.some((n) => n.id === id)) return;
    sheet.nodes.push({ ...makeNode(types[id] ?? 'process', id, { x: 0, y: 0 }), id });
  };
  for (const link of links.split(' ')) {
    const [ends, label] = link.split(':');
    const [from, to] = ends!.split('>');
    add(from!);
    if (!to) continue;
    add(to);
    connect(sheet, from!, to, label)!.id = ends!;
  }
  return sheet;
}
const links = (sheet: SheetData) =>
  sheet.edges.map((e) => `${e.source}>${e.target}${e.label ? `:${e.label}` : ''}`).sort();
/** What a drop there does: the connectors after it, or null when it isn't a move in the run. */
function drop(sheet: SheetData, id: string, kind: DropSpot['kind'], at: string) {
  const place = placeInRun(sheet, id, { kind, id: at });
  if (!place) return null;
  expect(moveInRun(sheet, id, place)).toBe(true);
  return links(sheet);
}

describe('moving a step within a straight run', () => {
  it('goes up or down onto a connector, and the run closes behind it', () => {
    expect(drop(flow('A>B B>C C>D'), 'C', 'edge', 'A>B')).toEqual(['A>C', 'B>D', 'C>B']);
    expect(drop(flow('A>B B>C C>D'), 'B', 'edge', 'C>D')).toEqual(['A>C', 'B>D', 'C>B']);
    expect(drop(flow('A>B B>C C>D'), 'D', 'edge', 'A>B')).toEqual(['A>D', 'B>C', 'D>B']);
  });

  it('lists steps in their new order, so Tidy keeps it', () => {
    const sheet = flow('A>B B>C C>D');
    drop(sheet, 'D', 'edge', 'A>B');
    expect(sheet.nodes.map((n) => n.id)).toEqual(['A', 'D', 'B', 'C']);
  });

  it('dropped on a step, goes between it and its next one', () => {
    expect(drop(flow('A>B B>C C>D'), 'D', 'onto', 'A')).toEqual(['A>D', 'B>C', 'D>B']);
    expect(drop(flow('A>B B>C C>D'), 'B', 'onto', 'C')).toEqual(['A>C', 'B>D', 'C>B']);
  });

  it('goes to the end or the start of its run', () => {
    expect(drop(flow('A>B B>C'), 'A', 'onto', 'C')).toEqual(['B>C', 'C>A']);
    expect(drop(flow('A>B B>C'), 'C', 'before', 'A')).toEqual(['A>B', 'C>A']);
  });

  it('keeps labels with the way in', () => {
    const sheet = flow('Q>Y:Yes Q>N:No Y>Z N>M', { Q: 'decision' });
    expect(drop(sheet, 'Z', 'edge', 'Q>N')).toEqual(['N>M', 'Q>Y:Yes', 'Q>Z:No', 'Z>N']);
    const out = flow('Q>Y:Yes Q>N:No Y>Z N>M', { Q: 'decision' });
    expect(drop(out, 'Y', 'edge', 'N>M')).toEqual(['N>Y', 'Q>N:No', 'Q>Z:Yes', 'Y>M']);
  });

  it('takes in a loose step', () => {
    expect(drop(flow('A>B X'), 'X', 'edge', 'A>B')).toEqual(['A>X', 'X>B']);
  });

  it('leaves other drops alone', () => {
    // Its own connectors, and the step it already follows.
    expect(drop(flow('A>B B>C'), 'B', 'edge', 'A>B')).toBeNull();
    expect(drop(flow('A>B B>C'), 'B', 'onto', 'A')).toBeNull();
    // A question brings its branches, and a drop on a question is another answer.
    const asks = flow('A>Q Q>Y:Yes Q>N:No N>M', { Q: 'decision' });
    expect(drop(asks, 'Q', 'edge', 'N>M')).toBeNull();
    expect(drop(asks, 'M', 'onto', 'Q')).toBeNull();
    // Nothing goes ahead of a trigger, and a trigger stays first.
    const hubspot = flow('T>B B>C', { T: 'hubspot.trigger' });
    expect(drop(hubspot, 'C', 'before', 'T')).toBeNull();
    expect(drop(hubspot, 'T', 'edge', 'B>C')).toBeNull();
    // The end of another run: it moves there with what follows it, as before.
    expect(drop(flow('A>B B>C X>Y'), 'B', 'onto', 'Y')).toBeNull();
  });
});
