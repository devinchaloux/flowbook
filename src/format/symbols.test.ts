import { describe, expect, it } from 'vitest';
import { makeNode } from '../model/graph';
import { symbolPath } from '../shared/symbolShapes';
import { createWorkbook, parseFlowbook, serializeFlowbook } from './index';
import { kindFields, stepKind, symbolNames, symbolOf } from './symbols';

describe('flowchart symbols', () => {
  it('are process steps in the file, so older versions still open it', () => {
    expect(kindFields('symbol.document')).toEqual({ type: 'process', symbol: 'document' });
    expect(kindFields('decision')).toEqual({ type: 'decision' });
    for (const name of symbolNames)
      expect(stepKind(makeNode(`symbol.${name}`, '', { x: 0, y: 0 }))).toBe(`symbol.${name}`);
  });

  it('survive saving, also one this version does not know', () => {
    const file = createWorkbook('Shapes');
    file.sheets[0]!.nodes = [
      makeNode('symbol.database', 'CRM', { x: 0, y: 0 }),
      { ...makeNode('process', 'Later', { x: 0, y: 0 }), symbol: 'from-the-future' },
    ];
    const [known, unknown] = parseFlowbook(serializeFlowbook(file)).sheets[0]!.nodes;
    expect(symbolOf(known!)).toBe('database');
    expect(unknown!.symbol).toBe('from-the-future');
    expect(stepKind(unknown!)).toBe('process');
  });

  it('only show on process steps', () => {
    expect(stepKind({ type: 'decision', symbol: 'document' })).toBe('decision');
  });

  it('have an outline at any size', () => {
    for (const name of symbolNames)
      for (const [w, h] of [
        [56, 56],
        [240, 400],
      ] as const)
        expect(symbolPath(name, w, h)).not.toMatch(/NaN|undefined|e-/);
  });
});
