import { Download, Redo2, Share2, SlidersHorizontal, Undo2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { LIMITS } from '../format';
import { hasHome, isDirty, useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { modKey } from '../shared/useCanvasZoom';
import { byPointer, focusCanvas } from '../editor/canvasHandle';
import { MenuBar } from './MenuBar';
import { supportsSaveInPlace } from '../files/fileAccess';
import { prepareDrive } from '../files/driveAuth';
import { driveAvailable } from '../files/driveConfig';
import { save, saveAs, saveToDrive } from '../files/fileActions';

/**
 * The app bar: the app's name, its menus, the workbook's name, settings and whether it's saved,
 * then undo and redo, Export and Share.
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
      {doc && <SaveStatus />}
      <div className="spacer" />
      {doc && (
        <>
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
          <button
            onClick={() => useUi.getState().set({ exportOpen: true })}
            title="Save a PDF or a picture"
          >
            <Download size={15} aria-hidden />
            Export…
          </button>
          <button
            className="primary"
            onClick={() => useUi.getState().set({ shareOpen: true })}
            title="Send a client a link or a file they can explore"
          >
            <Share2 size={15} aria-hidden />
            Share…
          </button>
        </>
      )}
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
  else if (saveState === 'signin') text = 'Not saved';
  else if (isDirty(doc)) text = hasHome(doc) ? 'Unsaved changes' : 'Not saved yet';
  else
    text = doc.savedAt
      ? `Saved ${doc.drive ? 'to Drive ' : ''}${doc.savedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
      : 'No changes';
  // A workbook that has never been saved can't autosave: once it has changes, ask for the
  // first save.
  const firstSave = !hasHome(doc) && isDirty(doc) && saveState === 'idle';
  return (
    <div
      className={`save-status save-${saveState}${firstSave && driveAvailable ? ' two-places' : ''}`}
      title={doc.fileName}
    >
      <span aria-live="polite">{text}</span>
      {firstSave && (
        <button
          className="first-save"
          onClick={() => void saveAs()}
          title={
            supportsSaveInPlace
              ? 'Save the workbook as a file on your computer, or in a synced folder such as Box. After that, Flowbook saves as you go.'
              : 'Download the file to your computer to keep your work.'
          }
        >
          {supportsSaveInPlace ? 'Save to computer' : 'Download a copy'}
        </button>
      )}
      {firstSave && driveAvailable && (
        <button
          className="first-save"
          onPointerEnter={prepareDrive}
          onFocus={prepareDrive}
          onClick={() => void saveToDrive()}
          title="Save to Google Drive to keep your work. After that, Flowbook saves as you go."
        >
          Save to Drive
        </button>
      )}
      {saveState === 'signin' && (
        <button
          className="first-save"
          onClick={() => void save()}
          title="Google asks apps to sign in again about once an hour. Your changes are kept in this browser until then."
        >
          Reconnect to Drive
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
          maxLength={LIMITS.workbookTitle}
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
        title="Settings for the workbook, this sheet and branding"
        aria-label="Settings"
      >
        <SlidersHorizontal size={16} aria-hidden />
      </button>
    </div>
  );
}
