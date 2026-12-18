import { useRef, useState } from 'react';
import { isDirty, useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { modKey } from '../shared/useCanvasZoom';
import { MenuBar } from './MenuBar';
import { supportsSaveInPlace } from '../files/fileAccess';
import { save } from '../files/fileActions';

/**
 * The app bar: the app's name, its menus, the workbook's name and settings, then undo and
 * redo, whether it's saved, and Share.
 */
export function TopBar({ onNeedFileInput }: { onNeedFileInput: () => void }) {
  const doc = useEditor((s) => s.doc);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);

  return (
    <header className="topbar">
      <div className="app-name">Flowbook</div>
      <MenuBar onNeedFileInput={onNeedFileInput} />
      {doc && <WorkbookName />}
      <div className="spacer" />
      {doc && (
        <>
          <div className="history" role="group" aria-label="History">
            <button
              className="icon-button"
              onClick={() => useEditor.getState().undo()}
              disabled={!canUndo}
              title={`Undo (${modKey}+Z)`}
              aria-label="Undo"
            >
              <HistoryIcon />
            </button>
            <button
              className="icon-button"
              onClick={() => useEditor.getState().redo()}
              disabled={!canRedo}
              title={`Redo (${modKey}+Shift+Z)`}
              aria-label="Redo"
            >
              <HistoryIcon redo />
            </button>
          </div>
          <SaveStatus />
          <button
            className="primary"
            onClick={() => useUi.getState().set({ shareOpen: true })}
            title="Share a read-only copy with a client, or export a PDF or picture"
          >
            Share…
          </button>
        </>
      )}
    </header>
  );
}

/** A curved arrow: back for undo, mirrored for redo. */
function HistoryIcon({ redo = false }: { redo?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      aria-hidden
      style={redo ? { transform: 'scaleX(-1)' } : undefined}
    >
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11"
      />
    </svg>
  );
}

function SaveStatus() {
  const doc = useEditor((s) => s.doc);
  const saveState = useEditor((s) => s.saveState);
  const changed = useEditor((s) => s.past.length > 0);
  if (!doc) return null;
  let text: string;
  if (saveState === 'saving') text = 'Saving…';
  else if (saveState === 'conflict') text = 'File changed by someone else';
  else if (saveState === 'error') text = 'Not saved: click Save';
  else if (isDirty(doc)) text = doc.handle ? 'Unsaved changes' : 'Not saved yet';
  else
    text = doc.savedAt
      ? `Saved ${doc.savedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
      : 'No changes';
  // A workbook that has never been saved can't autosave: once it has changes, ask for the
  // first save.
  const firstSave = !doc.handle && changed && saveState === 'idle';
  return (
    <div className={`save-status save-${saveState}`} title={doc.fileName}>
      <span aria-live="polite">{text}</span>
      {firstSave && (
        <button
          className="first-save"
          onClick={() => void save()}
          title={
            supportsSaveInPlace
              ? 'Save to your Box folder to keep your work. After that, Flowbook saves as you go.'
              : 'Download the file to keep your work, then put it in your Box folder.'
          }
        >
          {supportsSaveInPlace ? 'Save to Box' : 'Download a copy'}
        </button>
      )}
    </div>
  );
}

/** The workbook's name: click to rename it in place. Settings sit in the button beside it. */
function WorkbookName() {
  const workbook = useEditor((s) => s.doc?.file.workbook);
  const [draft, setDraft] = useState<string | null>(null);
  // Enter or Escape ends the edit; the blur that follows must not save again.
  const ended = useRef(false);
  if (!workbook) return null;
  const title = workbook.title || 'Untitled workbook';

  function finish(save: boolean) {
    if (ended.current) return;
    ended.current = true;
    const name = draft?.trim();
    setDraft(null);
    if (save && name && name !== workbook?.title)
      useEditor.getState().edit((f) => void (f.workbook.title = name));
  }

  return (
    <div className="workbook-title">
      {draft === null ? (
        <button
          className="workbook-name"
          onClick={() => {
            ended.current = false;
            setDraft(workbook.title);
          }}
          title="Rename the workbook"
        >
          <strong>{title}</strong>
          {workbook.client && <span className="muted"> · {workbook.client}</span>}
        </button>
      ) : (
        <input
          className="workbook-name-input"
          aria-label="Workbook name"
          value={draft}
          autoFocus
          onFocus={(e) => e.target.select()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => finish(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') finish(true);
            else if (e.key === 'Escape') finish(false);
          }}
        />
      )}
      <button
        className="icon-button"
        onClick={() => useUi.getState().set({ settingsOpen: 'workbook' })}
        title="Settings"
        aria-label="Settings"
      >
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
          <path
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4"
          />
        </svg>
      </button>
    </div>
  );
}
