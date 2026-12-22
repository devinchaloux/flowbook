import { FlowbookFileV1, type FlowbookFile } from '../format';
import { dropMissingSheetLinks } from '../model/graph';

export interface DeliverableOptions {
  /** Embed the client and brand logos. They make links much longer. */
  includeLogos: boolean;
  now?: Date;
}

/**
 * The read-only snapshot a client receives: only the chosen sheets, in workbook order.
 * Links to sheets that were left out are removed, so nothing points at missing content, and so
 * are internal notes.
 */
export function makeDeliverable(
  file: FlowbookFile,
  sheetIds: readonly string[],
  { includeLogos, now = new Date() }: DeliverableOptions,
): FlowbookFile {
  const chosen = new Set(sheetIds);
  const copy = structuredClone(file);
  copy.sheets = copy.sheets.filter((s) => chosen.has(s.id));
  if (copy.sheets.length === 0) throw new Error('Choose at least one sheet to share.');
  for (const sheet of copy.sheets) {
    dropMissingSheetLinks(sheet, chosen);
    delete sheet.viewport;
    for (const node of sheet.nodes) delete node.internalNotes;
  }
  if (!includeLogos) {
    delete copy.workbook.clientLogo;
    if (copy.workbook.theme) delete copy.workbook.theme.logo;
  }
  copy.exportedAt = now.toISOString();
  // Leaves out fields this version doesn't know: it can't tell whether they are internal.
  return FlowbookFileV1.parse(copy);
}
