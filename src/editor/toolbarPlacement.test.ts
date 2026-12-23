import { describe, expect, it } from 'vitest';
import { placeToolbar, type Box } from './toolbarPlacement';

const box = (left: number, top: number, width: number, height: number): Box => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});
const base = {
  target: box(500, 400, 200, 80),
  size: { width: 300, height: 34 },
  view: { width: 1280, height: 700 },
  zoom: 1,
  steps: [] as Box[],
  labels: [] as Box[],
  panels: [] as Box[],
};

describe('placeToolbar', () => {
  it('sits centered just above the selection, clear of its "+"', () => {
    expect(placeToolbar(base)).toEqual({ x: 450, y: 341, docked: false });
  });

  it('goes past the label of the connector leading in', () => {
    const place = placeToolbar({ ...base, labels: [box(560, 360, 80, 20)] });
    expect(place).toEqual({ x: 450, y: 318, docked: false });
  });

  it('goes below when a step is in the way above, or the top is too near', () => {
    expect(placeToolbar({ ...base, steps: [box(500, 300, 200, 60)] }).y).toBe(505);
    expect(placeToolbar({ ...base, target: box(500, 20, 200, 80) }).y).toBe(125);
  });

  it('goes beside the steps when there is no room above or below', () => {
    const steps = [box(500, 300, 200, 60), box(500, 515, 200, 60)];
    expect(placeToolbar({ ...base, steps })).toEqual({ x: 725, y: 423, docked: false });
  });

  it('docks at the top when every side is taken, or the steps are small', () => {
    const steps = [box(260, 300, 680, 60), box(260, 515, 680, 60)];
    steps.push(box(260, 400, 200, 60), box(740, 400, 200, 60));
    expect(placeToolbar({ ...base, steps })).toEqual({ x: 490, y: 12, docked: true });
    expect(placeToolbar({ ...base, zoom: 0.4 })).toEqual({ x: 490, y: 12, docked: true });
  });

  it('docks while the selection is scrolled out of sight', () => {
    expect(placeToolbar({ ...base, target: box(500, 900, 200, 80) }).docked).toBe(true);
    expect(placeToolbar({ ...base, target: box(-300, 400, 200, 80) }).docked).toBe(true);
  });

  it('sits beside a connector, on the side with room', () => {
    // The middle of a connector in the gap between two steps.
    const steps = [box(500, 300, 200, 60), box(500, 422, 200, 60)];
    const edge = { ...base, connector: true, target: box(600, 391, 0, 0), steps };
    expect(placeToolbar(edge)).toEqual({ x: 614, y: 374, docked: false });
    const right = [...steps, box(720, 360, 200, 60)];
    expect(placeToolbar({ ...edge, steps: right })).toEqual({ x: 286, y: 374, docked: false });
  });

  it('docks under a panel that is already at the top, such as Find', () => {
    const panels = [box(480, 15, 320, 42)];
    expect(placeToolbar({ ...base, zoom: 0.4, panels }).y).toBe(65);
  });

  it('stays inside the canvas at its sides', () => {
    expect(placeToolbar({ ...base, target: box(-20, 400, 200, 80) }).x).toBe(8);
    expect(placeToolbar({ ...base, target: box(1150, 400, 200, 80) }).x).toBe(972);
  });
});
