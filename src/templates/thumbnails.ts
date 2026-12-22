import { createWorkbook, type SheetData } from '../format';
import { sheetSvg } from '../export/imageExport';
import type { SheetDrawing } from '../export/sheetDrawing';
import type { Rect } from '../model/containers';
import { sheetFromTemplate, type Template } from './builtIn';

/**
 * Pictures of the built-in templates, drawn by the same code as the exports, so they always
 * match what the template makes. Each is drawn once per visit, one after another.
 */

const pictures = new Map<string, Promise<string>>();
let queue: Promise<unknown> = Promise.resolve();

export function templatePicture(template: Template): Promise<string> {
  let picture = pictures.get(template.id);
  if (!picture) {
    picture = queue.then(() => draw(template));
    pictures.set(template.id, picture);
    // One that fails is tried again next time, and doesn't hold up the others.
    queue = picture.catch(() => pictures.delete(template.id));
  }
  return picture;
}

async function draw(template: Template): Promise<string> {
  const file = createWorkbook(template.title);
  const sheet = sheetFromTemplate(template);
  // Steps off to the side, such as a workflow's goal, would show as cut-off corners.
  const joined = new Set(sheet.edges.flatMap((e) => [e.source, e.target]));
  sheet.nodes = sheet.nodes.filter((n) => joined.has(n.id));
  file.sheets = [sheet];
  const { svg, drawing } = await sheetSvg(file, sheet, { kind: 'open' }, { legend: false });
  const { x, y, width, height } = opening(sheet, drawing);
  // Only the start of the flow, large enough to recognize; the rest runs off the edge.
  const cropped = svg.replace(
    /^<svg [^>]*>/,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${x} ${y} ${width} ${height}">`,
  );
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(cropped)}`;
}

/** Width over height of the picture on a template's card (see .template-picture). */
const SHAPE = 15 / 8;

/** The part of the drawing to show: the first step, and what follows it. */
function opening(sheet: SheetData, drawing: SheetDrawing): Rect {
  // Connector labels come first in the drawing's boxes, then the steps in sheet order.
  const start = drawing.boxes[drawing.boxes.length - sheet.nodes.length]!;
  const right = sheet.layoutDirection === 'right';
  const width = right ? 760 : Math.min(860, Math.max(600, drawing.width));
  const height = width / SHAPE;
  return right
    ? { x: 0, y: start.y + start.height / 2 - height / 2, width, height }
    : { x: start.x + start.width / 2 - width / 2, y: 0, width, height };
}
