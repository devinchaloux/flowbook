import { supportsSaveInPlace } from '../files/fileAccess';
import { useEditor, type LogEntry } from '../store/editorStore';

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

export function Diagnostics() {
  const log = useEditor((s) => s.log);
  return (
    <details className="diagnostics">
      <summary>Diagnostics ({log.length})</summary>
      <div className="actions">
        <button
          onClick={() =>
            void navigator.clipboard
              .writeText(diagnosticsReport(log))
              .then(() => useEditor.getState().note('Copied diagnostics to the clipboard'))
          }
        >
          Copy diagnostics
        </button>
        <a
          href={`${import.meta.env.BASE_URL}third-party-notices.txt`}
          target="_blank"
          rel="noreferrer"
        >
          Third-party notices
        </a>
      </div>
      <ol className="log">
        {log.map((entry, i) => (
          <li key={i} className={entry.level}>
            <time>{entry.at.toLocaleTimeString()}</time> {entry.text}
          </li>
        ))}
      </ol>
    </details>
  );
}
