import { describe, expect, it } from 'vitest';
import { createSheet } from '../format';
import { addOutline, countSteps, parseOutline, type OutlineItem } from './outline';

const shape = (items: OutlineItem[]): unknown =>
  items.map((i) => ({
    label: i.label,
    ...(i.type ? { type: i.type } : {}),
    ...(i.edgeLabel ? { edge: i.edgeLabel } : {}),
    ...(i.passThrough ? { pass: true } : {}),
    ...(i.children.length ? { children: shape(i.children) } : {}),
  }));

describe('outline to tree', () => {
  it('nests by indentation with any bullet style', () => {
    const items = parseOutline(
      ['- New lead', '  * Enrich', '    1. Look up company', '  • Score', 'Done'].join('\n'),
    );
    expect(shape(items)).toEqual([
      {
        label: 'New lead',
        children: [
          { label: 'Enrich', children: [{ label: 'Look up company' }] },
          { label: 'Score' },
        ],
      },
      { label: 'Done' },
    ]);
  });

  it('reads tabs and Google Docs bullet glyphs', () => {
    expect(shape(parseOutline('A\n\tB\n\t\tC'))).toEqual([
      { label: 'A', children: [{ label: 'B', children: [{ label: 'C' }] }] },
    ]);
    expect(shape(parseOutline('● A\n○ B\n■ C\n● D'))).toEqual([
      { label: 'A', children: [{ label: 'B', children: [{ label: 'C' }] }] },
      { label: 'D' },
    ]);
  });

  it('makes decisions and labels their branches', () => {
    const items = parseOutline(
      [
        '? Is the owner assigned',
        '  Yes: Notify the owner',
        '  No:',
        '    Rotate owner',
        '    Create task',
        'Is it a partner?',
      ].join('\n'),
    );
    expect(shape(items)).toEqual([
      {
        label: 'Is the owner assigned',
        type: 'decision',
        children: [
          { label: 'Notify the owner', edge: 'Yes' },
          {
            label: '',
            edge: 'No',
            pass: true,
            children: [{ label: 'Rotate owner' }, { label: 'Create task' }],
          },
        ],
      },
      { label: 'Is it a partner?', type: 'decision' },
    ]);
    expect(countSteps(items)).toEqual({ steps: 5, decisions: 2 });
  });

  it('only reads "label:" as a branch under a decision', () => {
    expect(shape(parseOutline('Step\n  Note: call first'))).toEqual([
      { label: 'Step', children: [{ label: 'Note: call first' }] },
    ]);
  });

  it('sets types from [Type] for the kind of sheet', () => {
    const text = '[Start] Form submitted\n  [Delay] 2 days\n  [End] Done\n  [Decision] Big?';
    expect(shape(parseOutline(text, { hubspot: true }))).toEqual([
      {
        label: 'Form submitted',
        type: 'hubspot.trigger',
        children: [
          { label: '2 days', type: 'hubspot.delay' },
          { label: 'Done', type: 'hubspot.end' },
          { label: 'Big?', type: 'hubspot.branch' },
        ],
      },
    ]);
    expect(shape(parseOutline('[End] Done'))).toEqual([{ label: 'Done', type: 'terminal' }]);
    // Unknown words stay in the label.
    expect(shape(parseOutline('[Draft] Plan'))).toEqual([{ label: '[Draft] Plan' }]);
  });

  it('adds notes with ">"', () => {
    const [item] = parseOutline('Assign owner\n> Uses round robin\n> Sales team only');
    expect(item!.details).toBe('Uses round robin\nSales team only');
  });

  it('keeps open questions apart from notes', () => {
    const [item] = parseOutline(
      'Assign owner\n> Question: Which team?\n> Round robin\n> Open question: Weekends too?',
    );
    expect(item).toMatchObject({
      openQuestion: 'Which team?\nWeekends too?',
      details: 'Round robin',
    });
  });

  it('reads only the code block of an AI assistant’s answer', () => {
    const labels = (text: string) => parseOutline(text).map((i) => i.label);
    expect(labels('Here you go:\n\n```text\nA\nB\n```\n\nWant more?')).toEqual(['A', 'B']);
    expect(labels('A\nB\n```')).toEqual(['A', 'B']);
  });

  it('builds connected steps that do not overlap', () => {
    const sheet = createSheet('Test');
    const ids = addOutline(sheet, parseOutline('? Big deal\n  Yes: A\n    A1\n    A2\n  No: B'), {
      origin: { x: 0, y: 0 },
    });
    expect(ids).toHaveLength(5);
    expect(sheet.edges.map((e) => e.label ?? '')).toEqual(['Yes', '', '', 'No']);
    const spots = new Set(sheet.nodes.map((n) => `${n.position.x},${n.position.y}`));
    expect(spots.size).toBe(5);
  });

  it('starts a HubSpot sheet with a trigger and hangs steps from a chosen step', () => {
    const sheet = createSheet('Flow', 'hubspotWorkflow');
    const [first] = addOutline(sheet, parseOutline('Contact created\n  Set owner'), {
      origin: { x: 0, y: 0 },
    });
    expect(sheet.nodes.map((n) => n.type)).toEqual(['hubspot.trigger', 'hubspot.action']);
    addOutline(sheet, parseOutline('Send email'), { origin: { x: 0, y: 0 }, parentId: first });
    expect(sheet.nodes.at(-1)!.type).toBe('hubspot.action');
    expect(sheet.edges.filter((e) => e.source === first)).toHaveLength(2);
  });
});
