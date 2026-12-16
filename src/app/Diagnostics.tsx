import { useEffect, useRef } from 'react';
import { supportsSaveInPlace } from '../files/fileAccess';
import { useEditor, type LogEntry } from '../store/editorStore';
import { useUi } from '../store/uiStore';

/** Plain-text report for pasting into a chat or ticket. Holds no workbook content. */
function diagnosticsReport(log: LogEntry[]): string {
  return [
    'Flowbook diagnostics',
    `App build: ${__APP_BUILD__}`,
    `Browser: ${navigator.userAgent}`,
    `Save in place supported: ${supportsSaveInPlace ? 'yes' : 'no'}`,
    '',
    ...log.map((e) => `${e.at.toISOString()} [${e.level}] ${e.text}`),
  ].join('\n');
}

/** Help → Diagnostics: what the app did this session, to copy into a support request. */
export function Diagnostics() {
  const log = useEditor((s) => s.log);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog
      ref={dialog}
      className="diagnostics"
      aria-label="Diagnostics"
      onClose={() => useUi.getState().set({ diagnosticsOpen: false })}
    >
      <h2>Diagnostics</h2>
      <p className="muted">
        What Flowbook did in this tab. The report holds no workbook content, so it is safe to paste
        into a support request.
      </p>
      {log.length ? (
        <ol className="log">
          {log.map((entry, i) => (
            <li key={i} className={entry.level}>
              <time>{entry.at.toLocaleTimeString()}</time> {entry.text}
            </li>
          ))}
        </ol>
      ) : (
        <p>Nothing logged yet.</p>
      )}
      <div className="actions end">
        <button
          onClick={() =>
            void navigator.clipboard
              .writeText(diagnosticsReport(log))
              .then(() => useEditor.getState().note('Copied diagnostics to the clipboard'))
          }
        >
          Copy diagnostics
        </button>
        <button className="primary" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </div>
    </dialog>
  );
}
