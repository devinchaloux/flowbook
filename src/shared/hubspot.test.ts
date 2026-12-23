import { describe, expect, it } from 'vitest';
import type { HubspotFieldsData } from '../format';
import { makeNode } from '../model/graph';
import {
  actionFields,
  actionPatterns,
  actionTypes,
  fieldsFromLabel,
  hubspotFieldLabel,
  hubspotFieldsOf,
  fieldsAfterRename,
  inferActionType,
} from './hubspot';

const action = (hubspot: HubspotFieldsData) => ({
  ...makeNode('hubspot.action', 'Step', { x: 0, y: 0 }),
  hubspot,
});
/** The fields the details panel shows, by name. */
const shown = (hubspot: HubspotFieldsData) =>
  hubspotFieldsOf(action(hubspot)).map((key) => hubspotFieldLabel(action(hubspot), key));

describe('action fields', () => {
  it('fit the action', () => {
    expect(shown({ actionType: 'Rotate owner' })).toEqual(['Action', 'Team or users']);
    expect(shown({ actionType: 'Create task' })).toEqual(['Action', 'Title', 'Assigned to', 'Due']);
    expect(shown({ actionType: 'Send email' })).toEqual(['Action', 'Email name']);
    expect(shown({ actionType: 'webhook ' })).toEqual(['Action', 'URL']);
    expect(shown({ actionType: 'Set property' })).toEqual(['Action', 'Property', 'Value']);
  });

  it('stay general for no action, or one HubSpot’s list doesn’t have', () => {
    expect(shown({})).toEqual(['Action', 'Property', 'Value']);
    expect(shown({ actionType: 'Rotate record to owner' })).toEqual([
      'Action',
      'Property',
      'Value',
    ]);
  });

  it('never hide something already filled in', () => {
    expect(
      shown({ actionType: 'Rotate owner', property: 'hubspot_owner_id', value: 'SMB' }),
    ).toEqual(['Action', 'Property', 'Team or users']);
  });

  it('include every field a label fills', () => {
    for (const a of actionTypes)
      expect(actionFields[a].map((f) => f.key)).toEqual(
        expect.arrayContaining(actionPatterns[a].fields),
      );
  });
});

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

describe('fieldsAfterRename', () => {
  const wait = {
    type: 'hubspot.delay',
    label: 'Wait 3 days',
    hubspot: { delayKind: 'fixed', delay: '3 days' },
  } as const;
  const task = {
    type: 'hubspot.action',
    label: 'Create task: Call',
    hubspot: { actionType: 'Create task', value: 'Call', assignee: 'Owner' },
  } as const;

  it('follows the new label when the old one had filled the fields in', () => {
    expect(fieldsAfterRename(wait, 'Wait 1 week')).toEqual({ delayKind: 'fixed', delay: '1 week' });
    expect(fieldsAfterRename(task, 'Send email: Hello')).toEqual({
      actionType: 'Send email',
      value: 'Hello',
      assignee: 'Owner',
    });
  });

  it('leaves what someone set, and labels that say nothing about the fields', () => {
    expect(fieldsAfterRename(wait, 'Give them time')).toBeNull();
    expect(fieldsAfterRename(task, 'Call the new lead')).toBeNull();
    const edited = { ...wait, hubspot: { ...wait.hubspot, delay: '5 days' } };
    expect(fieldsAfterRename(edited, 'Wait 1 week')).toBeNull();
  });
});

describe('inferActionType', () => {
  it('knows an action from how its label starts', () => {
    expect(inferActionType('Set property: Lead status = New')).toBe('Set property');
    expect(inferActionType('send email: Welcome')).toBe('Send email');
    expect(inferActionType('Notify the deal owner')).toBe('Send internal notification');
    expect(inferActionType('Enroll in Renewals')).toBe('Enroll in another workflow');
    expect(inferActionType('Copy Company owner to Contact owner')).toBe('Copy property value');
    expect(inferActionType('Create task: Call them')).toBe('Create task');
    expect(inferActionType('Update the lead')).toBeUndefined();
  });
});
