import { useEffect, useRef, useState } from 'react';
import {
  FlowbookFormatError,
  NodeType,
  SheetKind,
  SheetStatus,
  createSheet,
  createWorkbook,
  newId,
  parseFlowbook,
  serializeFlowbook,
  suggestedFileName,
  type FlowbookFile,
  type SheetData,
} from './format';
import {
  FileChangedError,
  forgetRecent,
  listRecent,
  openFromInput,
  openRecent,
  openWithPicker,
  saveAs,
  saveToHandle,
  supportsSaveInPlace,
  type OpenedFile,
  type RecentFile,
  type SavedFile,
} from './files/fileAccess';
import { describeError, diagnosticsReport, formatBytes, type LogEntry } from './diagnostics';

interface OpenDoc {
  file: FlowbookFile;
  fileName: string;
  handle?: FileSystemFileHandle;
  /** What we last read from or wrote to disk. Null for a workbook never saved. */
  diskText: string | null;
  dirty: boolean;
  savedAt?: Date;
}

const nodeTypeLabels: Record<NodeType, string> = {
  process: 'Process',
  decision: 'Decision',
  terminal: 'Start / end',
  note: 'Note',
  container: 'Container',
  'hubspot.trigger': 'HubSpot: enrollment trigger',
  'hubspot.branch': 'HubSpot: branch',
  'hubspot.delay': 'HubSpot: delay',
  'hubspot.action': 'HubSpot: action',
  'hubspot.goal': 'HubSpot: goal',
  'hubspot.end': 'HubSpot: end',
};

const sheetKindLabels: Record<SheetKind, string> = {
  flowchart: 'Flowchart',
  decisionTree: 'Decision tree',
  hubspotWorkflow: 'HubSpot workflow',
};

const statusLabels: Record<SheetStatus, string> = {
  live: 'Live',
  draft: 'Draft',
  proposed: 'Proposed',
  deprecated: 'Deprecated',
};

/** Fill required fields a user may have cleared while typing, so the file always validates. */
function toFileText(file: FlowbookFile): string {
  const copy = structuredClone(file);
  if (!copy.workbook.title.trim()) copy.workbook.title = 'Untitled workbook';
  return serializeFlowbook(copy);
}

function ms(start: number): string {
  return `${Math.round(performance.now() - start)} ms`;
}

export function App() {
  const [doc, setDoc] = useState<OpenDoc | null>(null);
  const [activeSheetId, setActiveSheetId] = useState<string | null>(null);
  const [recent, setRecent] = useState<RecentFile[]>([]);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<FileChangedError | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const note = (text: string, level: LogEntry['level'] = 'info') =>
    setLog((entries) => [...entries, { at: new Date(), level, text }]);

  const refreshRecent = () => {
    listRecent()
      .then(setRecent)
      .catch((e: unknown) => note(`Could not read recent files: ${describeError(e)}`, 'warn'));
  };

  useEffect(refreshRecent, []);

  // Warn before closing the tab with unsaved changes.
  useEffect(() => {
    if (!doc?.dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [doc?.dirty]);

  // Ctrl/Cmd+S to save, Ctrl/Cmd+O to open.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === 's') {
        event.preventDefault();
        if (event.shiftKey) void handleSaveAs();
        else void handleSave();
      } else if (key === 'o') {
        event.preventDefault();
        void handleOpen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const confirmDiscard = () =>
    !doc?.dirty || window.confirm('You have unsaved changes. Discard them?');

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof FlowbookFormatError ? e.message : describeError(e));
      note(describeError(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  function loadOpened(opened: OpenedFile, startedAt: number) {
    const file = parseFlowbook(opened.text);
    setDoc({
      file,
      fileName: opened.name,
      handle: opened.handle,
      diskText: opened.text,
      dirty: false,
    });
    setActiveSheetId(file.sheets[0]?.id ?? null);
    note(
      `Opened "${opened.name}" (${formatBytes(opened.size)}, ${file.sheets.length} sheets, ` +
        `modified ${new Date(opened.lastModified).toISOString()}) in ${ms(startedAt)}` +
        (opened.handle ? '' : ' (read-only copy: Save will download)'),
    );
  }

  function handleNew() {
    if (!confirmDiscard()) return;
    const file = createWorkbook();
    setDoc({ file, fileName: suggestedFileName(file.workbook.title), diskText: null, dirty: true });
    setActiveSheetId(file.sheets[0]?.id ?? null);
    setError(null);
    note('Created a new workbook');
  }

  async function handleOpen() {
    if (!confirmDiscard()) return;
    if (!supportsSaveInPlace) {
      fileInput.current?.click();
      return;
    }
    await run(async () => {
      const startedAt = performance.now();
      const opened = await openWithPicker();
      if (!opened) return;
      loadOpened(opened, startedAt);
      refreshRecent();
    });
  }

  async function handleOpenRecent(item: RecentFile) {
    if (!confirmDiscard()) return;
    await run(async () => {
      const startedAt = performance.now();
      try {
        const opened = await openRecent(item.handle);
        if (!opened) {
          note(`Permission to open "${item.name}" was not given`, 'warn');
          return;
        }
        loadOpened(opened, startedAt);
      } catch (e) {
        if (e instanceof DOMException && e.name === 'NotFoundError') {
          await forgetRecent(item.handle);
          throw new Error(
            `"${item.name}" was moved or deleted, so it was removed from recent files.`,
            {
              cause: e,
            },
          );
        }
        throw e;
      } finally {
        refreshRecent();
      }
    });
  }

  async function handleInputFile(file: File | undefined) {
    if (!file) return;
    await run(async () => {
      const startedAt = performance.now();
      loadOpened(await openFromInput(file), startedAt);
    });
    if (fileInput.current) fileInput.current.value = '';
  }

  function afterSave(text: string, saved: SavedFile, startedAt: number) {
    setDoc(
      (current) =>
        current && {
          ...current,
          fileName: saved.name,
          handle: saved.handle ?? current.handle,
          diskText: saved.downloaded ? current.diskText : text,
          dirty: false,
          savedAt: new Date(),
        },
    );
    note(
      saved.downloaded
        ? `Downloaded "${saved.name}" (this browser can't save back to the same file)`
        : `Saved "${saved.name}" in ${ms(startedAt)} (modified ${new Date(saved.lastModified).toISOString()})`,
    );
  }

  async function handleSave(force = false) {
    if (!doc) return;
    if (!doc.handle) return handleSaveAs();
    const handle = doc.handle;
    await run(async () => {
      const startedAt = performance.now();
      const text = toFileText(doc.file);
      try {
        const saved = await saveToHandle(handle, text, doc.diskText ?? '', force);
        setConflict(null);
        afterSave(text, saved, startedAt);
        refreshRecent();
      } catch (e) {
        if (e instanceof FileChangedError) {
          setConflict(e);
          note(
            `Save stopped: file content on disk changed since it was opened ` +
              `(disk modified ${new Date(e.diskLastModified).toISOString()})`,
            'warn',
          );
          return;
        }
        throw e;
      }
    });
  }

  async function handleSaveAs() {
    if (!doc) return;
    await run(async () => {
      const startedAt = performance.now();
      const text = toFileText(doc.file);
      const saved = await saveAs(text, suggestedFileName(doc.file.workbook.title));
      if (!saved) return;
      setConflict(null);
      afterSave(text, saved, startedAt);
      refreshRecent();
    });
  }

  function reloadTheirs() {
    if (!doc || !conflict) return;
    try {
      const file = parseFlowbook(conflict.diskText);
      setDoc({ ...doc, file, diskText: conflict.diskText, dirty: false });
      setActiveSheetId(file.sheets[0]?.id ?? null);
      setConflict(null);
      note('Discarded local changes and reloaded the version on disk');
    } catch (e) {
      setError(describeError(e));
    }
  }

  /** Apply an edit to the open workbook. */
  function edit(change: (file: FlowbookFile) => void) {
    setDoc((current) => {
      if (!current) return current;
      const file = structuredClone(current.file);
      change(file);
      file.workbook.updatedAt = new Date().toISOString();
      return { ...current, file, dirty: true };
    });
  }

  function editSheet(sheetId: string, change: (sheet: SheetData) => void) {
    edit((file) => {
      const sheet = file.sheets.find((s) => s.id === sheetId);
      if (sheet) change(sheet);
    });
  }

  const sheet = doc?.file.sheets.find((s) => s.id === activeSheetId) ?? doc?.file.sheets[0];

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          Flowbook <span className="tag">Phase 0 preview</span>
        </div>
        <div className="actions">
          <button onClick={handleNew} disabled={busy}>
            New
          </button>
          <button onClick={() => void handleOpen()} disabled={busy}>
            Open…
          </button>
          <button onClick={() => void handleSave()} disabled={busy || !doc}>
            Save
          </button>
          <button onClick={() => void handleSaveAs()} disabled={busy || !doc}>
            Save as…
          </button>
        </div>
        <div className="status" aria-live="polite">
          {doc && (
            <>
              <strong>{doc.fileName}</strong>{' '}
              {doc.dirty
                ? 'Unsaved changes'
                : doc.savedAt
                  ? `Saved ${doc.savedAt.toLocaleTimeString()}`
                  : 'No changes'}
            </>
          )}
        </div>
        <input
          ref={fileInput}
          type="file"
          accept=".flowbook,application/json"
          hidden
          onChange={(e) => void handleInputFile(e.target.files?.[0])}
        />
      </header>

      {!supportsSaveInPlace && (
        <div className="banner warn">
          This browser can’t save back to the same file, so Save downloads a copy instead. Use
          Chrome or Edge to save directly into your Box folder.
        </div>
      )}
      {error && (
        <div className="banner error" role="alert">
          <pre>{error}</pre>
          <button onClick={() => setError(null)}>Dismiss</button>
        </div>
      )}
      {conflict && (
        <div className="banner warn" role="alert">
          <p>
            <strong>This file changed after you opened it.</strong> Someone else may have saved it.
            Choose what to do with your changes:
          </p>
          <div className="actions">
            <button onClick={() => void handleSaveAs()}>Save mine as a copy</button>
            <button onClick={reloadTheirs}>Discard mine, load theirs</button>
            <button className="danger" onClick={() => void handleSave(true)}>
              Overwrite theirs
            </button>
          </div>
        </div>
      )}

      <main className="main">
        {!doc ? (
          <section className="start">
            <h1>Open or start a workbook</h1>
            <p>
              A workbook is one <code>.flowbook</code> file holding many sheets. Keep it in your Box
              folder and open it here.
            </p>
            <div className="actions">
              <button className="primary" onClick={handleNew}>
                New workbook
              </button>
              <button onClick={() => void handleOpen()}>Open a file…</button>
            </div>
            {recent.length > 0 && (
              <>
                <h2>Recent files</h2>
                <ul className="recent">
                  {recent.map((item) => (
                    <li key={`${item.name}-${item.openedAt}`}>
                      <button className="link" onClick={() => void handleOpenRecent(item)}>
                        {item.name}
                      </button>
                      <span className="muted">
                        {' '}
                        opened {new Date(item.openedAt).toLocaleString()}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        ) : (
          <section className="editor">
            <div className="workbook-fields">
              <label>
                Workbook title
                <input
                  value={doc.file.workbook.title}
                  onChange={(e) => edit((f) => (f.workbook.title = e.target.value))}
                />
              </label>
              <label>
                Client
                <input
                  value={doc.file.workbook.client}
                  onChange={(e) => edit((f) => (f.workbook.client = e.target.value))}
                />
              </label>
            </div>

            {sheet && <SheetPanel sheet={sheet} onEdit={(change) => editSheet(sheet.id, change)} />}

            <nav className="sheet-tabs" aria-label="Sheets">
              {doc.file.sheets.map((s) => (
                <button
                  key={s.id}
                  className={s.id === sheet?.id ? 'tab active' : 'tab'}
                  onClick={() => setActiveSheetId(s.id)}
                  onDoubleClick={() => {
                    const title = window.prompt('Rename sheet', s.title)?.trim();
                    if (title) editSheet(s.id, (x) => (x.title = title));
                  }}
                  title="Double-click to rename"
                >
                  {s.title}
                </button>
              ))}
              <button
                className="tab add"
                aria-label="Add sheet"
                onClick={() => {
                  const created = createSheet(`Sheet ${doc.file.sheets.length + 1}`);
                  edit((f) => f.sheets.push(created));
                  setActiveSheetId(created.id);
                }}
              >
                +
              </button>
            </nav>
          </section>
        )}
      </main>

      <details className="diagnostics">
        <summary>Diagnostics ({log.length})</summary>
        <div className="actions">
          <button
            onClick={() => {
              void navigator.clipboard
                .writeText(diagnosticsReport(log))
                .then(() => note('Copied diagnostics to the clipboard'));
            }}
          >
            Copy diagnostics
          </button>
        </div>
        <ol className="log">
          {log.map((entry, i) => (
            <li key={i} className={entry.level}>
              <time>{entry.at.toLocaleTimeString()}</time> {entry.text}
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}

function SheetPanel({
  sheet,
  onEdit,
}: {
  sheet: SheetData;
  onEdit: (change: (sheet: SheetData) => void) => void;
}) {
  const [label, setLabel] = useState('');
  const [type, setType] = useState<NodeType>('process');

  function addNode() {
    const text = label.trim();
    if (!text) return;
    onEdit((s) => {
      const previous = s.nodes.at(-1);
      const node = {
        id: newId(),
        type,
        label: text,
        details: '',
        position: { x: 0, y: s.nodes.length * 120 },
      };
      s.nodes.push(node);
      // Connect to the previous node so test files have connectors too.
      if (previous) s.edges.push({ id: newId(), source: previous.id, target: node.id });
    });
    setLabel('');
  }

  return (
    <div className="sheet-panel">
      <div className="sheet-fields">
        <label>
          Kind
          <select
            value={sheet.kind}
            onChange={(e) => onEdit((s) => (s.kind = e.target.value as SheetKind))}
          >
            {SheetKind.options.map((k) => (
              <option key={k} value={k}>
                {sheetKindLabels[k]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Status
          <select
            value={sheet.metadata.status ?? ''}
            onChange={(e) =>
              onEdit((s) => {
                const value = e.target.value as SheetStatus | '';
                if (value) s.metadata.status = value;
                else delete s.metadata.status;
              })
            }
          >
            <option value="">Not set</option>
            {SheetStatus.options.map((k) => (
              <option key={k} value={k}>
                {statusLabels[k]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <p className="muted">
        The diagram canvas arrives in Phase 1. For now, add steps as a list to test saving.
      </p>
      <ol className="node-list">
        {sheet.nodes.map((n) => (
          <li key={n.id}>
            <span className="node-type">{nodeTypeLabels[n.type]}</span> {n.label}
            <button
              className="link"
              aria-label={`Delete ${n.label}`}
              onClick={() =>
                onEdit((s) => {
                  s.nodes = s.nodes.filter((x) => x.id !== n.id);
                  s.edges = s.edges.filter((e) => e.source !== n.id && e.target !== n.id);
                })
              }
            >
              Delete
            </button>
          </li>
        ))}
      </ol>
      <form
        className="add-node"
        onSubmit={(e) => {
          e.preventDefault();
          addNode();
        }}
      >
        <select value={type} onChange={(e) => setType(e.target.value as NodeType)}>
          {NodeType.options.map((t) => (
            <option key={t} value={t}>
              {nodeTypeLabels[t]}
            </option>
          ))}
        </select>
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Step label" />
        <button type="submit">Add step</button>
      </form>
    </div>
  );
}
