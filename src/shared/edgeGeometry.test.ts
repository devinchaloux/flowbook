import { describe, expect, it } from 'vitest';
import { arrowsOf, markersOf } from './edgeGeometry';

const edge = (arrows?: string) => ({ id: 'e', source: 'a', target: 'b', style: { arrows } });

describe('arrowheads', () => {
  it('point where the connector leads unless the file says otherwise', () => {
    expect(arrowsOf(undefined)).toBe('end');
    expect(markersOf(edge())).toMatchObject({ markerStart: undefined, markerEnd: {} });
    expect(markersOf(edge('both')).markerStart).toBeDefined();
    expect(markersOf(edge('none'))).toEqual({ markerStart: undefined, markerEnd: undefined });
  });

  it('from a newer Flowbook show as an ordinary arrow', () => {
    expect(arrowsOf(edge('from-the-future'))).toBe('end');
  });
});
