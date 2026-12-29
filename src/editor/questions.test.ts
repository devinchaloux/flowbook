import { describe, expect, it } from 'vitest';
import { delayFromLabel } from '../shared/hubspot';
import { endType, questionType } from './commands';

describe('a label ending in "?"', () => {
  it('makes a plain step a decision, and a HubSpot action a branch', () => {
    expect(questionType({ type: 'process', label: 'Has an owner?' })).toBe('decision');
    expect(questionType({ type: 'process', label: 'Has an owner? ' })).toBe('decision');
    expect(questionType({ type: 'hubspot.action', label: 'Is in a territory?' })).toBe(
      'hubspot.branch',
    );
  });

  it('leaves other steps and other labels alone', () => {
    expect(questionType({ type: 'process', label: 'Assign owner' })).toBeNull();
    expect(questionType({ type: 'note', label: 'Why this way?' })).toBeNull();
    expect(questionType({ type: 'process', symbol: 'document', label: 'Signed?' })).toBeNull();
    expect(questionType({ type: 'terminal', label: 'Done?' })).toBeNull();
    expect(questionType({ type: 'decision', label: 'Already a decision?' })).toBeNull();
  });
});

describe('a label that says to wait', () => {
  const read = (label: string, hubspot = {}) =>
    delayFromLabel({ type: 'hubspot.action', label, hubspot });

  it('makes a HubSpot action a delay, with its time', () => {
    expect(read('Wait 2 days')).toEqual({ delayKind: 'fixed', delay: '2 days' });
    expect(read('Delay for 1 business day')).toEqual({
      delayKind: 'fixed',
      delay: '1 business day',
    });
    expect(read('wait an hour, then check')).toEqual({ delayKind: 'fixed', delay: 'an hour' });
    expect(read('Wait until Monday')).toEqual({});
  });

  it('leaves other labels, other steps and picked actions alone', () => {
    expect(read('Wait for approval')).toBeNull();
    expect(read('Waitlist the contact')).toBeNull();
    expect(read('Wait 2 days', { actionType: 'Create task' })).toBeNull();
    expect(delayFromLabel({ type: 'process', label: 'Wait 2 days' })).toBeNull();
  });
});

describe('a step called "End"', () => {
  it('ends the flow, for a plain step or a HubSpot action', () => {
    expect(endType({ type: 'process', label: 'End' })).toBe('terminal');
    expect(endType({ type: 'hubspot.action', label: 'end of workflow' })).toBe('hubspot.end');
  });

  it('leaves longer labels and other steps alone', () => {
    expect(endType({ type: 'process', label: 'End the trial' })).toBeNull();
    expect(endType({ type: 'process', label: 'Send email' })).toBeNull();
    expect(endType({ type: 'note', label: 'End' })).toBeNull();
  });
});
