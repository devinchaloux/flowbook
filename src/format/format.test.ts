import { readFileSync } from 'node:fs';
import { produce } from 'immer';
import { describe, expect, it } from 'vitest';
import {
  CURRENT_VERSION,
  FlowbookFormatError,
  createWorkbook,
  parseFlowbook,
  serializeFlowbook,
  suggestedFileName,
} from './index';

const sample = readFileSync(new URL('../../samples/example.flowbook', import.meta.url), 'utf8');

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- tests edit arbitrary JSON
function sampleWith(change: (doc: Record<string, any>) => void): string {
  const doc = JSON.parse(sample);
  change(doc);
  return JSON.stringify(doc);
}

describe('parseFlowbook', () => {
  it('reads the sample workbook', () => {
    const file = parseFlowbook(sample);
    expect(file.workbook.title).toBe('Example Co. RevOps workflows');
    expect(file.sheets).toHaveLength(2);
    expect(file.sheets[0]?.nodes[0]?.hubspot?.objectType).toBe('Contact');
  });

  it('fills in defaults for optional fields', () => {
    const file = parseFlowbook(
      sampleWith((d) => {
        delete d.sheets[1].metadata;
        delete d.sheets[1].layoutMode;
        delete d.sheets[1].nodes[0].details;
      }),
    );
    expect(file.sheets[1]?.metadata).toEqual({});
    expect(file.sheets[1]?.layoutMode).toBe('tidy');
    expect(file.sheets[1]?.nodes[0]?.details).toBe('');
  });

  it('keeps HubSpot fields saved before actions had their own, and the newer ones', () => {
    const older = { actionType: 'Rotate owner', property: 'hubspot_owner_id', value: 'SMB reps' };
    const newer = { actionType: 'Create task', value: 'Call', assignee: 'Owner', due: '1 day' };
    const file = parseFlowbook(
      sampleWith((d) => {
        d.sheets[0].nodes[0].hubspot = older;
        d.sheets[0].nodes[1].hubspot = newer;
      }),
    );
    const back = parseFlowbook(serializeFlowbook(file));
    expect(back.sheets[0]!.nodes[0]!.hubspot).toEqual(older);
    expect(back.sheets[0]!.nodes[1]!.hubspot).toEqual(newer);
  });

  it('keeps fields from a newer Flowbook through opening, editing and saving', () => {
    const file = parseFlowbook(
      sampleWith((d) => {
        d.workbook.future = { a: [1, 2] };
        d.sheets[0].nodes[0].future = 'step';
        d.sheets[0].nodes[0].hubspot.future = true;
        d.sheets[1].edges[0].future = null;
      }),
    );
    const edited = produce(file, (d) => {
      d.sheets[0]!.nodes[0]!.label = 'Renamed';
      d.sheets[0]!.nodes.reverse();
    });
    const saved = JSON.parse(serializeFlowbook(edited));
    const step = saved.sheets[0].nodes.at(-1);
    expect(step).toMatchObject({ label: 'Renamed', future: 'step', hubspot: { future: true } });
    expect(saved.workbook.future).toEqual({ a: [1, 2] });
    expect(saved.sheets[1].edges[0].future).toBeNull();
    expect(saved.sheets[0].nodes[0]).not.toHaveProperty('future');
  });

  it('rejects text that is not JSON', () => {
    expect(() => parseFlowbook('not json')).toThrow(FlowbookFormatError);
  });

  it('rejects JSON that is not a Flowbook file', () => {
    expect(() => parseFlowbook('{"hello":"world"}')).toThrow('not a Flowbook file');
    expect(() => parseFlowbook('[1,2,3]')).toThrow('not a Flowbook file');
  });

  it('explains when a file comes from a newer version', () => {
    const text = sampleWith((d) => (d.version = CURRENT_VERSION + 1));
    expect(() => parseFlowbook(text)).toThrow('newer version of Flowbook');
  });

  it('rejects a connector that points to a missing node', () => {
    const text = sampleWith((d) => (d.sheets[0].edges[0].target = 'nope'));
    expect(() => parseFlowbook(text)).toThrow('points to missing node "nope"');
  });

  it('rejects duplicate node ids', () => {
    const text = sampleWith((d) => (d.sheets[0].nodes[1].id = 'n1'));
    expect(() => parseFlowbook(text)).toThrow('Duplicate node id "n1"');
  });

  it('rejects a link to a sheet that does not exist', () => {
    const text = sampleWith((d) => (d.sheets[0].nodes[3].linkToSheetId = 'gone'));
    expect(() => parseFlowbook(text)).toThrow('links to missing sheet "gone"');
  });

  it('rejects a workbook with no sheets', () => {
    const text = sampleWith((d) => (d.sheets = []));
    expect(() => parseFlowbook(text)).toThrow(FlowbookFormatError);
  });

  it('rejects unknown node types', () => {
    const text = sampleWith((d) => (d.sheets[0].nodes[0].type = 'spaceship'));
    expect(() => parseFlowbook(text)).toThrow(FlowbookFormatError);
  });
});

describe('serializeFlowbook', () => {
  it('round-trips without changes', () => {
    const file = parseFlowbook(sample);
    expect(parseFlowbook(serializeFlowbook(file))).toEqual(file);
  });

  it('writes a new workbook that reads back', () => {
    const file = createWorkbook('Test', new Date('2026-12-15T00:00:00Z'));
    const back = parseFlowbook(serializeFlowbook(file));
    expect(back.workbook.title).toBe('Test');
    expect(back.sheets).toHaveLength(1);
    expect(back.version).toBe(CURRENT_VERSION);
  });

  it('refuses to write an invalid document', () => {
    const file = createWorkbook();
    file.workbook.title = '';
    expect(() => serializeFlowbook(file)).toThrow();
  });
});

describe('suggestedFileName', () => {
  it('removes characters that are not allowed in file names', () => {
    expect(suggestedFileName('Acme: Lead/Routing?')).toBe('Acme - Lead - Routing.flowbook');
  });
  it('falls back for empty titles', () => {
    expect(suggestedFileName('  ')).toBe('Untitled workbook.flowbook');
  });

  it('accepts only web links as a source link', () => {
    const file = createWorkbook('Links');
    file.sheets[0]!.metadata.sourceUrl = 'javascript:alert(1)';
    expect(() => parseFlowbook(JSON.stringify(file))).toThrow(FlowbookFormatError);
    file.sheets[0]!.metadata.sourceUrl = 'https://app.hubspot.com/workflows/1';
    expect(parseFlowbook(JSON.stringify(file)).sheets[0]!.metadata.sourceUrl).toBe(
      'https://app.hubspot.com/workflows/1',
    );
  });
});
