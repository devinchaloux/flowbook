import { describe, expect, it } from 'vitest';
import { questionType } from './commands';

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
    expect(questionType({ type: 'terminal', label: 'Done?' })).toBeNull();
    expect(questionType({ type: 'decision', label: 'Already a decision?' })).toBeNull();
  });
});
