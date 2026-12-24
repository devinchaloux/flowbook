import { describe, expect, it } from 'vitest';
import { createSheet, type SheetData, type SheetKind } from '../format';
import { addOutline, parseOutline } from './outline';

/** Paste a list on an empty sheet, and read back its steps and connectors by label. */
function paste(text: string, kind: SheetKind = 'hubspotWorkflow') {
  const sheet = createSheet('Test', kind);
  addOutline(sheet, parseOutline(text, { hubspot: kind === 'hubspotWorkflow' }), {
    origin: { x: 0, y: 0 },
  });
  return { sheet, types: typesOf(sheet), links: linksOf(sheet) };
}
const typesOf = (sheet: SheetData) =>
  Object.fromEntries(sheet.nodes.map((n) => [n.label, n.type.replace('hubspot.', '')]));
const linksOf = (sheet: SheetData) => {
  const label = (id: string) => sheet.nodes.find((n) => n.id === id)!.label;
  return sheet.edges.map(
    (e) => `${label(e.source)} -${e.label ? `${e.label}-` : ''}> ${label(e.target)}`,
  );
};

describe('a list as a flow', () => {
  it('connects numbered or plain lines in order', () => {
    const { links, types } = paste('1. Form sent\n2. Set owner\n3. Wait 2 days\n4. End');
    expect(links).toEqual([
      'Form sent -> Set owner',
      'Set owner -> Wait 2 days',
      'Wait 2 days -> End',
    ]);
    expect(types).toEqual({
      'Form sent': 'trigger',
      'Set owner': 'action',
      'Wait 2 days': 'delay',
      End: 'end',
    });
  });

  it('runs the lines under Yes and No in order, and brings the branches back together', () => {
    const { links, types } = paste(
      [
        'Trigger: Form sent',
        'If country is US',
        '  - Yes',
        '    - Assign',
        '    - Call',
        '  - No - Hand to partner',
        'Add to list',
      ].join('\n'),
    );
    expect(types['If country is US']).toBe('branch');
    expect(links).toEqual([
      'Form sent -> If country is US',
      'If country is US -Yes-> Assign',
      'Assign -> Call',
      'If country is US -No-> Hand to partner',
      'Call -> Add to list',
      'Hand to partner -> Add to list',
    ]);
  });

  it('runs the lines under a labelled first step in order too, on any sheet', () => {
    const list = 'Paid?\n  Yes -> Assign\n    Wait 1 day\n    Call\n  No -> Skip';
    expect(paste(list, 'flowchart').links).toEqual([
      'Paid? -Yes-> Assign',
      'Assign -> Wait 1 day',
      'Wait 1 day -> Call',
      'Paid? -No-> Skip',
    ]);
  });

  it('leaves out branches that end, and lets a missing or empty answer go straight on', () => {
    expect(paste('Known?\n  Yes: End\n  No: Ask\nCall').links).toEqual([
      'Known? -Yes-> End',
      'Known? -No-> Ask',
      'Ask -> Call',
    ]);
    expect(paste('Known?\n  Yes: Greet\nCall').links).toEqual([
      'Known? -Yes-> Greet',
      'Greet -> Call',
      'Known? -No-> Call',
    ]);
    expect(paste('Known?\n  Yes: Greet\n  No:\nCall').links).toContain('Known? -No-> Call');
  });

  it('reads answers that are not indented', () => {
    expect(paste('Known?\nYes: Greet\nNo: Ask\nCall').links).toEqual([
      'Known? -Yes-> Greet',
      'Known? -No-> Ask',
      'Greet -> Call',
      'Ask -> Call',
    ]);
  });

  it('does not take a step that starts with "No" for an answer', () => {
    const { links, types } = paste('Call\n  No-show follow-up\n  Yes they came');
    expect(types.Call).toBe('trigger');
    expect(links).toEqual(['Call -> No-show follow-up', 'No-show follow-up -> Yes they came']);
  });

  it('starts another workflow at a trigger further down, and joins two in a row', () => {
    expect(paste('Trigger: A\nDo one\nTrigger: B\nDo two').links).toEqual([
      'A -> Do one',
      'B -> Do two',
    ]);
    expect(paste('Trigger: A\nTrigger: B\nDo one').links).toEqual(['A -> Do one', 'B -> Do one']);
  });

  it('keeps a goal on its own', () => {
    const { links, types } = paste('Trigger: Form sent\nGoal: Becomes a customer\nSet owner');
    expect(types['Becomes a customer']).toBe('goal');
    expect(links).toEqual(['Form sent -> Set owner']);
  });

  it('still branches from any step on a flowchart when lines are indented', () => {
    expect(paste('Plan\n  Design\n  Build\nShip', 'flowchart').links).toEqual([
      'Plan -> Design',
      'Plan -> Build',
      'Design -> Ship',
      'Build -> Ship',
    ]);
  });

  it('adds branches to a chosen question, and carries on from any other step', () => {
    const { sheet } = paste('Trigger: Form sent\nKnown?');
    const known = sheet.nodes[1]!.id;
    const items = parseOutline('Yes: Greet\nNo: Ask', { hubspot: true, underDecision: true });
    const [greet] = addOutline(sheet, items, { origin: { x: 0, y: 0 }, parentId: known });
    addOutline(sheet, parseOutline('Wait 1 day\nCall', { hubspot: true }), {
      origin: { x: 0, y: 0 },
      parentId: greet,
    });
    expect(linksOf(sheet).slice(1)).toEqual([
      'Known? -Yes-> Greet',
      'Known? -No-> Ask',
      'Greet -> Wait 1 day',
      'Wait 1 day -> Call',
    ]);
  });

  it('gives every step its own spot', () => {
    const { sheet } = paste('A\nB?\n  Yes:\n    C\n    D\n  No: E\nF\nGoal: G');
    const spots = new Set(sheet.nodes.map((n) => `${n.position.x},${n.position.y}`));
    expect(spots.size).toBe(sheet.nodes.length);
  });
});
