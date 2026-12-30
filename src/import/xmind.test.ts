import { describe, expect, it } from 'vitest';
import { exampleMaps, exampleXmind, makeZip, topic } from '../../e2e/xmindFile';
import { createWorkbook, serializeFlowbook, type SheetData } from '../format';
import { describeLost } from './lost';
import { colorFrom, convertXmind, readXmind } from './xmind';

const bytes = (b: Buffer<ArrayBuffer>) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const named = (sheet: SheetData, label: string) => sheet.nodes.find((n) => n.label === label)!;
const lines = (sheet: SheetData) => {
  const label = (id: string) => sheet.nodes.find((n) => n.id === id)!.label;
  return sheet.edges.map(
    (e) => `${label(e.source)} -${e.label ? ` ${e.label} -` : ''}> ${label(e.target)}`,
  );
};
const one = (root: object, more: object = {}) =>
  convertXmind([{ title: 'Map', rootTopic: root, ...more }]);

describe('an Xmind file', () => {
  it('becomes sheets that can be saved', async () => {
    const { sheets, lost } = await readXmind(bytes(exampleXmind()));
    expect(sheets.map((s) => [s.title, s.kind, s.layoutDirection])).toEqual([
      ['Teams', 'flowchart', 'right'],
      ['Route new leads', 'hubspotWorkflow', 'down'],
    ]);
    expect(lost.size).toBe(0);
    const file = { ...createWorkbook('Acme'), sheets };
    expect(() => serializeFlowbook(file)).not.toThrow();
  });

  it('that is damaged, old or has a password says so', async () => {
    await expect(readXmind(new ArrayBuffer(0))).rejects.toThrow('can’t read');
    await expect(readXmind(bytes(Buffer.from('x'.repeat(100))))).rejects.toThrow('can’t read');
    await expect(readXmind(bytes(makeZip({ 'content.json': '{' })))).rejects.toThrow('can’t read');
    await expect(readXmind(bytes(makeZip({ 'content.json': '[]' })))).rejects.toThrow('can’t read');
    await expect(readXmind(bytes(makeZip({ 'content.xml': '<x/>' })))).rejects.toThrow('older');
    const locked = { 'content.json': '#', 'manifest.json': '{"a":{"encryption-data":{}}}' };
    await expect(readXmind(bytes(makeZip(locked)))).rejects.toThrow('password');
  });
});

describe('topics', () => {
  it('keep their order, notes, color and folding', () => {
    const [teams] = convertXmind(exampleMaps()).sheets;
    expect(lines(teams!)).toEqual([
      'Acme -> Sales',
      'Sales -> East',
      'Sales -> West',
      'Acme -> Service',
    ]);
    expect(named(teams!, 'Sales').defaultCollapsed).toBe(true);
    expect(named(teams!, 'Service')).toMatchObject({
      details: 'Started in March',
      style: { color: 'yellow' },
    });
  });

  it('become HubSpot steps after a trigger, with answers on the connectors', () => {
    const sheet = convertXmind(exampleMaps()).sheets[1]!;
    expect(sheet.nodes.map((n) => [n.label, n.type])).toEqual([
      ['Route new leads', 'container'], // the sheet's name: nobody had named the central topic
      ['Form is submitted', 'hubspot.trigger'],
      ['Delay for 7 days', 'hubspot.delay'],
      ['If/Then Region = East', 'hubspot.branch'],
      ['Set owner to: the territory rep', 'hubspot.action'],
      ['If/Then Region = West', 'hubspot.branch'],
      ['Rotate owner among West reps', 'hubspot.action'],
      ['END', 'hubspot.end'],
    ]);
    expect(named(sheet, 'Form is submitted').hubspot).toEqual({
      objectType: 'Contact',
      reenrollment: true,
    });
    expect(lines(sheet).slice(2)).toEqual([
      'If/Then Region = East - Yes -> Set owner to: the territory rep',
      'If/Then Region = East - No -> If/Then Region = West',
      'If/Then Region = West - Yes -> Rotate owner among West reps',
      'If/Then Region = West - No -> END',
      'Set owner to: the territory rep - then -> If/Then Region = West',
    ]);
    expect(sheet.edges.at(-1)!.style).toEqual({ line: 'dashed' });
  });

  it('that lead up to a trigger go on it, and name the box around the workflow', () => {
    const { sheets } = one(
      topic('Lead handling', [
        topic('Properties', [topic('Region')]),
        topic('Automation', [
          topic('Title: Assign owner', [
            topic('Description: Picks a rep', [
              topic('Type: Contact', [
                topic('Trigger: Region is known', [
                  topic('Re-enrollment: Off', [topic('Rotate owner among reps')]),
                ]),
              ]),
            ]),
          ]),
          topic(
            'Clear owner',
            [topic('Trigger: Region is unknown', [topic('Edit record: clear the owner')])],
            { notes: { plain: { content: 'Asked for by sales' } } },
          ),
        ]),
      ]),
    );
    const sheet = sheets[0]!;
    const box = (label: string) =>
      sheet.nodes
        .filter((n) => n.parentId === named(sheet, label).id)
        .map((n) => [n.label, n.type]);
    expect(box('Assign owner')).toEqual([
      ['Region is known', 'hubspot.trigger'],
      ['Rotate owner among reps', 'hubspot.action'],
    ]);
    expect(box('Clear owner')).toHaveLength(2);
    expect(named(sheet, 'Region is known')).toMatchObject({
      hubspot: { objectType: 'Contact', reenrollment: false },
      details: 'Picks a rep',
    });
    expect(named(sheet, 'Region is unknown').details).toBe('Asked for by sales');
    expect(lines(sheet)).toEqual([
      'Lead handling -> Properties',
      'Properties -> Region',
      'Region is known -> Rotate owner among reps',
      'Region is unknown -> Edit record: clear the owner',
    ]);
  });

  it('above nothing but workflows are said at the top of the sheet', () => {
    const flow = (name: string) => topic(name, [topic(`Trigger: ${name}`, [topic('Send email')])]);
    const { sheets } = one(
      topic('Company clean-up', [topic('Automation', [flow('A'), flow('B')])]),
    );
    expect(sheets[0]!.metadata.summary).toBe('Company clean-up');
    expect(sheets[0]!.nodes.filter((n) => n.type === 'process')).toEqual([]);
  });

  it('that a line leads to, or that hold more than words, stay steps', () => {
    const type = topic('Type: Deal', [topic('Trigger: Won', [topic('Send email')])]);
    const { sheets } = one(topic('Root', [type, topic('Other')]), {
      relationships: [{ end1Id: 'x', end2Id: type.id }],
    });
    expect(named(sheets[0]!, 'Type: Deal').type).toBe('process');
  });

  it('that state a condition are not actions', () => {
    const { sheets } = one(
      topic('Trigger: Any', [
        topic('Branch', [topic('Owner is unknown', [topic('Send a survey')]), topic('Known')]),
        topic('Branch on tier', [topic('Tier is any of A, B', [topic('Edit record')])]),
      ]),
    );
    expect(
      ['Owner is unknown', 'Known', 'Tier is any of A, B'].map((l) => named(sheets[0]!, l).type),
    ).toEqual(['process', 'process', 'process']);
    expect(named(sheets[0]!, 'Edit record').type).toBe('hubspot.action');
  });

  it('stay plain steps on an ordinary map', () => {
    const { sheets } = one(
      topic('Where is the data?', [topic('If time allows', [topic('Branch offices')])]),
    );
    expect(sheets[0]!.nodes.map((n) => n.type)).toEqual(['process', 'process', 'process']);
  });

  it('that are too long keep all their text in the notes', () => {
    const text = 'word '.repeat(120).trim();
    const step = one(topic(text)).sheets[0]!.nodes[0]!;
    expect(step.label.length).toBeLessThanOrEqual(500);
    expect(step.details).toBe(text);
  });

  it('say what was crossed out', () => {
    const cut = { 'fo:text-decoration': 'line-through' };
    const { sheets } = one(
      topic('Root', [
        topic('Gone', [], { style: { properties: cut } }),
        topic('Keep this', [], {
          attributedTitle: [{ text: 'Keep ' }, { text: 'this', ...cut }],
        }),
      ]),
    );
    expect(named(sheets[0]!, 'Gone').details).toBe('Crossed out');
    expect(named(sheets[0]!, 'Keep this').details).toBe('Crossed out: “this”');
  });
});

describe('other parts of a map', () => {
  it('boxes, summaries and floating topics come along', () => {
    const summary = topic('Both matter');
    const { sheets } = one({
      ...topic('Root'),
      children: {
        attached: [topic('A', [topic('A1')]), topic('B'), topic('C')],
        summary: [summary],
        detached: [topic('Loose', [topic('End')])],
      },
      boundaries: [{ range: '(0,1)', title: 'First two' }],
      summaries: [{ range: '(1,2)', topicId: summary.id }],
    });
    const sheet = sheets[0]!;
    const box = sheet.nodes[0]!;
    expect([box.type, box.label]).toEqual(['container', 'First two']);
    expect(sheet.nodes.filter((n) => n.parentId === box.id).map((n) => n.label)).toEqual([
      'A',
      'A1',
      'B',
    ]);
    expect(lines(sheet)).toEqual([
      'Root -> A',
      'A -> A1',
      'Root -> B',
      'Root -> C',
      'B -> Both matter',
      'C -> Both matter',
      'Loose -> End',
    ]);
  });

  it('links go to web pages and sheets, and nothing else', () => {
    const target = topic('There');
    const { sheets, lost } = convertXmind([
      {
        title: 'One',
        rootTopic: topic('Root', [
          topic('Web', [], { href: 'https://example.com/a' }),
          topic('Map', [], { href: `xmind:#${target.id}` }),
          topic('Script', [], { href: 'javascript:alert(1)' }),
          topic('File', [], { href: 'xap:resources/a.pdf' }),
        ]),
      },
      { title: 'Two', rootTopic: target },
    ]);
    expect(named(sheets[0]!, 'Web').url).toBe('https://example.com/a');
    expect(named(sheets[0]!, 'Map').linkToSheetId).toBe(sheets[1]!.id);
    expect(named(sheets[0]!, 'Script').url).toBeUndefined();
    expect([...lost]).toEqual([['attached file', 1]]);
  });

  it('what has no place in Flowbook is counted', () => {
    const { lost } = one(
      topic('Root', [
        topic('A', [], { image: { src: 'xap:a.png' }, markers: [{ markerId: 'flag-red' }] }),
        topic('B', [], { image: { src: 'xap:b.png' }, href: 'xap:c.pdf' }),
      ]),
    );
    expect(describeLost(lost)).toBe('2 pictures, 1 icon, and 1 attached file');
  });

  it('odd content is skipped', () => {
    const odd = { title: 7, children: { attached: [null, 'x', {}] }, markers: 'x', labels: 'x' };
    expect(one(odd).sheets[0]!.nodes).toHaveLength(2);
  });
});

it('colors go to the closest one', () => {
  expect(
    ['#E32C2DFF', '#F6A04D', '#FDD834FF', '#00BC7B', '#486AFF', '#E18BEE'].map((c) => colorFrom(c)),
  ).toEqual(['red', 'orange', 'yellow', 'green', 'blue', 'purple']);
  expect(['#000229FF', '#ffffff', 'inherited', undefined].map((c) => colorFrom(c))).toEqual(
    Array(4).fill(undefined),
  );
  expect(colorFrom('#EEEBEE', true)).toBe('neutral');
});
