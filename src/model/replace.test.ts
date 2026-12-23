import { describe, expect, it } from 'vitest';
import { createSheet, createWorkbook, parseFlowbook, serializeFlowbook } from '../format';
import { addChild, makeNode } from './graph';
import { canReplaceIn, replaceEverywhere, replaceInStep } from './replace';

function workbook() {
  const file = createWorkbook('Test');
  const one = createSheet('One');
  const two = createSheet('Two');
  file.sheets = [one, two];
  const start = makeNode('hubspot.trigger', 'Lead Status is known', { x: 0, y: 0 });
  start.hubspot = { criteria: 'lead status is New', reenrollment: true };
  one.nodes.push(start);
  addChild(one, start.id, { label: 'Other', edgeLabel: 'Lead status = New' });
  const action = makeNode('hubspot.action', 'Set property: Lead status = Open', { x: 0, y: 0 });
  action.hubspot = { actionType: 'Set property', property: 'Lead status', value: 'Open' };
  action.internalNotes = 'lead status';
  two.nodes.push(action);
  return { file, one, two, start, action };
}

describe('find and replace', () => {
  it('replaces on every sheet, in labels, notes, fields and connector labels', () => {
    const { file, one, start, action } = workbook();
    expect(replaceEverywhere(file, ' lead status ', 'Stage')).toEqual({ steps: 2, connectors: 1 });
    expect(start.label).toBe('Stage is known');
    expect(start.hubspot).toEqual({ criteria: 'Stage is New', reenrollment: true });
    expect(one.edges[0]!.label).toBe('Stage = New');
    expect(action.label).toBe('Set property: Stage = Open');
    expect(action.hubspot?.property).toBe('Stage');
    expect(action.internalNotes).toBe('Stage');
  });

  it('replaces in one step only', () => {
    const { file, two, start, action } = workbook();
    const at = { sheetId: two.id, nodeId: action.id };
    expect(replaceInStep(file, at, 'Lead status', 'Stage')).toBe(true);
    expect(replaceInStep(file, at, 'Lead status', 'Stage')).toBe(false);
    expect(start.label).toBe('Lead Status is known');
  });

  it('treats both texts literally, and leaves the choice of action alone', () => {
    const { file, action } = workbook();
    action.details = 'Costs (a+b)';
    replaceEverywhere(file, '(a+b)', '$& $1');
    expect(action.details).toBe('Costs $& $1');
    replaceEverywhere(file, 'Set property', 'Change');
    expect(action.hubspot?.actionType).toBe('Set property');
    expect(replaceEverywhere(file, '  ', 'x')).toEqual({ steps: 0, connectors: 0 });
  });

  it('follows capitals and plurals, and leaves other words alone', () => {
    const { file, action } = workbook();
    const swap = (text: string, from: string, to: string) => {
      action.details = text;
      replaceEverywhere(file, from, to);
      return action.details;
    };
    expect(swap('Contact owner, contacts, CONTACTS, hs_contact_id', 'contact', 'company')).toBe(
      'Company owner, companies, COMPANIES, hs_company_id',
    );
    expect(swap('Last contacted. The contact’s email', 'Contact', 'Company')).toBe(
      'Last contacted. The company’s email',
    );
    expect(swap('Companies and a company', 'company', 'contact')).toBe('Contacts and a contact');
    expect(swap('contacts', 'contacts', 'companies')).toBe('companies');
    expect(swap('Enterprise, enterprise', 'enterprise', 'SMB')).toBe('SMB, SMB');
    expect(swap('smb and SMBs', 'SMB', 'Mid-market')).toBe('mid-market and Mid-markets');
    expect(swap('Contact and deal', 'contact', '')).toBe(' and deal');
  });

  it('can keep to some steps, and the connectors between them', () => {
    const { file, one, two, start, action } = workbook();
    const other = one.nodes[1]!;
    const only = (nodes: string[], sheetId = one.id) => ({ sheetId, nodes: new Set(nodes) });
    expect(replaceEverywhere(file, 'lead status', 'Stage', only([start.id]))).toEqual({
      steps: 1,
      connectors: 0,
    });
    expect(action.label).toContain('Lead status');
    expect(
      replaceEverywhere(file, 'lead status', 'Stage', only([start.id, other.id])).connectors,
    ).toBe(1);
    expect(replaceEverywhere(file, 'lead status', 'Stage', only([action.id], two.id)).steps).toBe(
      1,
    );
    expect(canReplaceIn(action, 'stage')).toBe(true);
    expect(canReplaceIn(action, 'stag')).toBe(false);
  });

  it('never leaves text too long to save, or empty optional fields', () => {
    const { file, action } = workbook();
    replaceEverywhere(file, 'Lead status', 'x'.repeat(400));
    expect(action.hubspot?.property).toBe('Lead status');
    expect(() => parseFlowbook(serializeFlowbook(file))).not.toThrow();
    replaceEverywhere(file, 'Open', '');
    expect(action.hubspot).not.toHaveProperty('value');
  });
});
