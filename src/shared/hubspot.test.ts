import { describe, expect, it } from 'vitest';
import { actionPatterns, actionTypes, fieldsFromLabel, inferActionType } from './hubspot';

describe('fieldsFromLabel', () => {
  it('reads each blank of the pattern into its field', () => {
    expect(fieldsFromLabel('Set property', 'Set property: Lead status = New')).toEqual({
      property: 'Lead status',
      value: 'New',
    });
    expect(fieldsFromLabel('Create record', 'Create deal')).toEqual({ objectType: 'deal' });
    expect(fieldsFromLabel('Send email', 'Send email: Welcome series #1')).toEqual({
      value: 'Welcome series #1',
    });
  });

  it('gives the last blank the rest of the label', () => {
    expect(fieldsFromLabel('Set property', 'Set property: Note = a = b')).toEqual({
      property: 'Note',
      value: 'a = b',
    });
  });

  it('leaves blanks still to fill empty', () => {
    expect(fieldsFromLabel('Set property', actionPatterns['Set property'].label)).toEqual({
      property: '',
      value: '',
    });
    expect(fieldsFromLabel('Set property', 'Set property: Lifecycle stage = ___')).toEqual({
      property: 'Lifecycle stage',
      value: '',
    });
  });

  it('ignores case and surrounding space', () => {
    expect(fieldsFromLabel('Add to list', '  add to LIST: Paid ads  ')).toEqual({
      value: 'Paid ads',
    });
  });

  it('is null for a label someone wrote their own way, or no known action', () => {
    expect(fieldsFromLabel('Set property', 'Update the lead status')).toBeNull();
    expect(fieldsFromLabel(undefined, 'Set property: a = b')).toBeNull();
    expect(fieldsFromLabel('Something else', 'Something else')).toBeNull();
  });

  it('reads back every pattern it offers', () => {
    for (const action of actionTypes) {
      const fields = fieldsFromLabel(action, actionPatterns[action].label);
      expect(Object.keys(fields!)).toEqual(actionPatterns[action].fields);
    }
  });
});

describe('inferActionType', () => {
  it('knows an action from how its label starts', () => {
    expect(inferActionType('Set property: Lead status = New')).toBe('Set property');
    expect(inferActionType('send email: Welcome')).toBe('Send email');
    expect(inferActionType('Update the lead')).toBeUndefined();
  });
});
