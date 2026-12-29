import { jsPDF } from 'jspdf';
import { svg2pdf } from 'svg2pdf.js';
import type { FlowbookFile, PaletteColor, SheetData } from '../format';
import { DEFAULT_PRIMARY, inkOn } from '../shared/brand';
import { isContainer } from '../model/containers';
import { startsOf } from '../model/visibility';
import { legendEntries, showsLegend } from '../shared/legendEntries';
import { base64, loadTypeface, type FontFiles } from '../shared/typefaceFiles';
import { typefaceOf, typefaces, type TypefaceId } from '../shared/typefaces';
import { webLinkName } from '../shared/webLink';
import { stepNumbers } from '../model/stepNumbers';
import { describeStep, stepsWithDetails } from './appendix';
import { itemsIn, toSvg, type Drawing } from './drawing';
import { fontRuns, type FontRun } from './fontRuns';
import { exportStyle, sheetTitles } from './imageExport';
import { drawSheet, type ExportState, type SheetDrawing } from './sheetDrawing';
import { sectionSheet, Splitter, type Section } from './sections';
import { splitPlan, type Tile } from './tiles';

/**
 * The client PDF: an optional cover and contents page, each sheet on its own page (fitted, or
 * split across pages to keep text readable) with its title, details and color key, and an
 * optional appendix with every step's notes and HubSpot fields, so a printed copy loses
 * nothing. Diagrams are vector drawings, so they stay sharp when zoomed or printed.
 *
 * Text uses the brand's typeface, or Inter for brands that use a font on the reader's computer,
 * embedded in the file (only the letters used), so the PDF looks the same in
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
/** Sections of a flow are drawn up to this size (9pt text), so pages don't jump in size. */
const SECTION_SIZE = 9 / STEP_TEXT;
/** The title and rule at the top of a page that continues a sheet. */
const PART_HEADER = 60;
/** A section that would print smaller than this (7.5pt text) is split again. */
const SPLIT_SECTION = 7.5 / STEP_TEXT;
/** One step with very many branches can't be split: it may print this small (5pt text). */
const SMALLEST_SECTION = 5 / STEP_TEXT;
/** Space between sections that share a page. */
const SECTION_GAP = 28;
/** Space between the strips of a wrapped left-to-right flow. */
const STRIP_GAP = 24;

const INK = '#1d2330';
const MUTED = '#667085';
const LINE = '#d9dee7';
/** Used when the brand has no typeface, and for characters its typeface lacks, such as arrows. */
const BACKUP: TypefaceId = 'inter';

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

/** One section of a large flow, and where it is printed. */
interface SectionPage {
  section: Section;
  drawing: SheetDrawing;
  page: number;
  scale: number;
  landscape: boolean;
}

// --- The document -------------------------------------------------------------------------------

class Pdf {
  doc: jsPDF;
  accent: string;
  paper: readonly [number, number];
  y = MARGIN;
  private bold = false;
  private inMain: (code: number) => boolean;
  private inBackup: (code: number) => boolean;

  constructor(
    readonly file: FlowbookFile,
    readonly options: PdfOptions,
    readonly typeface: TypefaceId,
    fonts: ReadonlyMap<TypefaceId, FontFiles>,
  ) {
    this.paper = PAPER[options.paper];
    this.doc = new jsPDF({
      unit: 'pt',
      format: [...this.paper],
      orientation: 'portrait',
      compress: true,
    });
    // Regular and semibold only: italics (only placeholders use them) print upright.
    for (const [id, { regular, bold }] of fonts) {
      const { family } = typefaces[id];
      this.doc.addFileToVFS(`${id}-Regular.ttf`, base64(regular));
      this.doc.addFileToVFS(`${id}-SemiBold.ttf`, base64(bold));
      this.doc.addFont(`${id}-Regular.ttf`, family, 'normal');
      this.doc.addFont(`${id}-SemiBold.ttf`, family, 'bold');
    }
    this.inMain = this.glyphsOf(typeface);
    this.inBackup = this.glyphsOf(BACKUP);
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
    this.bold = bold;
    this.useFont(this.typeface);
    this.doc.setFontSize(size);
    this.doc.setTextColor(color);
  }

  private useFont(id: TypefaceId) {
    this.doc.setFont(typefaces[id].family, this.bold ? 'bold' : 'normal');
  }

  /** Which characters a font has, read from the font file. */
  private glyphsOf(id: TypefaceId): (code: number) => boolean {
    // jsPDF's types leave out getFont's arguments and what it reads from a font file.
    const getFont = this.doc.getFont.bind(this.doc) as unknown as (
      family: string,
      style: string,
    ) => { metadata: { cmap: { unicode: { codeMap: Record<number, number> } } } };
    const { metadata } = getFont(typefaces[id].family, 'normal');
    const { codeMap } = metadata.cmap.unicode;
    return (code) => !!codeMap[code];
  }

  runs = (text: string): FontRun[] => fontRuns(text, this.inMain, this.inBackup);

  /** One line of text, with any characters the font lacks in the backup font. */
  text(text: string, x: number, y: number, { align }: { align?: 'right' } = {}) {
    const runs = this.runs(text);
    if (!runs.some((r) => r.backup)) {
      this.doc.text(text, x, y, { align });
      return;
    }
    let at = align === 'right' ? x - this.textWidth(text) : x;
    for (const run of runs) {
      this.useFont(run.backup ? BACKUP : this.typeface);
      this.doc.text(run.text, at, y);
      at += this.doc.getTextWidth(run.text);
    }
    this.useFont(this.typeface);
  }

  textWidth(text: string): number {
    let width = 0;
    for (const run of this.runs(text)) {
      this.useFont(run.backup ? BACKUP : this.typeface);
      width += this.doc.getTextWidth(run.text);
    }
    this.useFont(this.typeface);
    return width;
  }

  /** Text broken into lines that fit the width. */
  wrap(text: string, width: number): string[] {
    if (!this.runs(text).some((r) => r.backup))
      return this.doc.splitTextToSize(text, width) as string[];
    const lines: string[] = [];
    for (const paragraph of text.split(/\r?\n/)) {
      let line = '';
      for (const word of paragraph.split(' ')) {
        const longer = line ? `${line} ${word}` : word;
        if (this.textWidth(longer) <= width) {
          line = longer;
          continue;
        }
        if (line) lines.push(line);
        line = '';
        // A word wider than the line is broken where it runs out of room.
        for (const char of word) {
          if (line && this.textWidth(line + char) > width) {
            lines.push(line);
            line = '';
          }
          line += char;
        }
      }
      lines.push(line);
    }
    return lines;
  }

  /** A drawing as SVG, in the document's fonts. */
  svg(drawing: Drawing): string {
    return toSvg(drawing, {
      fontFamily: typefaces[this.typeface].family,
      boldAt: 550,
      backup: { fontFamily: typefaces[BACKUP].family, runs: this.runs },
    });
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
    const lines = this.wrap(text, width);
    for (const line of lines) {
      if (this.y + lineHeight > this.height - MARGIN - FOOTER) {
        this.newPage();
        onNewPage?.();
        this.font(size, bold, color);
      }
      this.text(line, MARGIN + indent, this.y + size * 0.95);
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
      this.text(theme.name, MARGIN, MARGIN + 30);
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
      this.text(line, MARGIN, this.height - MARGIN - (lines.length - 1 - i) * 15),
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
        this.text('Contents', MARGIN, y + 20);
        y += 50;
      }
      while (index < entries.length && y + 24 <= this.height - MARGIN - FOOTER) {
        const entry = entries[index++]!;
        this.font(11.5, false);
        const title = this.wrap(entry.title, this.width - 2 * MARGIN - 140)[0]!;
        this.text(title, MARGIN, y + 12);
        if (entry.note) {
          const at = MARGIN + this.textWidth(title) + 8;
          this.font(9, false, MUTED);
          this.text(entry.note, at, y + 12);
        }
        this.font(11.5, false, MUTED);
        this.text(String(entry.page), this.width - MARGIN, y + 12, { align: 'right' });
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
      const w = this.textWidth(statusLabels[status]) + 12;
      this.doc.setFillColor(fill);
      this.doc.roundedRect(x, metaY, w, 13, 6.5, 6.5, 'F');
      this.text(statusLabels[status], x + 6, metaY + 9.3);
      x += w + 8;
    }
    if (meta.length) {
      this.font(9, false, MUTED);
      this.text(meta.join('  ·  '), x, metaY + 9.5);
      x += this.textWidth(meta.join('  ·  ')) + 8;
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
    return Math.min(220, Math.max(...entries.map((e) => this.textWidth(e.label))) + 32);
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
      const label = this.wrap(entry.label, width - 32)[0]!;
      this.text(label, x + 24, y + 9);
    });
    return top + height;
  }

  /** A sheet's pages; returns the page it starts on. */
  async sheet(
    sheet: SheetData,
    drawing: SheetDrawing,
    svg: string,
    draw: (part: SheetData) => Promise<SheetDrawing>,
  ): Promise<number> {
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
    // Cut only between one row and the next, a flow still reads from page to page. Cut across
    // its branches, a page can show steps without the question that leads to them.
    const down = sheet.layoutDirection !== 'right';
    const pieces = split ? planIn(estimate(landscape)).pages.flat() : [];
    if (new Set(pieces.map((p) => (down ? p.x : p.y))).size > 1) {
      const pages = await this.sections(sheet, drawing, draw);
      if (pages) return this.sectionPages(sheet, drawing, svg, pages);
    }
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
        this.text(`Part 1 of ${pages.length}`, this.width - MARGIN, top - 4, {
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

  /** Room for a drawing on a page of its own, under the sheet's title. */
  private areaIn(landscape: boolean, header: number) {
    const [w, h] = landscape ? [this.paper[1], this.paper[0]] : this.paper;
    return { width: w - 2 * MARGIN, height: h - 2 * MARGIN - FOOTER - header };
  }

  /**
   * A large flow as sections that each fit a page at a readable size, or null if it can't be
   * split at its branches. Steps in groups and lanes stay together with them, so those sheets
   * are cut at the paper's edge.
   */
  private async sections(
    sheet: SheetData,
    drawing: SheetDrawing,
    draw: (part: SheetData) => Promise<SheetDrawing>,
  ): Promise<SectionPage[] | null> {
    const everyStep = drawing.order.length === sheet.nodes.length;
    if (sheet.layoutMode !== 'tidy' || !everyStep || sheet.nodes.some(isContainer)) return null;
    const down = sheet.layoutDirection !== 'right';
    const before = this.pageNumber + (this.fresh ? 0 : 1); // the overview's page

    /** Upright pages, except for a section that only reads well on its side. */
    const sizeOn = (d: SheetDrawing, landscape: boolean) => {
      const room = this.areaIn(landscape, PART_HEADER);
      return Math.min(room.width / d.width, room.height / d.height, SECTION_SIZE);
    };
    const fit = (d: SheetDrawing) => {
      const upright = sizeOn(d, false);
      const landscape = upright < READABLE && sizeOn(d, true) > upright;
      return { landscape, scale: landscape ? sizeOn(d, true) : upright };
    };

    // How many steps fit side by side and in a column, going by the whole drawing. They vary in
    // size, so a little over or under that can give the fewest sections.
    const splitter = new Splitter(sheet);
    const whole = splitter.extentOf(splitter.whole);
    const room = this.areaIn(false, PART_HEADER);
    const wide = room.width / drawing.width / READABLE;
    const tall = room.height / drawing.height / READABLE;
    const across = Math.floor(whole.across * (down ? wide : tall));
    const along = Math.floor(whole.along * (down ? tall : wide));
    let sections: Section[] = [];
    for (const a of [0, 1, -1]) {
      for (const b of [0, 1, -1]) {
        const page = { across: Math.max(2, across + a), along: Math.max(3, along + b) };
        const found = splitter.split(splitter.whole, page);
        if (!sections.length || found.length < sections.length) sections = found;
      }
      await breathe();
    }

    // Draw each one, and split again any that turn out too big.
    const sizes = new Map<Section, SheetDrawing>();
    for (let i = 0; i < sections.length;) {
      await breathe();
      const section = sections[i]!;
      const d = await draw(
        sectionSheet(
          sheet,
          sections,
          i,
          sections.map(() => before + 1),
        ),
      );
      const { scale } = fit(d);
      const smaller = scale < SPLIT_SECTION ? this.splitAgain(splitter, section) : null;
      if (smaller)
        sections = splitter.inOrder(sections.flatMap((s) => (s === section ? smaller : [s])));
      else if (scale < SMALLEST_SECTION) return null;
      else {
        sizes.set(section, d);
        i++;
      }
    }
    if (sections.length < 2) return null;

    // Short sections share a page.
    let page = before;
    let used = Infinity;
    let turned = false;
    const plan = sections.map((section): SectionPage => {
      const d = sizes.get(section)!;
      const { landscape, scale } = fit(d);
      const height = d.height * scale;
      if (
        landscape !== turned ||
        used + SECTION_GAP + height > this.areaIn(landscape, PART_HEADER).height
      ) {
        page++;
        used = height;
      } else used += SECTION_GAP + height;
      turned = landscape;
      return { section, drawing: d, page, scale, landscape };
    });
    const pages = plan.map((p) => p.page);
    // Draw them again, now that the markers can say which page to turn to.
    for (const [i, part] of plan.entries()) {
      await breathe();
      part.drawing = await draw(sectionSheet(sheet, sections, i, pages));
    }
    return plan;
  }

  /** A section that came out too big to read as smaller ones, or null if it has no branches. */
  private splitAgain(splitter: Splitter, section: Section): Section[] | null {
    const { across, along } = splitter.extentOf(section);
    for (let less = 1; less < Math.max(across, along); less++) {
      const found = splitter.split(section, {
        across: Math.max(2, across - less),
        along: Math.max(3, along - less),
      });
      if (found.length > 1) return found;
    }
    return null;
  }

  /** The whole flow on one page, to see its shape, then its sections. Returns the first page. */
  private async sectionPages(
    sheet: SheetData,
    drawing: SheetDrawing,
    svg: string,
    parts: SectionPage[],
  ): Promise<number> {
    const fitIn = (a: { width: number; height: number }) =>
      Math.min(a.width / drawing.width, a.height / drawing.height);
    this.newPage(
      fitIn(this.areaIn(true, HEADER_ESTIMATE)) > fitIn(this.areaIn(false, HEADER_ESTIMATE)),
    );
    const first = this.pageNumber;
    const top = this.sheetHeader(sheet);
    const last = parts.at(-1)!.page;
    this.font(9, false, MUTED);
    this.text(
      last > first + 1
        ? `Overview. Pages ${first + 1} ${last > first + 2 ? 'to' : 'and'} ${last} show each part at a readable size.`
        : `Overview. Page ${last} shows each part at a readable size.`,
      MARGIN,
      top + 4,
    );
    const area = {
      y: top + 16,
      width: this.width - 2 * MARGIN,
      height: this.height - MARGIN - FOOTER - top - 16,
    };
    const scale = fitIn(area);
    const left = MARGIN + (area.width - drawing.width * scale) / 2;
    await this.drawSvg(
      new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement,
      left,
      area.y,
      drawing.width * scale,
      drawing.height * scale,
    );
    // The page each part is on, over a corner of the step it starts from.
    const leads = new Set(sheet.edges.map((e) => e.source));
    const start = startsOf(sheet).find((id) => leads.has(id)) ?? drawing.order[0]!;
    for (const { section, page } of parts) {
      const box = drawing.steps.get(section.root ?? start);
      if (!box) continue;
      const label = `p. ${page}`;
      this.font(7, true, inkOn(this.accent));
      const width = this.textWidth(label) + 8;
      const x = left + box.x * scale - 5;
      const y = area.y + box.y * scale - 7;
      this.doc.setFillColor(this.accent);
      this.doc.roundedRect(x, y, width, 11, 3, 3, 'F');
      this.text(label, x + 4, y + 7.9);
      this.doc.link(x, y, width, 11, { pageNumber: page });
    }

    const count = last - first;
    let y = 0;
    for (const part of parts) {
      if (part.page > this.pageNumber) {
        this.newPage(part.landscape);
        y = this.sheetHeader(sheet, { index: part.page - first, count });
      } else {
        this.doc.setDrawColor(LINE);
        this.doc.setLineWidth(0.5);
        this.doc.line(MARGIN, y + SECTION_GAP / 2, this.width - MARGIN, y + SECTION_GAP / 2);
        y += SECTION_GAP;
      }
      await breathe();
      const d = part.drawing;
      const room = this.height - MARGIN - FOOTER - y;
      const size = Math.min(part.scale, (this.width - 2 * MARGIN) / d.width, room / d.height);
      await this.drawSvg(
        new DOMParser().parseFromString(this.svg(d), 'image/svg+xml').documentElement,
        MARGIN + (this.width - 2 * MARGIN - d.width * size) / 2,
        y,
        d.width * size,
        d.height * size,
      );
      y += d.height * size;
    }
    return first;
  }

  /** One piece of a split drawing: its own steps whole, connectors cut at its edge. */
  private async drawPiece(drawing: SheetDrawing, piece: Tile, x: number, y: number, scale: number) {
    await breathe();
    const { extent } = piece;
    const part = { ...drawing, items: itemsIn(drawing.items, new Set(piece.owned), extent) };
    const svg = this.svg(part);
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
      const numbers = stepNumbers(sheet);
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
        const number = numbers.get(node.id);
        this.paragraph(`${number ? `${number}. ` : ''}${node.label || 'Untitled'}`, {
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
      this.text(this.wrap(left, this.width / 2)[0]!, MARGIN, y);
      this.text(`Page ${page} of ${total}`, this.width - MARGIN, y, { align: 'right' });
    }
  }
}

/** Build the PDF. `file` holds only the sheets to include (a deliverable snapshot). */
export async function makePdf(file: FlowbookFile, options: PdfOptions): Promise<Blob> {
  const typeface = typefaceOf(file.workbook.theme) ?? BACKUP;
  const fonts = new Map<TypefaceId, FontFiles>();
  for (const id of new Set([typeface, BACKUP])) fonts.set(id, await loadTypeface(id));
  const pdf = new Pdf(file, options, typeface, fonts);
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
  const style = exportStyle(
    workbook.theme,
    [...fonts.keys()].map((id) => `'${typefaces[id].family}'`).join(', '),
  );
  const titles = sheetTitles(file);
  const drawn: { sheet: SheetData; drawing: SheetDrawing; svg: string }[] = [];
  const draw = (sheet: SheetData, state: ExportState) =>
    drawSheet(sheet, { state, style, sheetTitles: titles, legend: false, margin: 4 });
  for (const sheet of file.sheets) {
    const drawing = await draw(sheet, { kind: options.state });
    drawn.push({ sheet, drawing, svg: pdf.svg(drawing) });
  }

  if (options.cover) await pdf.cover();
  const contentsPages =
    options.contents && file.sheets.length > 1 ? pdf.reserveContents(file.sheets.length + 1) : [];

  const starts: number[] = [];
  for (const { sheet, drawing, svg } of drawn) {
    starts.push(await pdf.sheet(sheet, drawing, svg, (part) => draw(part, { kind: 'open' })));
  }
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
