import type { FlowbookFile } from '../format';
import { EMBEDDED_FONT_ID } from '../shared/typefaceFiles';

/**
 * The interactive HTML export: the built viewer page with its script, stylesheet and the
 * snapshot all inlined, so one file opens offline in any browser.
 *
 * The file carries a strict Content-Security-Policy: it may run only its own inline code
 * and show embedded images and fonts, and it cannot connect anywhere. A client's diagram never
 * leaves their computer, even if the file is opened on a network.
 */

export const EXPORT_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data:',
  'font-src data:',
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

export interface ViewerAssets {
  /** The built viewer page (dist/view/index.html). */
  template: string;
  /** Script and stylesheet contents, keyed by the path the page uses for them. */
  files: Record<string, string>;
}

const SCRIPT_TAG = /<script type="module" crossorigin src="([^"]+)"><\/script>/g;
const STYLE_TAG = /<link rel="stylesheet" crossorigin href="([^"]+)">/g;
const CSP_BLOCK = /<!-- flowbook:csp -->[\s\S]*?<!-- \/flowbook:csp -->/;
const DATA_TAG = '<script type="application/json" id="flowbook-data"></script>';

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Make script text safe inside <script>: these sequences would end or confuse the tag. */
function inlineScript(js: string): string {
  return js.replace(/<(\/script|!--|script)/gi, '\\x3C$1');
}

function need(files: Record<string, string>, path: string): string {
  const text = files[path];
  if (text === undefined) throw new Error(`The viewer file ${path} is missing.`);
  return text;
}

export function viewerAssetPaths(template: string): string[] {
  return [...template.matchAll(SCRIPT_TAG), ...template.matchAll(STYLE_TAG)].map((m) => m[1]!);
}

export function assembleHtml(
  { template, files }: ViewerAssets,
  snapshot: FlowbookFile,
  /** The workbook's font, as CSS that holds the font itself (typefaceCss). */
  fontCss = '',
): string {
  if (!CSP_BLOCK.test(template) || !template.includes(DATA_TAG)) {
    throw new Error('The viewer page is not the built one, so it cannot be exported.');
  }
  // JSON may contain "</script>" in a label; < keeps it valid JSON and inert HTML.
  const data = JSON.stringify(snapshot).replace(/</g, '\\u003c');
  const font = fontCss && `\n    <style id="${EMBEDDED_FONT_ID}">${fontCss}</style>`;
  return template
    .replace(
      CSP_BLOCK,
      () => `<meta http-equiv="Content-Security-Policy" content="${EXPORT_CSP}" />${font}`,
    )
    .replace(
      /<title>[\s\S]*?<\/title>/,
      () => `<title>${escapeHtml(snapshot.workbook.title)}</title>`,
    )
    .replace(
      SCRIPT_TAG,
      (_, src: string) => `<script type="module">${inlineScript(need(files, src))}</script>`,
    )
    .replace(
      STYLE_TAG,
      (_, href: string) => `<style>${need(files, href).replace(/<\/style/gi, '<\\/style')}</style>`,
    )
    .replace(DATA_TAG, () => `<script type="application/json" id="flowbook-data">${data}</script>`);
}

/** Fetch the published viewer from this site, to inline it. */
export async function fetchViewerAssets(appBase: string): Promise<ViewerAssets> {
  const base = appBase.replace(/\/?$/, '/');
  const get = async (url: string) => {
    const response = await fetch(url, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`Could not load ${url} (${response.status}).`);
    return response.text();
  };
  const template = await get(`${base}view/index.html`);
  const paths = viewerAssetPaths(template);
  if (!paths.some((p) => p.endsWith('.js'))) {
    throw new Error(
      'HTML export needs the built viewer. It works on the published site, or locally after "npm run build" with "npm run preview".',
    );
  }
  const files: Record<string, string> = {};
  await Promise.all(
    paths.map(async (p) => void (files[p] = await get(new URL(p, location.href).href))),
  );
  return { template, files };
}

/** File name for the export, e.g. "Example Co. workflows - Lead routing.html". */
export function htmlFileName(snapshot: FlowbookFile): string {
  const parts = [snapshot.workbook.title];
  if (snapshot.sheets.length === 1) parts.push(snapshot.sheets[0]!.title);
  const name = parts
    .join(' - ')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `${name || 'Flowbook'}.html`;
}
