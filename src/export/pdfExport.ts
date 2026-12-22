import regularUrl from '@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf?url';
import boldUrl from '@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf?url';
import { jsPDF } from 'jspdf';
import { svg2pdf } from 'svg2pdf.js';
import type { FlowbookFile, PaletteColor, SheetData } from '../format';
import { DEFAULT_PRIMARY, inkOn } from '../shared/brand';
import { legendEntries, showsLegend } from '../shared/legendEntries';
import { webLinkName } from '../shared/webLink';
import { describeStep, stepsWithDetails } from './appendix';
import { itemsIn, toSvg } from './drawing';
import { exportStyle, sheetTitles } from './imageExport';
import { drawSheet, type ExportState, type SheetDrawing } from './sheetDrawing';
import { splitPlan, type Tile } from './tiles';

/**
 * The client PDF: an optional cover and contents page, each sheet on its own page (fitted, or
 * split across pages to keep text readable) with its title, details and color key, and an
 * optional appendix with every step's notes and HubSpot fields, so a printed copy loses
 * nothing. Diagrams are vector drawings, so they stay sharp when zoomed or printed.
 *
 * Text uses Inter, embedded in the file (only the letters used), so the PDF looks the same in
 * Box's preview, on any computer and on paper.
 */

export interface PdfOptions {
  /** One page per sheet, or large sheets split across pages at a readable size. */
  layout: 'fit' | 'split';
  paper: 'letter' | 'a4';
  cover: boolean;
  contents: boolean;
  appendix: boolean;
  state: Exclude<ExportState['kind'], 'collapsed'>;
  /** Shown on the cover, e.g. "v2, for review". */
  versionLabel?: string;
  now?: Date;
}

// Points (1/72 inch). Screen pixels are 1/96 inch, so actual size is 0.75 pt per pixel.
const PAPER = { letter: [612, 792], a4: [595.28, 841.89] } as const;
const MARGIN = 40;
const FOOTER = 22;
const ACTUAL_SIZE = 0.75;
/** Step text in the drawing, in pixels. */
const STEP_TEXT = 15;
/** Step text prints at 8pt or more: a sheet that would need less to fit a page is split. */
const READABLE = 8 / STEP_TEXT;
/** Split sheets may go down to 7pt text, if that saves cutting them both across and down. */
const MIN_SPLIT = 7 / STEP_TEXT;
/** Room for a sheet's title, details and the rule under them, before the header is drawn. */
const HEADER_ESTIMATE = 80;
/** Space between the strips of a wrapped left-to-right flow. */
const STRIP_GAP = 24;

const INK = '#1d2330';
const MUTED = '#667085';
const LINE = '#d9dee7';
const FONT = 'Inter';
/** The same Inter files, loaded into the page so text wraps exactly as it will print. */
const MEASURE_FONT = 'Flowbook PDF';

const statusLabels = {
  live: 'Live',
  draft: 'Draft',
  proposed: 'Proposed',
  deprecated: 'Deprecated',
};
const statusColors = {
  live: ['#e7f6ec', '#1e7a46'],
  draft: ['#f2f4f7', MUTED],
  proposed: ['#eaf1ff', '#2f5bd3'],
  deprecated: ['#fdecec', '#b42318'],
} as const;

// --- Fonts ------------------------------------------------------------------------------------

let fonts: Promise<{ regular: ArrayBuffer; bold: ArrayBuffer }> | null = null;

async function fetchFont(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Couldn’t load the PDF font (${response.status}).`);
  return response.arrayBuffer();
}

function loadFonts() {
  fonts ??= (async () => {
    const [regular, bold] = await Promise.all([fetchFont(regularUrl), fetchFont(boldUrl)]);
    for (const [data, weight] of [
      [regular, '400'],
      [bold, '600'],
    ] as const) {
      const face = new FontFace(MEASURE_FONT, data.slice(0), { weight });
      document.fonts.add(await face.load());
    }
    return { regular, bold };
  })().catch((e: unknown) => {
    fonts = null;
    throw e;
  });
  return fonts;
}

function base64(data: ArrayBuffer): string {
  const bytes = new Uint8Array(data);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

// --- Pictures -----------------------------------------------------------------------------------

interface Picture {
  data: string;
  width: number;
  height: number;
}

/** A logo (PNG, JPEG, SVG…) as a PNG the PDF can hold, or null if it can't be read. */
async function logoPicture(src: string | undefined): Promise<Picture | null> {
  if (!src) return null;
  try {
    const image = new Image();
    image.src = src;
    await image.decode();
    const w = image.naturalWidth || 300;
    const h = image.naturalHeight || 150;
    const scale = Math.min(1, 800 / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { data: canvas.toDataURL('image/png'), width: w, height: h };
  } catch {
    return null;
  }
}

/** How long to draw before letting the page respond, in milliseconds. */
const BREATHER_MS = 50;
let lastBreather = 0;

/**
 * Let clicks and "Saving…" through during a long PDF. A message, not a timer: browsers slow
 * timers right down in a tab left in the background.
 */
async function breathe(): Promise<void> {
  if (performance.now() - lastBreather < BREATHER_MS) return;
  await new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });
  lastBreather = performance.now();
}

function fitBox(p: Picture, maxW: number, maxH: number) {
  const scale = Math.min(maxW / p.width, maxH / p.height);
  return { width: p.width * scale, height: p.height * scale };
}

// --- Palette colors, from the shared stylesheet ---------------------------------------------------

function paletteColor(color: PaletteColor, part: 'fill' | 'line'): string {
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(`--${color}-${part}`)
    .trim();
  return value || (part === 'fill' ? '#f2f4f7' : '#98a2b3');
}

// --- The document -------------------------------------------------------------------------------

class Pdf {
  doc: jsPDF;
  accent: string;
  paper: readonly [number, number];
  y = MARGIN;

  constructor(
    readonly file: FlowbookFile,
    readonly options: PdfOptions,
    font: { regular: ArrayBuffer; bold: ArrayBuffer },
  ) {
    this.paper = PAPER[options.paper];
    this.doc = new jsPDF({
      unit: 'pt',
      format: [...this.paper],
      orientation: 'portrait',
      compress: true,
    });
    const regular = base64(font.regular);
    this.doc.addFileToVFS('Inter-Regular.ttf', regular);
    this.doc.addFileToVFS('Inter-SemiBold.ttf', base64(font.bold));
    // Regular and semibold only: italics (only placeholders use them) print upright.
    this.doc.addFont('Inter-Regular.ttf', FONT, 'normal');
    this.doc.addFont('Inter-SemiBold.ttf', FONT, 'bold');
    this.accent = file.workbook.theme?.primary ?? DEFAULT_PRIMARY;
  }

  get width() {
    return this.doc.internal.pageSize.getWidth();
  }
  get height() {
    return this.doc.internal.pageSize.getHeight();
  }
  get pageNumber() {
    return this.doc.getNumberOfPages();
  }

  /** Start a page. The first page already exists, so it is reused once. */
  private fresh = true;
  newPage(landscape = false) {
    const [w, h] = this.paper;
    if (this.fresh) {
      this.fresh = false;
      if (landscape) {
        this.doc.deletePage(1);
        this.doc.addPage([h, w], 'landscape');
      }
    } else {
      this.doc.addPage(landscape ? [h, w] : [w, h], landscape ? 'landscape' : 'portrait');
    }
    this.y = MARGIN;
  }

  font(size: number, bold = false, color = INK) {
    this.doc.setFont(FONT, bold ? 'bold' : 'normal');
    this.doc.setFontSize(size);
    this.doc.setTextColor(color);
  }

  /** Wrapped text at the current position, moving down; starts a new page when it runs out. */
  paragraph(
    text: string,
    {
      size = 10,
      bold = false,
      color = INK,
      indent = 0,
      width = this.width - 2 * MARGIN - indent,
      gap = 4,
      onNewPage,
    }: {
      size?: number;
      bold?: boolean;
      color?: string;
      indent?: number;
      width?: number;
      gap?: number;
      onNewPage?: () => void;
    } = {},
  ) {
    this.font(size, bold, color);
    const lineHeight = size * 1.35;
    const lines = this.doc.splitTextToSize(text, width) as string[];
    for (const line of lines) {
      if (this.y + lineHeight > this.height - MARGIN - FOOTER) {
        this.newPage();
        onNewPage?.();
        this.font(size, bold, color);
      }
      this.doc.text(line, MARGIN + indent, this.y + size * 0.95);
      this.y += lineHeight;
    }
    this.y += gap;
  }

  rule(y: number) {
    this.doc.setDrawColor(LINE);
    this.doc.setLineWidth(0.75);
    this.doc.line(MARGIN, y, this.width - MARGIN, y);
  }

  accentBar() {
    this.doc.setFillColor(this.accent);
    this.doc.rect(0, 0, this.width, 5, 'F');
  }

  // --- Cover ----------------------------------------------------------------------------------

  async cover() {
    const { workbook } = this.file;
    const theme = workbook.theme;
    this.newPage();
    const brandHeader = theme?.header === 'brand';
    const bandHeight = 150;
    const onBand = brandHeader ? inkOn(this.accent) : INK;
    if (brandHeader) {
      this.doc.setFillColor(this.accent);
      this.doc.rect(0, 0, this.width, bandHeight, 'F');
    } else {
      this.accentBar();
    }

    // Who it's from: their logo, or their name.
    const brandLogo = await logoPicture(theme?.logo);
    if (brandLogo) {
      const box = fitBox(brandLogo, 180, 56);
      this.doc.addImage(brandLogo.data, 'PNG', MARGIN, MARGIN + 8, box.width, box.height);
    } else if (theme?.name) {
      this.font(16, true, onBand);
      this.doc.text(theme.name, MARGIN, MARGIN + 30);
    }

    let y = brandHeader ? bandHeight + 70 : 230;
    const clientLogo = await logoPicture(workbook.clientLogo);
    if (clientLogo) {
      const box = fitBox(clientLogo, 220, 90);
      this.doc.addImage(clientLogo.data, 'PNG', MARGIN, y, box.width, box.height);
      y += box.height + 36;
    }

    this.y = y;
    this.paragraph(workbook.title, { size: 28, bold: true, gap: 6 });
    if (workbook.client) this.paragraph(workbook.client, { size: 15, color: MUTED, gap: 14 });
    if (workbook.description) {
      this.paragraph(workbook.description, {
        size: 11,
        color: MUTED,
        width: Math.min(420, this.width - 2 * MARGIN),
      });
    }

    const date = (this.options.now ?? new Date()).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
    const lines = [
      [this.options.versionLabel?.trim(), date].filter(Boolean).join(' · '),
      theme?.name ? `Prepared by ${theme.name}` : '',
    ].filter(Boolean);
    this.font(10, false, MUTED);
    lines.forEach((line, i) =>
      this.doc.text(line, MARGIN, this.height - MARGIN - (lines.length - 1 - i) * 15),
    );
  }

  // --- Contents -------------------------------------------------------------------------------

  /** Leave room for the contents; it is filled in once page numbers are known. */
  reserveContents(entries: number): number[] {
    const perPage = Math.floor((this.paper[1] - 2 * MARGIN - FOOTER - 60) / 24);
    const pages: number[] = [];
    for (let i = 0; i < Math.max(1, Math.ceil(entries / perPage)); i++) {
      this.newPage();
      pages.push(this.pageNumber);
    }
    return pages;
  }

  fillContents(pages: number[], entries: { title: string; note?: string; page: number }[]) {
    let index = 0;
    for (const [i, page] of pages.entries()) {
      this.doc.setPage(page);
      this.accentBar();
      let y = MARGIN;
      if (i === 0) {
        this.font(20, true);
        this.doc.text('Contents', MARGIN, y + 20);
        y += 50;
      }
      while (index < entries.length && y + 24 <= this.height - MARGIN - FOOTER) {
        const entry = entries[index++]!;
        this.font(11.5, false);
        const title = this.doc.splitTextToSize(entry.title, this.width - 2 * MARGIN - 140)[0];
        this.doc.text(title, MARGIN, y + 12);
        if (entry.note) {
          const at = MARGIN + this.doc.getTextWidth(title) + 8;
          this.font(9, false, MUTED);
          this.doc.text(entry.note, at, y + 12);
        }
        this.font(11.5, false, MUTED);
        this.doc.text(String(entry.page), this.width - MARGIN, y + 12, { align: 'right' });
        this.doc.link(MARGIN, y, this.width - 2 * MARGIN, 18, { pageNumber: entry.page });
        this.doc.setDrawColor(LINE);
        this.doc.setLineWidth(0.5);
        this.doc.line(MARGIN, y + 19, this.width - MARGIN, y + 19);
        y += 24;
      }
    }
  }

  // --- Sheets ---------------------------------------------------------------------------------

  /** Title, status, owner and summary at the top of a sheet's page; returns where it ends. */
  sheetHeader(sheet: SheetData, part?: { index: number; count: number }): number {
    this.accentBar();
    const legend = !part && showsLegend(sheet) ? legendEntries(sheet) : [];
    const legendWidth = legend.length ? this.legendWidth(legend) : 0;
    const textWidth = this.width - 2 * MARGIN - (legendWidth ? legendWidth + 24 : 0);

    this.y = MARGIN - 6;
    const title = sheet.title || 'Untitled sheet';
    this.paragraph(part ? `${title} (continued)` : title, {
      size: 16,
      bold: true,
      width: textWidth,
      gap: 2,
    });
    const { status, owner, lastReviewed, sourceUrl, summary } = sheet.metadata;
    const meta: string[] = [];
    if (part) meta.push(`Part ${part.index} of ${part.count}`);
    else {
      if (owner) meta.push(`Owner: ${owner}`);
      if (lastReviewed) meta.push(`Reviewed ${lastReviewed}`);
    }
    let x = MARGIN;
    const metaY = this.y;
    if (status && !part) {
      const [fill, ink] = statusColors[status];
      this.font(8, true, ink);
      const w = this.doc.getTextWidth(statusLabels[status]) + 12;
      this.doc.setFillColor(fill);
      this.doc.roundedRect(x, metaY, w, 13, 6.5, 6.5, 'F');
      this.doc.text(statusLabels[status], x + 6, metaY + 9.3);
      x += w + 8;
    }
    if (meta.length) {
      this.font(9, false, MUTED);
      this.doc.text(meta.join('  ·  '), x, metaY + 9.5);
      x += this.doc.getTextWidth(meta.join('  ·  ')) + 8;
    }
    if (sourceUrl && !part) {
      this.font(9, false, this.accent);
      this.doc.textWithLink('Source', x, metaY + 9.5, { url: sourceUrl });
    }
    if (status || meta.length || (sourceUrl && !part)) this.y = metaY + 19;
    if (summary && !part) this.paragraph(summary, { size: 9.5, color: MUTED, width: textWidth });

    let bottom = this.y;
    if (legend.length) bottom = Math.max(bottom, this.legend(legend, legendWidth));
    bottom += 6;
    this.rule(bottom);
    return bottom + 14;
  }

  private legendWidth(entries: ReturnType<typeof legendEntries>): number {
    this.font(8.5);
    return Math.min(220, Math.max(...entries.map((e) => this.doc.getTextWidth(e.label))) + 32);
  }

  /** The color key, in the top right corner; returns where it ends. */
  private legend(entries: ReturnType<typeof legendEntries>, width: number): number {
    const x = this.width - MARGIN - width;
    const top = MARGIN - 6;
    const height = entries.length * 14 + 10;
    this.doc.setDrawColor(LINE);
    this.doc.setLineWidth(0.75);
    this.doc.roundedRect(x, top, width, height, 4, 4, 'S');
    entries.forEach((entry, i) => {
      const y = top + 6 + i * 14;
      this.doc.setFillColor(paletteColor(entry.color, 'fill'));
      this.doc.setDrawColor(paletteColor(entry.color, 'line'));
      this.doc.setLineWidth(1);
      this.doc.roundedRect(x + 8, y + 1.5, 9, 9, 2, 2, 'FD');
      this.font(8.5);
      const label = this.doc.splitTextToSize(entry.label, width - 32)[0];
      this.doc.text(label, x + 24, y + 9);
    });
    return top + height;
  }

  /** A sheet's pages; returns the page it starts on. */
  async sheet(sheet: SheetData, drawing: SheetDrawing, svg: string): Promise<number> {
    // The orientation that shows the drawing largest, or that needs fewer pages when split.
    const estimate = (landscape: boolean) => {
      const [w, h] = landscape ? [this.paper[1], this.paper[0]] : this.paper;
      return { width: w - 2 * MARGIN, height: h - 2 * MARGIN - FOOTER - HEADER_ESTIMATE };
    };
    const fitIn = (a: { width: number; height: number }) =>
      Math.min(a.width / drawing.width, a.height / drawing.height, ACTUAL_SIZE);
    const split =
      this.options.layout === 'split' &&
      Math.max(fitIn(estimate(true)), fitIn(estimate(false))) < READABLE;
    const planIn = (a: { width: number; height: number }) =>
      splitPlan(drawing, a, READABLE, MIN_SPLIT);
    // A sheet cut both across and down is worth an extra page to avoid.
    const cost = (a: { width: number; height: number }) => {
      const plan = planIn(a);
      return plan.pages.length + (plan.grid ? 1.5 : 0);
    };
    const landscape = split
      ? cost(estimate(true)) < cost(estimate(false))
      : fitIn(estimate(true)) > fitIn(estimate(false));
    this.newPage(landscape);
    const first = this.pageNumber;
    const top = this.sheetHeader(sheet);
    const area = {
      x: MARGIN,
      y: top,
      width: this.width - 2 * MARGIN,
      height: this.height - MARGIN - FOOTER - top,
    };
    const fit = Math.min(area.width / drawing.width, area.height / drawing.height, ACTUAL_SIZE);
    const element = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;

    if (!split || fit >= READABLE) {
      const width = drawing.width * fit;
      await this.drawSvg(
        element,
        area.x + (area.width - width) / 2,
        area.y,
        width,
        drawing.height * fit,
      );
      return first;
    }

    // Split: the drawing at a readable size, cut into page-sized pieces, row by row. A piece
    // grown to hold its steps whole is drawn a little smaller to fit.
    const { pages, scale: planned } = planIn(area);
    for (const [i, page] of pages.entries()) {
      if (i > 0) {
        this.newPage(landscape);
        this.sheetHeader(sheet, { index: i + 1, count: pages.length });
      } else if (pages.length > 1) {
        this.font(8.5, false, MUTED);
        this.doc.text(`Part 1 of ${pages.length}`, this.width - MARGIN, top - 4, {
          align: 'right',
        });
      }
      let y = area.y;
      for (const [j, piece] of page.entries()) {
        if (j > 0) {
          // A long left-to-right flow wraps like lines of text, with a rule between lines.
          y += STRIP_GAP / 2;
          this.doc.setDrawColor(LINE);
          this.doc.setLineWidth(0.5);
          this.doc.setLineDashPattern([3, 3], 0);
          this.doc.line(area.x, y, area.x + area.width, y);
          this.doc.setLineDashPattern([], 0);
          y += STRIP_GAP / 2;
        }
        const { extent } = piece;
        const scale = Math.min(
          planned,
          area.width / extent.width,
          (area.y + area.height - y) / extent.height,
        );
        await this.drawPiece(drawing, piece, area.x, y, scale);
        y += extent.height * scale;
      }
    }
    return first;
  }

  /** One piece of a split drawing: its own steps whole, connectors cut at its edge. */
  private async drawPiece(drawing: SheetDrawing, piece: Tile, x: number, y: number, scale: number) {
    await breathe();
    const { extent } = piece;
    const part = { ...drawing, items: itemsIn(drawing.items, new Set(piece.owned), extent) };
    const svg = toSvg(part, { fontFamily: FONT, boldAt: 550 });
    this.doc.saveGraphicsState();
    this.doc.rect(x, y, extent.width * scale, extent.height * scale, null);
    this.doc.clip();
    this.doc.discardPath();
    await this.drawSvg(
      new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement,
      x - extent.x * scale,
      y - extent.y * scale,
      drawing.width * scale,
      drawing.height * scale,
    );
    this.doc.restoreGraphicsState();
  }

  private async drawSvg(element: Element, x: number, y: number, width: number, height: number) {
    // svg2pdf reads styles from the page, so the drawing is attached while it is copied.
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-100000px;top:0;visibility:hidden';
    host.appendChild(element);
    document.body.appendChild(host);
    try {
      await svg2pdf(element, this.doc, { x, y, width, height });
    } finally {
      host.remove();
    }
  }

  // --- Appendix -------------------------------------------------------------------------------

  appendix(sheets: SheetData[]): number | null {
    const titles = sheetTitles(this.file);
    const sections = sheets
      .map((sheet) => ({ sheet, steps: stepsWithDetails(sheet) }))
      .filter((s) => s.steps.length);
    if (sections.length === 0) return null;
    this.newPage();
    const first = this.pageNumber;
    const top = () => this.accentBar();
    top();
    this.paragraph('Step details', { size: 20, bold: true, gap: 4 });
    this.paragraph('Notes, HubSpot settings and links for each step, in the order they appear.', {
      size: 10,
      color: MUTED,
      gap: 14,
    });
    for (const { sheet, steps } of sections) {
      if (this.y + 60 > this.height - MARGIN - FOOTER) {
        this.newPage();
        top();
      }
      this.paragraph(sheet.title || 'Untitled sheet', {
        size: 14,
        bold: true,
        gap: 8,
        onNewPage: top,
      });
      for (const node of steps) {
        if (this.y + 40 > this.height - MARGIN - FOOTER) {
          this.newPage();
          top();
        }
        this.paragraph(node.label || 'Untitled', {
          size: 10.5,
          bold: true,
          gap: 1,
          onNewPage: top,
        });
        this.paragraph(describeStep(node, titles).join('  ·  '), {
          size: 9,
          color: MUTED,
          gap: 2,
          onNewPage: top,
        });
        if (node.url) {
          this.font(9, false, this.accent);
          this.doc.textWithLink(`Open in ${webLinkName(node.url)}`, MARGIN, this.y + 9, {
            url: node.url,
          });
          this.y += 14;
        }
        if (node.openQuestion) {
          this.paragraph(`Open question: ${node.openQuestion}`, {
            size: 9.5,
            color: '#b0500a',
            gap: 1,
            onNewPage: top,
          });
        }
        if (node.details) {
          this.paragraph(node.details, { size: 9.5, color: '#344054', gap: 1, onNewPage: top });
        }
        this.y += 10;
      }
      this.y += 8;
    }
    return first;
  }

  // --- Footers ----------------------------------------------------------------------------------

  footers(skipFirst: boolean) {
    const total = this.doc.getNumberOfPages();
    const { title, client } = this.file.workbook;
    const left = [title, client].filter(Boolean).join(' · ');
    for (let page = skipFirst ? 2 : 1; page <= total; page++) {
      this.doc.setPage(page);
      this.font(8, false, MUTED);
      const y = this.height - MARGIN + 6;
      this.doc.text(this.doc.splitTextToSize(left, this.width / 2)[0], MARGIN, y);
      this.doc.text(`Page ${page} of ${total}`, this.width - MARGIN, y, { align: 'right' });
    }
  }
}

/** Build the PDF. `file` holds only the sheets to include (a deliverable snapshot). */
export async function makePdf(file: FlowbookFile, options: PdfOptions): Promise<Blob> {
  const font = await loadFonts();
  const pdf = new Pdf(file, options, font);
  const { doc } = pdf;
  const { workbook } = file;
  doc.setProperties({
    title: workbook.title,
    subject: workbook.client ? `For ${workbook.client}` : '',
    author: workbook.theme?.name ?? '',
    creator: 'Flowbook',
  });
  doc.setLanguage('en-US');

  // Draw every sheet first, with the PDF's font, so page layout knows their sizes.
  const style = exportStyle(workbook.theme, `'${MEASURE_FONT}'`);
  const titles = sheetTitles(file);
  const drawn: { sheet: SheetData; drawing: SheetDrawing; svg: string }[] = [];
  for (const sheet of file.sheets) {
    const drawing = await drawSheet(sheet, {
      state: { kind: options.state },
      style,
      sheetTitles: titles,
      legend: false,
      margin: 4,
    });
    drawn.push({ sheet, drawing, svg: toSvg(drawing, { fontFamily: FONT, boldAt: 550 }) });
  }

  if (options.cover) await pdf.cover();
  const contentsPages =
    options.contents && file.sheets.length > 1 ? pdf.reserveContents(file.sheets.length + 1) : [];

  const starts: number[] = [];
  for (const { sheet, drawing, svg } of drawn) starts.push(await pdf.sheet(sheet, drawing, svg));
  const appendixPage = options.appendix ? pdf.appendix(file.sheets) : null;

  if (contentsPages.length) {
    pdf.fillContents(contentsPages, [
      ...file.sheets.map((sheet, i) => ({
        title: sheet.title || 'Untitled sheet',
        note: sheet.metadata.status ? statusLabels[sheet.metadata.status] : undefined,
        page: starts[i]!,
      })),
      ...(appendixPage ? [{ title: 'Step details', page: appendixPage }] : []),
    ]);
  }

  if (contentsPages.length) doc.outline.add(null, 'Contents', { pageNumber: contentsPages[0]! });
  file.sheets.forEach((sheet, i) =>
    doc.outline.add(null, sheet.title || 'Untitled sheet', { pageNumber: starts[i]! }),
  );
  if (appendixPage) doc.outline.add(null, 'Step details', { pageNumber: appendixPage });

  pdf.footers(options.cover);
  return doc.output('blob');
}
