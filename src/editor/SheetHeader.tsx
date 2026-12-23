import { SheetMeta } from '../shared/SheetMeta';
import { useActiveSheet, useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { CanvasModes } from './CanvasModes';
import { goBack } from './commands';

/** The sheet's title and metadata, as readers will see it. Click the title for its settings. */
export function SheetHeader() {
  const sheet = useActiveSheet();
  const backTitle = useEditor((s) =>
    s.sheetBack ? s.doc?.file.sheets.find((x) => x.id === s.sheetBack!.sheetId)?.title : undefined,
  );
  if (!sheet) return null;
  return (
    <SheetMeta
      sheet={sheet}
      back={backTitle !== undefined ? { title: backTitle, onClick: goBack } : undefined}
      onEdit={() => useUi.getState().set({ settingsOpen: 'sheet' })}
    >
      <CanvasModes sheet={sheet} />
    </SheetMeta>
  );
}
