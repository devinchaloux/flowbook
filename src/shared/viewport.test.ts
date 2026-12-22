import { describe, expect, it } from 'vitest';
import { fitViewport, nextZoom, panInto, readableViewport, startStep } from './viewport';

const view = { width: 1000, height: 600 };
const insets = { top: 70, right: 40, bottom: 40, left: 40 };

describe('opening at a readable zoom', () => {
  it('fits a small sheet whole, never above 100%, clear of the toolbar', () => {
    const bounds = { x: 0, y: 0, width: 400, height: 200 };
    const vp = readableViewport(bounds, null, view, insets, 'down');
    expect(vp.zoom).toBe(1);
    // Centered in the space under the toolbar.
    expect(vp.x).toBe(40 + (920 - 400) / 2);
    expect(vp.y).toBe(70 + (490 - 200) / 2);
  });

  it('fits whole when that is still 75% or more', () => {
    const bounds = { x: 0, y: 0, width: 1100, height: 400 };
    const vp = readableViewport(bounds, null, view, insets, 'down');
    expect(vp.zoom).toBeCloseTo(920 / 1100);
  });

  it('opens a tall sheet at 100% with the start at the top, centered across', () => {
    const bounds = { x: -500, y: 0, width: 1400, height: 2000 };
    const start = { x: 100, y: 0, width: 240, height: 70 };
    const vp = readableViewport(bounds, start, view, insets, 'down');
    expect(vp.zoom).toBe(1);
    expect(vp.y).toBe(70);
    // The start's center is in the middle of the space between the insets.
    expect(vp.x + start.x + start.width / 2).toBe(40 + 920 / 2);
  });

  it('never scrolls past the edge of the diagram to center the start', () => {
    const bounds = { x: 0, y: 0, width: 3000, height: 2000 };
    const start = { x: 0, y: 0, width: 240, height: 70 };
    const vp = readableViewport(bounds, start, view, insets, 'down');
    // Centering would leave empty space on the left; the left edge stays at the inset.
    expect(vp.x).toBe(40);
  });

  it('left-to-right sheets start at the left edge', () => {
    const bounds = { x: 0, y: -800, width: 3000, height: 1600 };
    const start = { x: 0, y: -35, width: 240, height: 70 };
    const vp = readableViewport(bounds, start, view, insets, 'right');
    expect(vp.zoom).toBe(1);
    expect(vp.x).toBe(40);
    expect(vp.y + start.y + start.height / 2).toBe(70 + 490 / 2);
  });

  it('Fit can go below the readable zoom, down to the minimum', () => {
    const bounds = { x: 0, y: 0, width: 9200, height: 100 };
    expect(fitViewport(bounds, view, insets).zoom).toBeCloseTo(0.1);
    expect(fitViewport(bounds, view, insets, { minZoom: 0.2 }).zoom).toBe(0.2);
  });
});

describe('the start of a flow', () => {
  const steps = [
    { id: 'goal', x: -300, y: 0, width: 200, height: 60 },
    { id: 'trigger', x: 0, y: 0, width: 200, height: 60 },
    { id: 'next', x: 0, y: 120, width: 200, height: 60 },
  ];
  const edges = [{ source: 'trigger', target: 'next' }];

  it('is a step with something after it and nothing before it', () => {
    expect(startStep(steps, edges, 'down')?.id).toBe('trigger');
  });

  it('falls back to the top-left step when nothing is connected', () => {
    expect(startStep(steps, [], 'down')?.id).toBe('goal');
    expect(startStep([], [], 'down')).toBeNull();
  });
});

describe('zoom steps', () => {
  it('step through fixed levels within the limits', () => {
    expect(nextZoom(1, 1)).toBe(1.1);
    expect(nextZoom(1, -1)).toBe(0.9);
    expect(nextZoom(0.38, 1)).toBe(0.5);
    expect(nextZoom(0.999, 1)).toBe(1.1);
    expect(nextZoom(2, 1, 0.1, 2)).toBe(2);
    expect(nextZoom(0.1, -1)).toBe(0.1);
  });
});

describe('panInto', () => {
  const area = { x: 20, y: 20, width: 100, height: 100 };
  it('leaves what is in sight alone, and moves the rest as little as possible', () => {
    expect(panInto({ x: 30, y: 30, width: 50, height: 50 }, area)).toEqual({ dx: 0, dy: 0 });
    expect(panInto({ x: 100, y: 0, width: 50, height: 50 }, area)).toEqual({ dx: -30, dy: 20 });
  });
  it('keeps the top and left edges in sight when it does not fit', () => {
    expect(panInto({ x: 50, y: 50, width: 300, height: 300 }, area)).toEqual({ dx: -30, dy: -30 });
  });
});
