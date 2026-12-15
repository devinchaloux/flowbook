import { supportsSaveInPlace } from '../files/fileAccess';
import { newWorkbook, openFile, save, saveAs } from '../files/fileActions';
import { isDirty, useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';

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
      {doc && (
        <button
          className="workbook-name"
          onClick={() => useUi.getState().set({ settingsOpen: true })}
          title="Workbook settings"
        >
          <strong>{doc.file.workbook.title || 'Untitled workbook'}</strong>
          {doc.file.workbook.client && <span className="muted"> · {doc.file.workbook.client}</span>}
        </button>
      )}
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
      <button
        className="help"
        onClick={() => useUi.getState().set({ shortcutsOpen: true })}
        aria-label="Keyboard shortcuts"
        title="Keyboard shortcuts (?)"
      >
        ?
      </button>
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
