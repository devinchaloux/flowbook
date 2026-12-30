import { NotebookPen, Redo2, SlidersHorizontal, Undo2 } from 'lucide-react';
import { statusLabels } from '../shared/theme';
import { modKey } from '../shared/useCanvasZoom';
import { useActiveSheet, useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { byPointer, focusCanvas } from './canvasHandle';
import { CanvasModes } from './CanvasModes';
import { closeDetails, goBack, showDetails } from './commands';

/**
 * The row above the canvas, for the sheet: its title, which opens its settings, and what changes
 * the whole diagram. Its owner, summary and so on are for readers, and are in its settings.
 */
export function SheetHeader() {
  const sheet = useActiveSheet();
  const backTitle = useEditor((s) =>
    s.sheetBack ? s.doc?.file.sheets.find((x) => x.id === s.sheetBack!.sheetId)?.title : undefined,
  );
  if (!sheet) return null;
  const { status } = sheet.metadata;
  return (
    <header className="sheet-header">
      {backTitle !== undefined && (
        <button className="back-link" onClick={goBack}>
          ← Back to {backTitle}
        </button>
      )}
      <h1>
        <button
          className="sheet-title-button"
          onClick={() => useUi.getState().set({ settingsOpen: 'sheet' })}
          title="Sheet settings: title, status, owner, summary and more"
        >
          <span>{sheet.title || 'Untitled sheet'}</span>
          <SlidersHorizontal size={14} aria-hidden />
        </button>
      </h1>
      {status && <span className={`status status-${status}`}>{statusLabels[status]}</span>}
      <div className="sheet-tools">
        <History />
        <CanvasModes sheet={sheet} />
        <DetailsToggle />
      </div>
    </header>
  );
}

/** Next to where the panel opens. The canvas keeps the keyboard, so building goes on. */
function DetailsToggle() {
  const open = useUi((s) => s.detailsOpen);
  return (
    <button
      className="details-toggle"
      aria-pressed={open}
      onClick={(e) => {
        if (open) closeDetails();
        else showDetails();
        if (byPointer(e)) focusCanvas();
      }}
      title={
        open ? 'Close the notes panel' : 'Open a panel with the notes and details of each step'
      }
    >
      <NotebookPen size={15} aria-hidden />
      <span>Notes and details</span>
    </button>
  );
}

function History() {
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  return (
    <div className="history" role="group" aria-label="History">
      <button
        className="icon-button"
        onClick={(e) => {
          useEditor.getState().undo();
          if (byPointer(e)) focusCanvas();
        }}
        disabled={!canUndo}
        title={`Undo (${modKey}+Z)`}
        aria-label="Undo"
      >
        <Undo2 size={18} aria-hidden />
      </button>
      <button
        className="icon-button"
        onClick={(e) => {
          useEditor.getState().redo();
          if (byPointer(e)) focusCanvas();
        }}
        disabled={!canRedo}
        title={`Redo (${modKey}+Shift+Z)`}
        aria-label="Redo"
      >
        <Redo2 size={18} aria-hidden />
      </button>
    </div>
  );
}
