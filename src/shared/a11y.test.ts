import { describe, expect, it } from 'vitest';
import type { FlowNodeData } from '../format';
import { nearestInDirection } from '../viewer/keyboardNav';
import { contrast, inkOn, readableOnWhite } from './brand';
import { stepAriaLabel } from './stepLabel';

const step = (over: Partial<FlowNodeData>): FlowNodeData =>
  ({
    id: 'a',
    type: 'process',
    label: 'Assign owner',
    position: { x: 0, y: 0 },
    ...over,
  }) as FlowNodeData;

describe('step labels for screen readers', () => {
  it('say the type, the label and what is around the step', () => {
    expect(stepAriaLabel(step({}))).toBe('Process step: Assign owner');
    expect(stepAriaLabel(step({ label: ' ', details: 'Ask sales first' }))).toBe(
      'Process step: Untitled, has notes',
    );
    expect(stepAriaLabel(step({ type: 'decision', label: 'Region?' }), { hidden: 1 })).toBe(
      'Decision: Region?, 1 more step hidden',
    );
    expect(stepAriaLabel(step({}), { linkTitle: 'Nurture' })).toBe(
      'Process step: Assign owner, continues on the sheet “Nurture”',
    );
    expect(
      stepAriaLabel(step({ type: 'container', containerStyle: 'lane', label: 'Sales' }), {
        inside: 3,
      }),
    ).toBe('Swimlane: Sales, closed, 3 steps inside');
  });
});

describe('arrow keys between steps', () => {
  // A decision with three steps below it, and one further down under the middle one.
  const boxes = [
    { id: 'top', x: 100, y: 0, width: 100, height: 40 },
    { id: 'left', x: 0, y: 100, width: 100, height: 40 },
    { id: 'mid', x: 110, y: 100, width: 80, height: 40 },
    { id: 'right', x: 220, y: 100, width: 100, height: 40 },
    { id: 'below', x: 110, y: 200, width: 80, height: 40 },
  ];
  it('go to the nearest step that way, favoring steps in line', () => {
    expect(nearestInDirection(boxes, 'top', 'down')).toBe('mid');
    expect(nearestInDirection(boxes, 'mid', 'left')).toBe('left');
    expect(nearestInDirection(boxes, 'mid', 'right')).toBe('right');
    expect(nearestInDirection(boxes, 'left', 'up')).toBe('top');
    expect(nearestInDirection(boxes, 'mid', 'down')).toBe('below');
  });
  it('stay put at the edge', () => {
    expect(nearestInDirection(boxes, 'top', 'up')).toBeUndefined();
    expect(nearestInDirection(boxes, 'right', 'right')).toBeUndefined();
  });
});

describe('brand colors', () => {
  it('pick the text color with more contrast on the brand color', () => {
    expect(inkOn('#7c3aed')).toBe('#ffffff');
    // Mid orange: dark text reads better than white.
    expect(inkOn('#e57c2d')).toBe('#1d2330');
  });
  it('darken a light brand color just enough for text on white', () => {
    expect(readableOnWhite('#2f5bd3')).toBe('#2f5bd3');
    const yellow = readableOnWhite('#f5c518');
    expect(contrast(yellow, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrast(yellow, '#ffffff')).toBeLessThan(5);
  });
});
