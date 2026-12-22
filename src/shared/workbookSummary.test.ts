import { describe, expect, it } from 'vitest';
import {
  createSheet,
  createWorkbook,
  parseFlowbook,
  type FlowbookFile,
  type FlowNodeData,
} from '../format';
import { makeNode } from '../model/graph';
import { makeDeliverable } from '../share/deliverable';
import { assetsOf, openQuestionsOf, toTable, triggersOf } from './workbookSummary';

const step = (
  type: FlowNodeData['type'],
  label: string,
  more: Partial<FlowNodeData> = {},
): FlowNodeData => ({ ...makeNode(type, label, { x: 0, y: 0 }), ...more });

function workbook(...sheets: [string, FlowNodeData[]][]): FlowbookFile {
  const file = createWorkbook();
  file.sheets = sheets.map(([title, nodes]) => ({
    ...createSheet(title, 'hubspotWorkflow'),
    nodes,
  }));
  return file;
}
const uses = (file: FlowbookFile) =>
  assetsOf(file).map((a) => [a.kind, a.name, a.uses.map((u) => `${u.sheetTitle}: ${u.how}`)]);

describe('properties and assets', () => {
  it('gathers one property from every sheet, however its name is written', () => {
    const file = workbook(
      [
        'Routing',
        [
          step('hubspot.trigger', 'Contact updated', {
            hubspot: { criteria: 'Lifecycle Stage is Lead AND Country is US' },
          }),
          step('hubspot.action', 'Set property: Lifecycle stage = MQL', {
            hubspot: { actionType: 'Set property', property: 'Lifecycle stage', value: 'MQL' },
          }),
        ],
      ],
      ['Nurture', [step('hubspot.branch', 'Stage?', { hubspot: { property: 'lifecyclestage' } })]],
    );
    expect(uses(file)).toEqual([
      [
        'property',
        'Lifecycle stage',
        ['Routing: Set to MQL', 'Nurture: Checked', 'Routing: In the criteria'],
      ],
    ]);
  });

  it('reads the label when the fields are empty, and skips blanks', () => {
    const file = workbook([
      'Routing',
      [
        step('hubspot.action', 'Rotate owner among SMB reps'),
        step('hubspot.action', 'Set property: ___ = ___', {
          hubspot: { actionType: 'Set property' },
        }),
        step('hubspot.action', 'Copy Company owner to Contact owner', {
          hubspot: { actionType: 'Copy property value' },
        }),
        step('process', 'Send email: not a HubSpot step'),
      ],
    ]);
    expect(uses(file)).toEqual([
      ['property', 'Company owner', ['Routing: Copied to Contact owner']],
      ['property', 'Contact owner', ['Routing: Copied from Company owner']],
      ['people', 'SMB reps', ['Routing: Assigned records']],
    ]);
  });

  it('finds a property in criteria only as a whole name', () => {
    const file = workbook([
      'Routing',
      [
        step('hubspot.action', 'Set', {
          hubspot: { actionType: 'Set property', property: 'Stage (new)' },
        }),
        step('hubspot.goal', 'No', { hubspot: { criteria: 'Backstage (new) is known' } }),
        step('hubspot.goal', 'Yes', { hubspot: { criteria: 'stage (new) is known' } }),
      ],
    ]);
    expect(assetsOf(file)[0]!.uses.map((u) => u.label)).toEqual(['Set', 'Yes']);
  });
});

describe('open questions and internal notes', () => {
  const file = workbook([
    'Routing',
    [
      step('hubspot.trigger', 'Form submitted', {
        openQuestion: ' Which form? ',
        internalNotes: 'They have three demo forms',
      }),
    ],
  ]);

  it('lists the questions and what starts a sheet', () => {
    expect(openQuestionsOf(file)).toMatchObject([
      { question: 'Which form?', label: 'Form submitted', sheetTitle: 'Routing' },
    ]);
    expect(triggersOf(file.sheets[0]!)).toBe('Form submitted');
  });

  it('keeps both in the file, and only the question in what clients get', () => {
    const saved = parseFlowbook(JSON.stringify(file));
    expect(saved.sheets[0]!.nodes[0]!.internalNotes).toBe('They have three demo forms');
    const shared = JSON.stringify(
      makeDeliverable(saved, [saved.sheets[0]!.id], { includeLogos: true }),
    );
    expect(shared).toContain('Which form?');
    expect(shared).not.toContain('three demo forms');
    expect(shared).not.toContain('internalNotes');
  });
});

it('tables paste as one row per line, and never as formulas', () => {
  expect(
    toTable([
      ['a\tb', 'c\nd'],
      ['=1+1', ''],
    ]),
  ).toBe("a b\tc d\n'=1+1\t");
});
