import { useEffect, useRef } from 'react';
import { Diagnostics } from './app/Diagnostics';
import { DriveSaveDialog } from './app/DriveSaveDialog';
import { LeaveDialog } from './app/LeaveDialog';
import { StartScreen } from './app/StartScreen';
import { Tips } from './app/Tips';
import { TopBar } from './app/TopBar';
import { useFileDrop } from './app/useFileDrop';
import { VersionsDialog } from './app/VersionsDialog';
import { Canvas } from './editor/Canvas';
import { commitEditing, goTo } from './editor/commands';
import { toggleBars } from './editor/hideBars';
import { DetailsPanel } from './editor/DetailsPanel';
import { SheetHeader } from './editor/SheetHeader';
import { StepBar } from './editor/StepBar';
import { SheetTabs } from './editor/SheetTabs';
import { ExportDialog } from './editor/ExportDialog';
import { ShareDialog } from './editor/ShareDialog';
import { ShortcutsHelp } from './editor/ShortcutsHelp';
import { Settings } from './editor/Settings';
import { driveAvailable } from './files/driveConfig';
import { supportsSaveInPlace } from './files/fileAccess';
import { keepDraft, reloadTheirs, save, saveAs } from './files/fileActions';
import { openAny, openAnyInput } from './import/importActions';
import { hasHome, isDirty, useEditor } from './store/editorStore';
import { useUi } from './store/uiStore';
import { SummaryDialog } from './shared/SummaryDialog';
import { TemplatesDialog } from './templates/TemplatesDialog';
import { loadUpdate } from './app/installedApp';

const AUTOSAVE_DELAY = 1500;
/** Drive keeps a version for every save, so it gets fewer of them. */
const DRIVE_AUTOSAVE_DELAY = 3000;
/** After a failed save, such as a file Box has locked for a moment. */
const RETRY_DELAY = 10_000;
const DRAFT_DELAY = 800;

export function App() {
  const doc = useEditor((s) => s.doc);
  const {
    error,
    conflict,
    settingsOpen,
    shortcutsOpen,
    shareOpen,
    exportOpen,
    summaryOpen,
    versionsOpen,
    templatesOpen,
    updateReady,
    diagnosticsOpen,
    leaving,
    driveSave,
    autosave,
    barsHidden,
  } = useUi();
  const fileInput = useRef<HTMLInputElement>(null);

  useFileShortcuts(() => fileInput.current?.click());
  useAutosaveAndRecovery();
  const dropping = useFileDrop();

  // The start screen always has its menus.
  const bars = !doc || !barsHidden;

  // Warn before closing the tab with unsaved changes.
  const dirty = isDirty(doc);
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  // The browser's tab says which workbook this is, with a dot while Save is up to the person.
  const title = doc && (doc.file.workbook.title.trim() || 'Untitled workbook');
  const mark = dirty && !(autosave && hasHome(doc)) ? '• ' : '';
  useEffect(() => {
    document.title = title ? `${mark}${title} - Flowbook` : 'Flowbook';
  }, [title, mark]);

  return (
    <div className="app">
      {dropping && (
        <div className="drop-file" aria-hidden>
          <p>Drop a workbook or Xmind file to open it</p>
        </div>
      )}
      {bars && <TopBar onNeedFileInput={() => fileInput.current?.click()} />}
      {bars && !supportsSaveInPlace && (
        <div className="banner warn">
          This browser can’t save back to a file on your computer, so Save downloads a copy instead.{' '}
          {driveAvailable
            ? 'Save to Google Drive, or use Chrome or Edge.'
            : 'Use Chrome or Edge to save straight to the file on your computer.'}
        </div>
      )}
      {bars && updateReady && (
        <div className="banner info" role="status">
          <p>A new version of Flowbook is ready.</p>
          <button onClick={() => void loadUpdate()}>Reload to update</button>
          <button className="link" onClick={() => useUi.getState().set({ updateReady: false })}>
            Later
          </button>
        </div>
      )}
      {error && (
        <div className="banner error" role="alert">
          <pre>{error}</pre>
          <button onClick={() => useUi.getState().set({ error: null })}>Dismiss</button>
        </div>
      )}
      {conflict && (
        <div className="banner warn" role="alert">
          <p>
            <strong>This file changed after you opened it.</strong> Someone else may have saved it.
            Choose what to do with your changes:
          </p>
          <div className="actions">
            <button onClick={() => void saveAs()}>Save mine as a copy</button>
            <button onClick={reloadTheirs}>Discard mine, load theirs</button>
            <button className="danger" onClick={() => void save({ force: true })}>
              Overwrite theirs
            </button>
          </div>
        </div>
      )}

      {doc ? (
        <>
          <main className="workspace">
            {bars && <StepBar />}
            <div className="canvas-column">
              {bars && <SheetHeader />}
              <Canvas />
            </div>
            <DetailsPanel />
          </main>
          <SheetTabs />
        </>
      ) : (
        <main className="main">
          <StartScreen onNeedFileInput={() => fileInput.current?.click()} />
        </main>
      )}

      <Tips />
      {diagnosticsOpen && <Diagnostics />}
      {settingsOpen && <Settings />}
      {shortcutsOpen && <ShortcutsHelp />}
      {shareOpen && <ShareDialog />}
      {exportOpen && <ExportDialog />}
      {summaryOpen && doc && (
        <SummaryDialog
          file={doc.file}
          forTeam
          onOpen={goTo}
          onClose={() => useUi.getState().set({ summaryOpen: false })}
        />
      )}
      {versionsOpen && doc && <VersionsDialog doc={doc} />}
      {templatesOpen && <TemplatesDialog />}
      {/* After the others, so they open on top. */}
      {leaving && <LeaveDialog answer={leaving.answer} />}
      {driveSave && <DriveSaveDialog name={driveSave.name} answer={driveSave.answer} />}
      <input
        ref={fileInput}
        type="file"
        accept=".flowbook,.xmind,application/json"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void openAnyInput(file);
        }}
      />
    </div>
  );
}

/**
 * Ctrl/Cmd+S to save (Shift for Save as), Ctrl/Cmd+O to open, Ctrl/Cmd+\ to hide the menus and
 * bars. Work even while typing.
 */
function useFileShortcuts(openFallback: () => void) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === 's') {
        event.preventDefault();
        // A label being typed is saved too.
        commitEditing();
        if (event.shiftKey) void saveAs();
        else void save();
      } else if (key === 'o') {
        event.preventDefault();
        void openAny(openFallback);
      } else if (key === '\\' && !document.querySelector('dialog[open]')) {
        event.preventDefault();
        toggleBars();
      }
    };
    // Before the label editor, which keeps its keys to itself.
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [openFallback]);
}

/** Keep a recovery copy of unsaved changes, and autosave to the file when that's possible. */
function useAutosaveAndRecovery() {
  const doc = useEditor((s) => s.doc);
  const saveState = useEditor((s) => s.saveState);
  const autosave = useUi((s) => s.autosave);
  const dirty = isDirty(doc);

  useEffect(() => {
    if (!doc || !dirty) return;
    const draftTimer = setTimeout(() => void keepDraft(doc), DRAFT_DELAY);
    const canAutosave = autosave && hasHome(doc) && (saveState === 'idle' || saveState === 'error');
    const saveTimer = canAutosave
      ? setTimeout(
          () => void save({ auto: true }),
          saveState === 'error' ? RETRY_DELAY : doc.drive ? DRIVE_AUTOSAVE_DELAY : AUTOSAVE_DELAY,
        )
      : undefined;
    return () => {
      clearTimeout(draftTimer);
      clearTimeout(saveTimer);
    };
  }, [doc, dirty, autosave, saveState]);
}
