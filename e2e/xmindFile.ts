import { deflateRawSync } from 'node:zlib';

/** A zip holding these files, the way Xmind writes one. (Checksums are left at zero: nothing reads them.) */
export function makeZip(files: Record<string, string>): Buffer<ArrayBuffer> {
  const parts: Buffer[] = [];
  const entries: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(text);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(at, 42);
    parts.push(local, Buffer.from(name), data);
    entries.push(entry, Buffer.from(name));
    at += 30 + name.length + data.length;
  }
  const directory = Buffer.concat(entries);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, directory, end]);
}

let ids = 0;

/** A topic with others under it. `extra` is whatever else Xmind keeps on it. */
export const topic = (title: string, under: object[] = [], extra: object = {}) => ({
  id: `topic-${++ids}`,
  title,
  ...(under.length ? { children: { attached: under } } : {}),
  ...extra,
});

/** Made-up maps, with the parts that real ones have. */
export function exampleMaps() {
  const set = topic('Set owner to: the territory rep');
  const next = topic('If/Then Region = West', [
    topic('Yes', [topic('Rotate owner among West reps')]),
    topic('No', [topic('END')]),
  ]);
  return [
    {
      title: 'Teams',
      rootTopic: topic(
        'Acme',
        [
          topic('Sales', [topic('East'), topic('West')], { branch: 'folded' }),
          topic('Service', [], {
            notes: { plain: { content: 'Started in March\n' } },
            style: { properties: { 'svg:fill': '#FDD834FF' } },
          }),
        ],
        { structureClass: 'org.xmind.ui.logic.right' },
      ),
    },
    {
      title: 'Route new leads',
      rootTopic: topic(
        'Central Topic',
        [
          topic('Type: Contact', [
            topic('Re-enrollment: On', [
              topic('Enrollment Criteria:\n\nForm is submitted', [
                topic('Delay for 7 days', [
                  topic('If/Then Region = East', [topic('Yes', [set]), topic('No', [next])]),
                ]),
              ]),
            ]),
          ]),
        ],
        { structureClass: 'org.xmind.ui.org-chart.down', titleUnedited: true },
      ),
      relationships: [{ id: 'r', end1Id: set.id, end2Id: next.id, title: 'then' }],
    },
  ];
}

export const exampleXmind = () =>
  makeZip({
    'content.json': JSON.stringify(exampleMaps()),
    'metadata.json': '{}',
    'manifest.json': '{"file-entries":{"content.json":{}}}',
  });
