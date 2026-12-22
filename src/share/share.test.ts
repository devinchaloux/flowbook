import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSheet, parseFlowbook, serializeFlowbook, type SheetData } from '../format';
import { connect, makeNode } from '../model/graph';
import {
  allCollapsible,
  computeVisibility,
  defaultCollapsed,
  levelsOf,
  reveal,
  routeTo,
  searchSheet,
  startsOf,
} from '../model/visibility';
import { makeDeliverable } from './deliverable';
import { assembleHtml, EXPORT_CSP, htmlFileName, viewerAssetPaths } from './htmlExport';
import { decodeFragment, encodeFragment, viewerUrl } from './link';

const sample = parseFlowbook(
  readFileSync(new URL('../../samples/example.flowbook', import.meta.url), 'utf8'),
);

/**
 * Build a sheet from "a>b" pairs. Steps are named by their letter.
 *
 *        a
 *      /   \
 *     b     c
 *      \   / \
 *        d    e
 *        |
 *        f
 */
function graph(spec: string, extra: (sheet: SheetData) => void = () => {}) {
  const sheet = createSheet('Test');
  const ids = new Map<string, string>();
  const id = (name: string) => {
    if (!ids.has(name)) {
      const node = makeNode('process', name, { x: 0, y: ids.size * 10 });
      sheet.nodes.push(node);
      ids.set(name, node.id);
    }
    return ids.get(name)!;
  };
  for (const pair of spec.split(' ')) {
    const [from, to] = pair.split('>') as [string, string];
    connect(sheet, id(from), id(to));
  }
  extra(sheet);
  const names = new Map([...ids].map(([k, v]) => [v, k]));
  const named = (set: Iterable<string>) => [...set].map((x) => names.get(x)).sort();
  return { sheet, id, named };
}

const merging = 'a>b a>c b>d c>d c>e d>f';

describe('expand and collapse', () => {
  it('shows everything when nothing is collapsed', () => {
    const { sheet, named } = graph(merging);
    expect(named(computeVisibility(sheet, new Set()).visible)).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
      'f',
    ]);
  });

  it('hides only what is reachable solely through a collapsed step', () => {
    const { sheet, id, named } = graph(merging);
    // d is also reachable through c, so collapsing b hides nothing.
    let v = computeVisibility(sheet, new Set([id('b')]));
    expect(named(v.visible)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(v.hiddenBy.get(id('b'))).toBe(0);
    // Collapsing c hides only e; d (and f) stay because b still leads there.
    v = computeVisibility(sheet, new Set([id('c')]));
    expect(named(v.visible)).toEqual(['a', 'b', 'c', 'd', 'f']);
    expect(v.hiddenBy.get(id('c'))).toBe(1);
    // Both collapsed: d and f have no open route left.
    v = computeVisibility(sheet, new Set([id('b'), id('c')]));
    expect(named(v.visible)).toEqual(['a', 'b', 'c']);
    expect(v.hiddenBy.get(id('c'))).toBe(3); // the badge counts what opening it shows: e, d, f
    expect(computeVisibility(sheet, new Set([id('a')])).hiddenBy.get(id('a'))).toBe(5);
  });

  it('handles loops and steps nothing points to', () => {
    const { sheet, id, named } = graph('a>b b>c c>a x>y');
    expect(named(startsOf(sheet))).toEqual(['a', 'x']);
    expect(named(computeVisibility(sheet, new Set([id('b')])).visible)).toEqual([
      'a',
      'b',
      'x',
      'y',
    ]);
  });

  it('starts collapsed where the author asked', () => {
    const { sheet, id, named } = graph(merging, (s) => {
      s.collapseBelowLevel = 2;
    });
    expect(levelsOf(sheet).get(id('d'))).toBe(3);
    expect(named(defaultCollapsed(sheet))).toEqual(['b', 'c']); // d is level 3
    sheet.collapseBelowLevel = undefined;
    sheet.nodes.find((n) => n.id === id('c'))!.defaultCollapsed = true;
    sheet.nodes.find((n) => n.id === id('e'))!.defaultCollapsed = true; // no children: ignored
    expect(named(defaultCollapsed(sheet))).toEqual(['c']);
    expect(named(allCollapsible(sheet))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('reveals a hidden step by opening the fewest branches', () => {
    const { sheet, id, named } = graph(merging);
    const collapsed = new Set([id('a'), id('b'), id('c'), id('d')]);
    const opened = reveal(sheet, collapsed, id('e'));
    expect(named(opened)).toEqual(['b', 'd']);
    expect(computeVisibility(sheet, opened).visible.has(id('e'))).toBe(true);
    // f needs a, one of b or c, and d.
    const toF = reveal(sheet, collapsed, id('f'));
    expect(computeVisibility(sheet, toF).visible.has(id('f'))).toBe(true);
    expect(toF.size).toBe(1);
  });

  it('highlights every route from the start to a step', () => {
    const { sheet, id, named } = graph(merging);
    const route = routeTo(sheet, id('f'));
    expect(named(route.nodes)).toEqual(['a', 'b', 'c', 'd', 'f']);
    expect(route.edges.size).toBe(5); // all but c>e
  });

  it('searches labels, notes and HubSpot fields', () => {
    const { sheet, id, named } = graph(merging, (s) => {
      s.nodes[4]!.details = 'Owner gets an email';
      s.nodes[5]!.hubspot = { property: 'hubspot_owner_id' };
    });
    expect(named(searchSheet(sheet, 'OWNER'))).toEqual(['e', 'f']);
    expect(searchSheet(sheet, '  ')).toEqual([]);
    expect(id('a')).toBeTruthy();
  });
});

describe('sharing', () => {
  const [routing, nurture] = sample.sheets as [SheetData, SheetData];

  it('keeps only the chosen sheets and removes links to the others', () => {
    const one = makeDeliverable(sample, [routing.id], { includeLogos: true });
    expect(one.sheets.map((s) => s.title)).toEqual(['Inbound lead routing']);
    expect(one.sheets[0]!.nodes.some((n) => n.linkToSheetId)).toBe(false);
    expect(one.exportedAt).toBeTruthy();

    const both = makeDeliverable(sample, [nurture.id, routing.id], { includeLogos: true });
    expect(both.sheets.map((s) => s.id)).toEqual([routing.id, nurture.id]); // workbook order
    expect(both.sheets[0]!.nodes.some((n) => n.linkToSheetId === nurture.id)).toBe(true);
    expect(() => makeDeliverable(sample, [], { includeLogos: true })).toThrow(/at least one/);
  });

  it('leaves out fields it does not know, which could be internal', () => {
    const newer = JSON.parse(serializeFlowbook(sample));
    newer.sheets[0].nodes[0].teamOnly = 'private';
    const file = parseFlowbook(JSON.stringify(newer));
    expect(JSON.stringify(file)).toContain('teamOnly');
    const copy = makeDeliverable(file, [routing.id], { includeLogos: true });
    expect(JSON.stringify(copy)).not.toContain('teamOnly');
  });

  it('can leave logos out', () => {
    const withLogo = structuredClone(sample);
    withLogo.workbook.clientLogo = 'data:image/png;base64,AAAA';
    withLogo.workbook.theme = {
      name: 'Studio',
      logo: 'data:image/png;base64,BBBB',
      primary: '#123456',
      header: 'brand',
      font: 'serif',
    };
    const out = makeDeliverable(withLogo, [routing.id], { includeLogos: false });
    expect(out.workbook.clientLogo).toBeUndefined();
    expect(out.workbook.theme?.logo).toBeUndefined();
    expect(out.workbook.theme?.primary).toBe('#123456');
  });

  it('round-trips through a link, compressed', async () => {
    const snapshot = makeDeliverable(sample, [routing.id, nurture.id], { includeLogos: true });
    const fragment = await encodeFragment(snapshot);
    expect(fragment).toMatch(/^d=[A-Za-z0-9_-]+$/);
    expect(fragment.length).toBeLessThan(JSON.stringify(snapshot).length);
    expect(await decodeFragment('#' + fragment)).toEqual(snapshot);
    expect(viewerUrl('https://example.github.io/flowbook', fragment)).toBe(
      `https://example.github.io/flowbook/view/#${fragment}`,
    );
  });

  it('explains damaged links', async () => {
    await expect(decodeFragment('#x=1')).rejects.toThrow(/no diagram/);
    const fragment = await encodeFragment(sample);
    await expect(decodeFragment(fragment.slice(0, fragment.length / 2))).rejects.toThrow(
      /incomplete or damaged/,
    );
  });
});

describe('HTML export', () => {
  const template = `<!doctype html><html><head>
    <!-- flowbook:csp --><meta http-equiv="Content-Security-Policy" content="default-src 'self'" /><!-- /flowbook:csp -->
    <title>Flowbook viewer</title>
    <script type="module" crossorigin src="/flowbook/view/assets/index-1.js"></script>
    <link rel="stylesheet" crossorigin href="/flowbook/view/assets/style-1.css">
  </head><body><div id="root"></div>
    <script type="application/json" id="flowbook-data"></script>
  </body></html>`;
  const files = {
    '/flowbook/view/assets/index-1.js': 'const tag = "</script><!-- x"; run(tag);',
    '/flowbook/view/assets/style-1.css': '.a { color: red }',
  };

  it('inlines the viewer and the snapshot into one file that cannot connect anywhere', () => {
    const snapshot = structuredClone(sample);
    snapshot.workbook.title = 'Acme <Ops> & "Co"';
    snapshot.sheets[0]!.nodes[0]!.label = 'Ends with </script><script>alert(1)</script>';
    expect(viewerAssetPaths(template)).toEqual(Object.keys(files));

    const html = assembleHtml({ template, files }, snapshot);
    expect(html).toContain(`content="${EXPORT_CSP}"`);
    expect(html).not.toContain("default-src 'self'");
    expect(html).not.toMatch(/src="|href="\/flowbook/);
    expect(html).toContain('<title>Acme &#60;Ops&#62; &#38; &#34;Co&#34;</title>');
    expect(html).toContain('<style>.a { color: red }</style>');
    // Two script elements, the viewer and the data: a label cannot smuggle in a third.
    expect(html.match(/<script/g)).toHaveLength(2);
    expect(html).toContain('"\\x3C/script>\\x3C!-- x"');

    const data = html.match(
      /<script type="application\/json" id="flowbook-data">([\s\S]*?)<\/script>/,
    )![1]!;
    expect(JSON.parse(data)).toEqual(snapshot);
  });

  it('refuses a viewer page that was not built', () => {
    expect(() => assembleHtml({ template: '<html></html>', files: {} }, sample)).toThrow(
      /not the built one/,
    );
  });

  it('names the file after the workbook, and the sheet when there is one', () => {
    expect(htmlFileName(sample)).toBe('Example Co. RevOps workflows.html');
    const one = makeDeliverable(sample, [sample.sheets[1]!.id], { includeLogos: true });
    expect(htmlFileName(one)).toBe('Example Co. RevOps workflows - SMB nurture.html');
  });
});
