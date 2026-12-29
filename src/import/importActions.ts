import { createWorkbook, LIMITS } from '../format';
import { measureSteps } from '../export/sheetDrawing';
import { leaveCurrent, openFile, openInputFile, run } from '../files/fileActions';
import { applyPositions, computeLayout } from '../layout/elkLayout';
import { readDefaultBrand } from '../store/brandDefault';
import { useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { openNew } from '../templates/templateActions';
import { describeLost } from './lost';
import { isXmindName, readXmind } from './xmind';

/** Long enough to read what didn't come along. */
const LOST_NOTICE_MS = 15_000;

/** Open a file: a workbook, or an Xmind file as a new one. */
export async function openAny(needFileInput: () => void) {
  if (!(await openFile(openXmind))) needFileInput();
}

/** The same, for a file from a plain file input. */
export const openAnyInput = (file: File) =>
  isXmindName(file.name) ? importXmind(file) : openInputFile(file);

/** Open an Xmind file as a new workbook. The Xmind file itself is only read. */
export const importXmind = (file: File) => run(() => openXmind(file));

async function openXmind(source: File) {
  const startedAt = performance.now();
  const { sheets, lost } = await readXmind(await source.arrayBuffer());
  if (!(await leaveCurrent())) return;
  const title = source.name.replace(/\.xmind$/i, '').trim();
  const file = createWorkbook(title.slice(0, LIMITS.workbookTitle) || undefined);
  file.sheets = sheets;
  const brand = readDefaultBrand();
  if (brand) file.workbook.theme = brand;
  // All of them now, not as each is opened: the workbook may be shared or exported before that.
  for (const sheet of sheets)
    applyPositions(sheet, await computeLayout(sheet, await measureSteps(sheet)));
  await openNew(
    file,
    `Imported "${source.name}": ${sheets.length} sheets in ${Math.round(performance.now() - startedAt)} ms`,
  );
  const missing = describeLost(lost);
  if (missing) useEditor.getState().note(`Left out of the import: ${missing}`, 'warn');
  const from = `Copied ${sheets.length === 1 ? 'the map' : `${sheets.length} maps`} from Xmind.`;
  useUi
    .getState()
    .notify(
      missing ? `${from} Left out: ${missing}.` : `${from} The Xmind file stays as it was.`,
      missing ? LOST_NOTICE_MS : undefined,
    );
}
