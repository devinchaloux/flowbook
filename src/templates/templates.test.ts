import { describe, expect, it } from 'vitest';
import { createWorkbook, parseFlowbook, serializeFlowbook } from '../format';
import { builtInTemplates, sheetFromTemplate } from './builtIn';
import { copySheets, workbookFromTeamTemplate } from './templateActions';

describe('templates', () => {
  it.each(builtInTemplates.map((t) => [t.title, t] as const))(
    '"%s" builds a valid, connected sheet',
    (_, template) => {
      const file = createWorkbook(template.title);
      file.sheets = [sheetFromTemplate(template)];
      const sheet = parseFlowbook(serializeFlowbook(file)).sheets[0]!;
      expect(sheet.nodes.length).toBeGreaterThan(5);
      expect(sheet.edges.length).toBeGreaterThan(4);
      expect(sheet.nodes.every((n) => n.label.trim())).toBe(true);
    },
  );

  it('fills in HubSpot action types and waits from the labels', () => {
    const sheet = sheetFromTemplate(builtInTemplates.find((t) => t.id === 'lead-routing')!);
    const rotate = sheet.nodes.find((n) => n.label.startsWith('Rotate owner'))!;
    expect(rotate.hubspot?.actionType).toBe('Rotate owner');
    const wait = sheet.nodes.find((n) => n.type === 'hubspot.delay')!;
    expect(wait.hubspot).toEqual({ delayKind: 'fixed', delay: '1 business day' });
    expect(sheet.nodes[0]!.type).toBe('hubspot.trigger');
  });

  it('copies a team template with new ids, keeping links between its sheets', () => {
    const template = createWorkbook('Team template');
    const [a] = template.sheets;
    const b = { ...structuredClone(a!), id: 'b', title: 'B' };
    a!.nodes.push({
      id: 'n',
      type: 'process',
      label: 'Go to B',
      details: '',
      position: { x: 0, y: 0 },
      linkToSheetId: 'b',
    });
    template.sheets.push(b);
    const copy = workbookFromTeamTemplate(template);
    expect(copy.workbook.id).not.toBe(template.workbook.id);
    expect(copy.sheets.map((s) => s.id)).not.toContain('b');
    expect(copy.sheets[0]!.nodes[0]!.linkToSheetId).toBe(copy.sheets[1]!.id);
    expect(copy.sheets.map((s) => s.metadata.status)).toEqual(['draft', 'draft']);
    // Links to sheets that weren't copied are dropped.
    expect(copySheets([a!])[0]!.nodes[0]!.linkToSheetId).toBeUndefined();
  });
});
