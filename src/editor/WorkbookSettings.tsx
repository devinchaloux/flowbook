import { useEffect, useRef, useState } from 'react';
import type { WorkbookData } from '../format';
import { useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';

const MAX_LOGO_SIDE = 400;

/** Shrink an uploaded logo to a small PNG data URI so it fits in the workbook file. */
async function logoToDataUri(file: File): Promise<string> {
  if (file.type === 'image/svg+xml') {
    const text = await file.text();
    return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(text)))}`;
  }
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_LOGO_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

export function WorkbookSettings() {
  const workbook = useEditor((s) => s.doc?.file.workbook);
  const [error, setError] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => useUi.getState().set({ settingsOpen: false });

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  if (!workbook) return null;
  const edit = (field: string, change: (w: WorkbookData) => void) =>
    useEditor.getState().edit((f) => change(f.workbook), { merge: `workbook:${field}` });

  return (
    <dialog ref={dialog} className="settings" onClose={close} aria-label="Workbook settings">
      <h2>Workbook settings</h2>
      <label>
        Title
        <input
          value={workbook.title}
          onChange={(e) => edit('title', (w) => (w.title = e.target.value))}
        />
      </label>
      <label>
        Client
        <input
          value={workbook.client}
          onChange={(e) => edit('client', (w) => (w.client = e.target.value))}
        />
      </label>
      <label>
        Description
        <textarea
          rows={3}
          value={workbook.description}
          onChange={(e) => edit('description', (w) => (w.description = e.target.value))}
        />
      </label>
      <div className="logo-field">
        <span>Client logo</span>
        {workbook.clientLogo ? (
          <img src={workbook.clientLogo} alt="Client logo" className="logo-preview" />
        ) : (
          <span className="muted">None. Shown on the client view and PDF cover.</span>
        )}
        <div className="actions">
          <label className="button">
            {workbook.clientLogo ? 'Replace…' : 'Upload…'}
            <input
              type="file"
              accept="image/png,image/jpeg,image/svg+xml,image/webp"
              hidden
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                try {
                  const uri = await logoToDataUri(file);
                  if (uri.length > 1_000_000)
                    throw new Error('That image is too large. Use one under about 700 KB.');
                  setError(null);
                  edit('logo', (w) => (w.clientLogo = uri));
                } catch (err) {
                  setError(err instanceof Error ? err.message : String(err));
                }
              }}
            />
          </label>
          {workbook.clientLogo && (
            <button onClick={() => edit('logo', (w) => delete w.clientLogo)}>Remove</button>
          )}
        </div>
        {error && <span className="field-error">{error}</span>}
      </div>
      <div className="actions end">
        <button className="primary" onClick={() => dialog.current?.close()}>
          Done
        </button>
      </div>
    </dialog>
  );
}
