import type { BrandThemeData, FlowbookFile, SheetData } from '../format';
import { brandStyle, fontStackOf } from '../shared/brand';
import { typefaceCss, typefaceReady } from '../shared/typefaceFiles';
import { typefaceOf } from '../shared/typefaces';
import { toSvg } from './drawing';
import { drawSheet, type ExportState, type SheetDrawing } from './sheetDrawing';

/**
 * PNG and SVG pictures of one sheet, for slides and documents. Both are drawn from the same
 * shapes as the PDF, with the brand's font and a white background. A font that comes with Flowbook
 * travels inside the SVG.
 */

export type ImageFormat = 'png' | 'svg';

export function exportStyle(theme: BrandThemeData | undefined, fontFamily?: string) {
  return {
    ...brandStyle(theme),
    fontFamily: fontFamily ?? fontStackOf(theme),
  } as React.CSSProperties;
}

export function sheetTitles(file: FlowbookFile): Map<string, string> {
  return new Map(file.sheets.map((s) => [s.id, s.title || 'Untitled sheet']));
}

export async function sheetSvg(
  file: FlowbookFile,
  sheet: SheetData,
  state: ExportState,
  { legend = true }: { legend?: boolean } = {},
): Promise<{ svg: string; drawing: SheetDrawing }> {
  const theme = file.workbook.theme;
  const typeface = typefaceOf(theme);
  await typefaceReady(typeface);
  const drawing = await drawSheet(sheet, {
    state,
    style: exportStyle(theme),
    sheetTitles: sheetTitles(file),
    legend,
  });
  const svg = toSvg(drawing, {
    fontFamily: fontStackOf(theme),
    fontCss: typeface && (await typefaceCss(typeface)),
    background: '#ffffff',
    title: sheet.title,
  });
  return { svg, drawing };
}

/** The most pixels browsers reliably draw in one canvas. */
const MAX_SIDE = 16000;
const MAX_AREA = 120_000_000;

/** Scale for a sharp picture (2× for slides and retina screens), shrunk if it would be huge. */
export function pngScale(width: number, height: number, wanted = 2): number {
  return Math.min(
    wanted,
    MAX_SIDE / Math.max(width, 1),
    MAX_SIDE / Math.max(height, 1),
    Math.sqrt(MAX_AREA / Math.max(width * height, 1)),
  );
}

export async function svgToPng(svg: string, width: number, height: number): Promise<Blob> {
  const scale = pngScale(width, height);
  // A data: URL, not a blob: one, so it also works under the HTML export's security policy.
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser can’t draw the picture.');
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('The picture is too large to draw.'))),
      'image/png',
    ),
  );
}

export async function sheetImage(
  file: FlowbookFile,
  sheet: SheetData,
  state: ExportState,
  format: ImageFormat,
): Promise<Blob> {
  const { svg, drawing } = await sheetSvg(file, sheet, state);
  if (format === 'svg') return new Blob([svg], { type: 'image/svg+xml' });
  return svgToPng(svg, drawing.width, drawing.height);
}

/** Hand a file to the browser's downloads. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A file name such as "Example Co. workflows - Lead routing.png". */
export function exportFileName(parts: string[], extension: string): string {
  const name = parts
    .map((p) => p.trim())
    // "Lead routing - Lead routing" when the sheet is named like the workbook.
    .filter((p, i, all) => p && all.findIndex((q) => q.toLowerCase() === p.toLowerCase()) === i)
    .join(' - ')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `${name || 'Flowbook'}.${extension}`;
}
