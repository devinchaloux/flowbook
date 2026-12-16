import { useRef, useState } from 'react';
import { supportsSaveInPlace } from '../files/fileAccess';
import { newWorkbook, openFile, save, saveAs } from '../files/fileActions';
import { isDirty, useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { HelpMenu } from './HelpMenu';

export function TopBar({ onNeedFileInput }: { onNeedFileInput: () => void }) {
  const doc = useEditor((s) => s.doc);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const busy = useUi((s) => s.busy);
  const autosave = useUi((s) => s.autosave);
  async function open() {
    if (!(await openFile())) onNeedFileInput();
  }

  return (
    <header className="topbar">
      <div className="app-name">Flowbook</div>
      <div className="actions">
        <button onClick={newWorkbook} disabled={busy}>
          New
        </button>
        <button onClick={() => void open()} disabled={busy}>
          Open…
        </button>
        <button onClick={() => void save()} disabled={busy || !doc}>
          Save
        </button>
        <button onClick={() => void saveAs()} disabled={busy || !doc}>
          Save as…
        </button>
      </div>
      {doc && <WorkbookName />}
      <div className="spacer" />
      {doc && (
        <>
          <button
            className="primary"
            onClick={() => useUi.getState().set({ shareOpen: true })}
            title="Share a read-only copy with a client"
          >
            Share…
          </button>
          <div className="actions">
            <button
              onClick={() => useEditor.getState().undo()}
              disabled={!canUndo}
              title="Undo (Ctrl/⌘+Z)"
            >
              Undo
            </button>
            <button
              onClick={() => useEditor.getState().redo()}
              disabled={!canRedo}
              title="Redo (Ctrl/⌘+Shift+Z)"
            >
              Redo
            </button>
          </div>
          <SaveStatus />
          {supportsSaveInPlace && (
            <label
              className="check autosave"
              title="Save to the file automatically a moment after each change"
            >
              <input
                type="checkbox"
                checked={autosave}
                onChange={(e) => useUi.getState().setAutosave(e.target.checked)}
              />
              Autosave
            </label>
          )}
        </>
      )}
      <HelpMenu />
    </header>
  );
}

function SaveStatus() {
  const doc = useEditor((s) => s.doc);
  const saveState = useEditor((s) => s.saveState);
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
  return (
    <div className={`save-status save-${saveState}`} aria-live="polite" title={doc.fileName}>
      {text}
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
        onClick={() => useUi.getState().set({ settingsOpen: true })}
        title="Workbook settings"
        aria-label="Workbook settings"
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
