import { describe, expect, it } from 'vitest';
import { createSheet } from '../format';
import { addOutline, parseOutline } from '../model/outline';
import { instructionsFor, LIST_INSTRUCTIONS, readsLikeProse } from './listInstructions';

describe('AI instructions for a list', () => {
  it('has an example that reads the way the instructions say', () => {
    const sheet = createSheet('Test', 'hubspotWorkflow');
    // The example is the instructions' only code block, so it is what gets read.
    addOutline(sheet, parseOutline(LIST_INSTRUCTIONS, { hubspot: true }), {
      origin: { x: 0, y: 0 },
    });
    const label = (id: string) => sheet.nodes.find((n) => n.id === id)!.label;
    expect(
      sheet.edges.map(
        (e) => `${label(e.source)} -${e.label ? `${e.label}-` : ''}> ${label(e.target)}`,
      ),
    ).toEqual([
      'Contact submits the demo form -> Set property: Lead status = New',
      'Set property: Lead status = New -> Is it a large company?',
      'Is it a large company? -Yes-> Rotate owner among Enterprise reps',
      'Rotate owner among Enterprise reps -> Create task: Call the new lead',
      'Is it a large company? -No-> Send email: Welcome',
      'Create task: Call the new lead -> Wait 2 days',
      'Send email: Welcome -> Wait 2 days',
      'Wait 2 days -> Did they book a meeting?',
      'Did they book a meeting? -Yes-> End',
      'Did they book a meeting? -No-> Create task: Follow up',
    ]);
    expect(sheet.nodes.at(-1)).toMatchObject({ type: 'hubspot.goal', label: 'Meeting booked' });
    const rotate = sheet.nodes.find((n) => n.label.startsWith('Rotate'))!;
    expect(rotate.openQuestion).toBe('How many employees count as large?');
    expect(rotate.details ?? '').toBe('');
  });

  it('adds the text to work from only when there is some', () => {
    expect(instructionsFor('  ')).toBe(LIST_INSTRUCTIONS);
    expect(instructionsFor('Dana: hello')).toMatch(/The text to use:\n\nDana: hello\n$/);
  });

  it('tells a transcript or notes from a list', () => {
    expect(readsLikeProse('00:01 - Dana\nHi\n00:09 - Sam\nHello\n00:14 - Dana\nSo')).toBe(true);
    expect(readsLikeProse('Dana  0:03\nHi\nSam  0:09\nHello\nDana  1:02:14\nSo')).toBe(true);
    expect(
      readsLikeProse(
        'When a lead comes in from the website we look at the country first, and if it is in the US we hand it to the local team, otherwise it goes to a partner, who has two days to call before it comes back to us.',
      ),
    ).toBe(true);
    expect(readsLikeProse('')).toBe(false);
    expect(
      readsLikeProse(
        'Wait until 9:00\nSend at 10:30\nCall\nEmail\nReport at 17:00\nA\nB\nC\nD\nE\nF\nG\nH',
      ),
    ).toBe(false);
    expect(readsLikeProse(LIST_INSTRUCTIONS.split('```')[1]!)).toBe(false);
  });
});
