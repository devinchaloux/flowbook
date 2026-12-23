import type { Rect } from '../model/containers';
import type { FontRun } from './fontRuns';

/**
 * A sheet as plain vector shapes: boxes, polygons, paths and lines of text, in one coordinate
 * space. The SVG and PNG exports write it out as SVG, and the PDF draws the same SVG, so all
 * three look alike.
 */

export interface Stroke {
  color: string;
  width: number;
  dash?: string;
}

/**
 * `owner`: the step or label a shape belongs to (an index into the drawing's boxes).
 * `area`: for shapes with no owner (connectors, group outlines), the space they take up, so a
 * page can leave out the ones that aren't on it.
 */
export type Item = ItemShape & { owner?: number; area?: Rect };

type ItemShape =
  | {
      kind: 'rect';
      x: number;
      y: number;
      width: number;
      height: number;
      radius?: number;
      fill?: string;
      stroke?: Stroke;
    }
  | { kind: 'polygon'; points: [number, number][]; fill?: string; stroke?: Stroke }
  | { kind: 'path'; d: string; fill?: string; stroke?: Stroke; transform?: string }
  | {
      kind: 'text';
      /** Where the text is centered, and its baseline. */
      x: number;
      y: number;
      text: string;
      size: number;
      weight: number;
      italic?: boolean;
      color: string;
      /** Turned to read bottom to top (swimlane titles down the side). */
      rotate?: boolean;
    };

export interface Drawing {
  width: number;
  height: number;
  /** Painted in order: later items are on top. */
  items: Item[];
}

const round = (n: number) => Math.round(n * 100) / 100;

function escapeXml(text: string): string {
  return text.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}

/** Colors as SVG and PDF readers understand them: no color() or other newer syntax. */
export function plainColor(color: string | undefined): string | undefined {
  return color && color !== 'none' ? color : undefined;
}

function paint(fill: string | undefined, stroke: Stroke | undefined): string {
  const parts = [`fill="${fill ? escapeXml(fill) : 'none'}"`];
  if (stroke) {
    parts.push(`stroke="${escapeXml(stroke.color)}"`, `stroke-width="${round(stroke.width)}"`);
    if (stroke.dash) parts.push(`stroke-dasharray="${stroke.dash}"`);
  }
  return parts.join(' ');
}

function itemSvg(item: Item, { fontFamily, boldAt, backup }: SvgOptions): string {
  switch (item.kind) {
    case 'rect': {
      const r = item.radius ? ` rx="${round(item.radius)}" ry="${round(item.radius)}"` : '';
      return `<rect x="${round(item.x)}" y="${round(item.y)}" width="${round(item.width)}" height="${round(item.height)}"${r} ${paint(item.fill, item.stroke)}/>`;
    }
    case 'polygon':
      return `<polygon points="${item.points.map(([x, y]) => `${round(x)},${round(y)}`).join(' ')}" ${paint(item.fill, item.stroke)}/>`;
    case 'path': {
      const t = item.transform ? ` transform="${item.transform}"` : '';
      return `<path d="${escapeXml(item.d)}"${t} ${paint(item.fill, item.stroke)} stroke-linecap="round" stroke-linejoin="round"/>`;
    }
    case 'text': {
      const runs = backup?.runs(item.text) ?? [];
      const mixed = runs.some((r) => r.backup);
      const attrs = [
        `x="${round(item.x)}"`,
        `y="${round(item.y)}"`,
        `font-family="${escapeXml(fontFamily)}"`,
        `font-size="${round(item.size)}"`,
        `font-weight="${boldAt ? (item.weight >= boldAt ? 'bold' : 'normal') : item.weight}"`,
        'text-anchor="middle"',
        `fill="${escapeXml(item.color)}"`,
      ];
      if (item.italic && !boldAt) attrs.push('font-style="italic"');
      if (item.rotate) attrs.push(`transform="rotate(-90 ${round(item.x)} ${round(item.y)})"`);
      const text = mixed
        ? runs
            .map((r) => {
              const family = r.backup ? backup!.fontFamily : fontFamily;
              return `<tspan font-family="${escapeXml(family)}">${escapeXml(r.text)}</tspan>`;
            })
            .join('')
        : escapeXml(item.text);
      return `<text ${attrs.join(' ')}>${text}</text>`;
    }
  }
}

export interface SvgOptions {
  fontFamily: string;
  /** Painted behind everything; leave out for a transparent image. */
  background?: string;
  title?: string;
  /**
   * Only two weights: from this weight up is bold, below it normal, and no italics. For PDFs,
   * which embed one regular and one bold font.
   */
  boldAt?: number;
  /** For PDFs: another font for the characters the main one lacks. */
  backup?: { fontFamily: string; runs: (text: string) => FontRun[] };
  /** @font-face rules to carry the font inside the document. */
  fontCss?: string;
}

/** The drawing as a standalone SVG document. */
export function toSvg(drawing: Drawing, options: SvgOptions): string {
  const { background, title, fontCss } = options;
  const { width, height } = drawing;
  const body = drawing.items.map((item) => itemSvg(item, options));
  if (background) {
    body.unshift(`<rect width="${round(width)}" height="${round(height)}" fill="${background}"/>`);
  }
  if (fontCss) body.unshift(`<style>${fontCss}</style>`);
  if (title) body.unshift(`<title>${escapeXml(title)}</title>`);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${round(width)}" height="${round(height)}" viewBox="0 0 ${round(width)} ${round(height)}">`,
    ...body,
    '</svg>',
  ].join('\n');
}

/** The box around an absolute path of lines and curves (their control points hold them in). */
export function pathArea(d: string): Rect {
  const n = (d.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []).map(Number);
  const xs = n.filter((_, i) => i % 2 === 0);
  const ys = n.filter((_, i) => i % 2 === 1);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** Room for a connector's line width and arrowhead around its path. */
const AREA_SLACK = 8;

/**
 * The shapes to draw for one piece of a drawing: the steps and labels it owns, and only the
 * connectors and group outlines that reach into it.
 */
export function itemsIn(items: Item[], owned: ReadonlySet<number>, extent: Rect): Item[] {
  return items.filter(({ owner, area }) => {
    if (owner !== undefined) return owned.has(owner);
    return (
      !area ||
      (area.x - AREA_SLACK <= extent.x + extent.width &&
        area.x + area.width + AREA_SLACK >= extent.x &&
        area.y - AREA_SLACK <= extent.y + extent.height &&
        area.y + area.height + AREA_SLACK >= extent.y)
    );
  });
}

/** Move every item, e.g. to leave a margin. */
export function translate(drawing: Drawing, dx: number, dy: number): Drawing {
  const move = (item: Item): Item => {
    const area = item.area && { ...item.area, x: item.area.x + dx, y: item.area.y + dy };
    return { ...moveShape(item), ...(area ? { area } : {}) };
  };
  const moveShape = (item: Item): Item => {
    switch (item.kind) {
      case 'rect':
      case 'text':
        return { ...item, x: item.x + dx, y: item.y + dy };
      case 'polygon':
        return { ...item, points: item.points.map(([x, y]) => [x + dx, y + dy]) };
      case 'path':
        return {
          ...item,
          transform: `translate(${round(dx)} ${round(dy)})${item.transform ? ` ${item.transform}` : ''}`,
        };
    }
  };
  return { ...drawing, items: drawing.items.map(move) };
}
