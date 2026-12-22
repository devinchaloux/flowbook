import { useMemo, useState } from 'react';
import { useEditor } from '../store/editorStore';

export type Scope = 'workbook' | 'sheet' | 'choose';

/** Which sheets to share or export: the whole workbook, the open sheet, or some of them. */
export function useSheetChoice() {
  const file = useEditor((s) => s.doc?.file);
  const activeSheetId = useEditor((s) => s.activeSheetId);
  const [scope, setScope] = useState<Scope>('workbook');
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () => new Set(activeSheetId ? [activeSheetId] : []),
  );
  const sheetIds = useMemo(() => {
    if (!file) return [];
    if (scope === 'workbook') return file.sheets.map((s) => s.id);
    if (scope === 'sheet') return activeSheetId ? [activeSheetId] : [];
    return file.sheets.filter((s) => chosen.has(s.id)).map((s) => s.id);
  }, [file, scope, activeSheetId, chosen]);
  return { sheets: file?.sheets ?? [], sheetIds, scope, setScope, chosen, setChosen };
}

export type SheetChoiceState = ReturnType<typeof useSheetChoice>;
