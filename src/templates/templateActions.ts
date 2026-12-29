import {
  createWorkbook,
  newId,
  parseFlowbook,
  suggestedFileName,
  type FlowbookFile,
  type SheetData,
} from '../format';
import { readDefaultBrand } from '../store/brandDefault';
import type { OpenedFile } from '../files/fileAccess';
import { describeError, leaveCurrent, replaceDoc, userMessage } from '../files/fileActions';
import { measureSteps } from '../export/sheetDrawing';
import { applyPositions, computeLayout } from '../layout/elkLayout';
import { getActiveSheet, useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { sheetFromTemplate, type Template } from './builtIn';
import { exampleWorkbook } from './example';

/**
 * Starting from a template never touches the template: a built-in one is copied, and a team
 * template file is read once and opened as a new, unsaved workbook (Save asks where to put it).
 */

const editor = () => useEditor.getState();

export async function openNew(file: FlowbookFile, note: string, { saved = false } = {}) {
  await replaceDoc({
    file,
    fileName: suggestedFileName(file.workbook.title),
    diskText: null,
    savedFile: saved ? file : null,
  });
  useUi.getState().set({ error: null, conflict: null, templatesOpen: false });
  editor().requestLayout(null, { fit: true, arriving: true });
  editor().note(note);
}

/** The example to learn from. Until it's changed there is nothing to save or to warn about. */
export async function openExample() {
  if (!(await leaveCurrent())) return;
  const file = exampleWorkbook();
  // Sheets are laid out as they're opened, but this one may be shared before that.
  for (const sheet of file.sheets)
    applyPositions(sheet, await computeLayout(sheet, await measureSteps(sheet)));
  await openNew(file, 'Opened the example workbook', { saved: true });
}

export async function newWorkbookFromTemplate(template: Template) {
  // Google's windows, which saving first may need, would open behind this one.
  useUi.getState().set({ templatesOpen: false });
  if (!(await leaveCurrent())) return;
  const file = createWorkbook(template.title);
  file.sheets = [sheetFromTemplate(template)];
  const brand = readDefaultBrand();
  if (brand) file.workbook.theme = brand;
  await openNew(file, `Created a new workbook from the "${template.title}" template`);
}

export function addSheetFromTemplate(template: Template) {
  const sheet = sheetFromTemplate(template);
  // An empty sheet is filled rather than left behind. It keeps its id, so links to it work.
  const current = getActiveSheet();
  if (current?.nodes.length === 0) {
    sheet.id = current.id;
    if (!/^Sheet \d+$/.test(current.title)) sheet.title = current.title;
    editor().edit((f) => {
      f.sheets[f.sheets.findIndex((s) => s.id === current.id)] = sheet;
    });
  } else editor().edit((f) => void f.sheets.push(sheet));
  editor().setActiveSheet(sheet.id);
  editor().requestLayout(null, { fit: true, arriving: true });
  useUi.getState().set({ templatesOpen: false });
}

/** Draft copies of a workbook's sheets with fresh ids, keeping links between them. */
export function copySheets(sheets: SheetData[]): SheetData[] {
  const ids = new Map(sheets.map((s) => [s.id, newId()]));
  return sheets.map((sheet) => {
    const copy = structuredClone(sheet);
    copy.id = ids.get(sheet.id)!;
    delete copy.viewport;
    copy.metadata.status = 'draft';
    for (const node of copy.nodes) {
      if (!node.linkToSheetId) continue;
      const target = ids.get(node.linkToSheetId);
      if (target) node.linkToSheetId = target;
      else delete node.linkToSheetId;
    }
    return copy;
  });
}

/** A team template as a new workbook of its own, so the template file is never overwritten. */
export function workbookFromTeamTemplate(template: FlowbookFile, now = new Date()): FlowbookFile {
  const file = structuredClone(template);
  file.workbook.id = newId();
  file.workbook.createdAt = file.workbook.updatedAt = now.toISOString();
  delete file.exportedAt;
  file.sheets = copySheets(file.sheets);
  return file;
}

function readTemplate(opened: OpenedFile): FlowbookFile | null {
  try {
    return parseFlowbook(opened.text);
  } catch (e) {
    useUi.getState().set({ error: `“${opened.name}” can’t be used: ${userMessage(e)}` });
    editor().note(`Template "${opened.name}" failed to load: ${describeError(e)}`, 'error');
    return null;
  }
}

export async function newWorkbookFromTeamTemplate(opened: OpenedFile) {
  const template = readTemplate(opened);
  if (!template) return;
  useUi.getState().set({ templatesOpen: false });
  if (!(await leaveCurrent())) return;
  await openNew(workbookFromTeamTemplate(template), `Created a new workbook from "${opened.name}"`);
}

export function addSheetsFromTeamTemplate(opened: OpenedFile) {
  const template = readTemplate(opened);
  if (!template) return;
  const sheets = copySheets(template.sheets);
  editor().edit((f) => void f.sheets.push(...sheets));
  editor().setActiveSheet(sheets[0]!.id);
  useUi.getState().set({ templatesOpen: false });
  editor().note(`Added ${sheets.length} sheet(s) from "${opened.name}"`);
}
