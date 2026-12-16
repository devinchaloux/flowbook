import type { CSSProperties, ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { Item, Stroke } from './drawing';

/**
 * Turns rendered elements into vector shapes. Steps, groups and labels are rendered off screen
 * with the same components and stylesheet the app uses, then read back: each box's color,
 * border and corners, each icon, and each line of text where the browser wrapped it. An export
 * therefore looks like the canvas, and changes to the shapes' styles carry over by themselves.
 */

export interface Captured {
  width: number;
  height: number;
  /** Relative to the element's top left corner. */
  items: Item[];
}

export interface CaptureRequest {
  key: string;
  element: ReactNode;
  /** A fixed size, for boxes that fill their space (open groups); otherwise it shrinks to fit. */
  size?: { width: number; height: number };
}

// --- Colors ----------------------------------------------------------------------------------

let pixel: CanvasRenderingContext2D | null = null;
const colorCache = new Map<string, string | undefined>();

/**
 * Any CSS color as opaque #rrggbb, as if painted on white; undefined when fully transparent.
 * Exports have a white background, and older PDF and SVG readers don't know newer syntax
 * such as color-mix(), so colors are flattened by painting a pixel and reading it back.
 */
export function flatColor(css: string): string | undefined {
  if (colorCache.has(css)) return colorCache.get(css);
  let result: string | undefined;
  if (css && css !== 'transparent' && css !== 'none' && !/^rgba\(.*,\s*0\)$/.test(css)) {
    pixel ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext(
      '2d',
      { willReadFrequently: true },
    );
    if (pixel) {
      pixel.globalCompositeOperation = 'source-over';
      pixel.fillStyle = '#ffffff';
      pixel.fillRect(0, 0, 1, 1);
      // A probe tells "fully transparent" apart from "white".
      pixel.fillStyle = '#000000';
      pixel.fillStyle = css;
      pixel.fillRect(0, 0, 1, 1);
      const [r, g, b] = pixel.getImageData(0, 0, 1, 1).data;
      const alpha = alphaOf(css);
      if (alpha !== 0) {
        result = `#${[r, g, b].map((c) => c!.toString(16).padStart(2, '0')).join('')}`;
      }
    }
  }
  colorCache.set(css, result);
  return result;
}

function alphaOf(css: string): number | null {
  const slash = /\/\s*([\d.]+)(%?)\s*\)$/.exec(css);
  if (slash) return parseFloat(slash[1]!) / (slash[2] ? 100 : 1);
  const comma = /^rgba\((?:[^,]+,){3}\s*([\d.]+)\s*\)$/.exec(css);
  return comma ? parseFloat(comma[1]!) : null;
}

// --- Fonts -----------------------------------------------------------------------------------

let metrics: CanvasRenderingContext2D | null = null;

/** How far the baseline sits below the top of a line's text box, for this font. */
function ascentOf(style: CSSStyleDeclaration): number {
  metrics ??= document.createElement('canvas').getContext('2d');
  if (!metrics) return parseFloat(style.fontSize) * 0.8;
  metrics.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const m = metrics.measureText('Hg');
  return m.fontBoundingBoxAscent || parseFloat(style.fontSize) * 0.8;
}

function descentOf(style: CSSStyleDeclaration): number {
  metrics ??= document.createElement('canvas').getContext('2d');
  if (!metrics) return parseFloat(style.fontSize) * 0.2;
  metrics.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  return metrics.measureText('Hg').fontBoundingBoxDescent || parseFloat(style.fontSize) * 0.2;
}

// --- Reading the page --------------------------------------------------------------------------

const px = (v: string) => parseFloat(v) || 0;

function strokeOf(width: number, color: string, style: string): Stroke | undefined {
  const c = flatColor(color);
  if (!c || width <= 0 || style === 'none' || style === 'hidden') return undefined;
  const dash =
    style === 'dashed'
      ? `${round(width * 3)} ${round(width * 2)}`
      : style === 'dotted'
        ? `${round(width)} ${round(width * 1.5)}`
        : undefined;
  return { color: c, width, ...(dash ? { dash } : {}) };
}

const round = (n: number) => Math.round(n * 100) / 100;

function captureBox(el: Element, style: CSSStyleDeclaration, x: number, y: number, out: Item[]) {
  const r = el.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return;
  const left = r.left - x;
  const top = r.top - y;
  const fill = flatColor(style.backgroundColor);
  const sides = (['Top', 'Right', 'Bottom', 'Left'] as const).map((s) =>
    strokeOf(
      px(style.getPropertyValue(`border-${s.toLowerCase()}-width`)),
      style.getPropertyValue(`border-${s.toLowerCase()}-color`),
      style.getPropertyValue(`border-${s.toLowerCase()}-style`),
    ),
  );
  if (!fill && sides.every((s) => !s)) return;
  const radius = Math.min(px(style.borderTopLeftRadius), r.width / 2, r.height / 2);
  const same = sides.every(
    (s) =>
      s?.color === sides[0]?.color && s?.width === sides[0]?.width && s?.dash === sides[0]?.dash,
  );
  if (same && sides[0]) {
    // Strokes are centered on the path; inset so the border stays inside the box, as in CSS.
    const w = sides[0].width;
    out.push({
      kind: 'rect',
      x: left + w / 2,
      y: top + w / 2,
      width: r.width - w,
      height: r.height - w,
      radius: Math.max(0, radius - w / 2),
      fill,
      stroke: sides[0],
    });
    return;
  }
  if (fill)
    out.push({ kind: 'rect', x: left, y: top, width: r.width, height: r.height, radius, fill });
  const [t, ri, b, l] = sides;
  const line = (s: Stroke | undefined, x1: number, y1: number, x2: number, y2: number) =>
    s &&
    out.push({
      kind: 'path',
      d: `M${round(x1)} ${round(y1)}L${round(x2)} ${round(y2)}`,
      stroke: s,
    });
  line(t, left, top + (t?.width ?? 0) / 2, left + r.width, top + (t?.width ?? 0) / 2);
  line(
    ri,
    left + r.width - (ri?.width ?? 0) / 2,
    top,
    left + r.width - (ri?.width ?? 0) / 2,
    top + r.height,
  );
  line(
    b,
    left,
    top + r.height - (b?.width ?? 0) / 2,
    left + r.width,
    top + r.height - (b?.width ?? 0) / 2,
  );
  line(l, left + (l?.width ?? 0) / 2, top, left + (l?.width ?? 0) / 2, top + r.height);
}

function captureSvg(svg: SVGSVGElement, x: number, y: number, out: Item[]) {
  const r = svg.getBoundingClientRect();
  const vb = svg.viewBox.baseVal;
  if (!vb || vb.width === 0 || vb.height === 0 || r.width === 0) return;
  const sx = r.width / vb.width;
  const sy = r.height / vb.height;
  const ox = r.left - x - vb.x * sx;
  const oy = r.top - y - vb.y * sy;
  for (const shape of svg.querySelectorAll('polygon, path')) {
    const style = getComputedStyle(shape);
    const fill = flatColor(style.fill);
    const width = px(style.strokeWidth);
    const color = flatColor(style.stroke);
    // Outlines that keep their width however the shape is stretched (the decision diamond).
    const fixed = style.getPropertyValue('vector-effect') === 'non-scaling-stroke';
    if (shape instanceof SVGPolygonElement) {
      const points = [...shape.points].map(
        (p) => [ox + p.x * sx, oy + p.y * sy] as [number, number],
      );
      const stroke = color && width ? { color, width: fixed ? width : width * sx } : undefined;
      out.push({ kind: 'polygon', points, fill, stroke });
    } else {
      const d = shape.getAttribute('d');
      if (!d) continue;
      const stroke = color && width ? { color, width: fixed ? width / sx : width } : undefined;
      out.push({
        kind: 'path',
        d,
        fill,
        stroke,
        transform: `translate(${round(ox)} ${round(oy)}) scale(${round(sx)} ${round(sy)})`,
      });
    }
  }
}

/**
 * Text that sits side by side in the page, read as one piece: React writes `+{n} more` as three
 * text nodes, which should still come out as one line of text.
 */
function captureText(nodes: Text[], x: number, y: number, out: Item[]) {
  const parent = nodes[0]?.parentElement;
  const node = { data: nodes.map((n) => n.data).join('') };
  if (!parent || !node.data.trim()) return;
  const style = getComputedStyle(parent);
  if (style.visibility === 'hidden') return;
  const color = flatColor(style.color) ?? '#000000';
  const size = px(style.fontSize);
  const weight = parseInt(style.fontWeight, 10) || 400;
  const italic = style.fontStyle === 'italic';
  const range = document.createRange();
  // Offsets in the joined text, back to a text node and an offset in it.
  const at = (offset: number): [Text, number] => {
    for (const n of nodes) {
      if (offset <= n.data.length) return [n, offset];
      offset -= n.data.length;
    }
    const last = nodes.at(-1)!;
    return [last, last.data.length];
  };
  const rectOf = (start: number, end: number) => {
    range.setStart(...at(start));
    range.setEnd(...at(end));
    return range.getClientRects();
  };

  if (style.writingMode.startsWith('vertical')) {
    // A title turned on its side: one line, read bottom to top.
    const rects = [...rectOf(0, node.data.length)];
    if (rects.length === 0) return;
    const left = Math.min(...rects.map((q) => q.left));
    const right = Math.max(...rects.map((q) => q.right));
    const top = Math.min(...rects.map((q) => q.top));
    const bottom = Math.max(...rects.map((q) => q.bottom));
    const a = ascentOf(style);
    const d = descentOf(style);
    out.push({
      kind: 'text',
      x: (left + right) / 2 - x + (a - d) / 2,
      y: (top + bottom) / 2 - y,
      text: node.data.trim().replace(/\s+/g, ' '),
      size,
      weight,
      italic,
      color,
      rotate: true,
    });
    return;
  }

  // Find where the browser wrapped the text: one rectangle per word (or per letter, for a
  // word broken across lines), grouped into lines by height.
  const pieces: { start: number; end: number; rect: DOMRect }[] = [];
  for (const word of node.data.matchAll(/\S+/g)) {
    const start = word.index;
    const end = start + word[0].length;
    const rects = rectOf(start, end);
    if (rects.length <= 1) {
      if (rects[0] && rects[0].width > 0) pieces.push({ start, end, rect: rects[0] });
      continue;
    }
    for (let i = start; i < end; i++) {
      const rect = rectOf(i, i + 1)[0];
      if (rect && rect.width > 0) pieces.push({ start: i, end: i + 1, rect });
    }
  }
  const lines: (typeof pieces)[] = [];
  for (const piece of pieces) {
    const line = lines.at(-1);
    if (line && Math.abs(line[0]!.rect.top - piece.rect.top) < size / 2) line.push(piece);
    else lines.push([piece]);
  }
  const ascent = ascentOf(style);
  for (const line of lines) {
    const text = node.data.slice(line[0]!.start, line.at(-1)!.end).replace(/\s+/g, ' ').trim();
    const left = Math.min(...line.map((p) => p.rect.left));
    const right = Math.max(...line.map((p) => p.rect.right));
    out.push({
      kind: 'text',
      x: (left + right) / 2 - x,
      y: line[0]!.rect.top - y + ascent,
      text,
      size,
      weight,
      italic,
      color,
    });
  }
}

function walk(el: Element, x: number, y: number, out: Item[]) {
  const style = getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return;
  if (el instanceof SVGSVGElement) {
    captureSvg(el, x, y, out);
    return;
  }
  captureBox(el, style, x, y, out);
  let run: Text[] = [];
  for (const child of el.childNodes) {
    if (child instanceof Text) {
      run.push(child);
      continue;
    }
    if (run.length) captureText(run, x, y, out);
    run = [];
    if (child instanceof Element) walk(child, x, y, out);
  }
  if (run.length) captureText(run, x, y, out);
}

/** Shapes for an element on the page, relative to its own top left corner. */
export function captureElement(el: Element): Captured {
  const r = el.getBoundingClientRect();
  const items: Item[] = [];
  walk(el, r.left, r.top, items);
  return { width: r.width, height: r.height, items };
}

/**
 * Render elements off screen, inside `style` (fonts and brand colors), and read them back.
 * Everything is rendered in one pass, so a sheet of a few hundred steps takes one layout.
 */
export function captureAll(
  requests: CaptureRequest[],
  style: CSSProperties,
  className = '',
): Map<string, Captured> {
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  Object.assign(host.style, {
    position: 'fixed',
    left: '-100000px',
    top: '0',
    width: '10000px',
    pointerEvents: 'none',
  });
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    flushSync(() =>
      root.render(
        <div className={`export-capture ${className}`.trim()} style={style}>
          {requests.map((r) => (
            <div
              key={r.key}
              data-capture={r.key}
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                ...(r.size ? { width: r.size.width, height: r.size.height } : {}),
              }}
            >
              {r.element}
            </div>
          ))}
        </div>,
      ),
    );
    const result = new Map<string, Captured>();
    for (const r of requests) {
      const wrapper = host.querySelector(`[data-capture="${CSS.escape(r.key)}"]`);
      const el = wrapper?.firstElementChild;
      if (el) result.set(r.key, captureElement(el));
    }
    return result;
  } finally {
    root.unmount();
    host.remove();
  }
}
