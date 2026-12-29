import { useEffect, useRef, useState } from 'react';
import { restoreVersion, sizeOfWorkbook } from '../files/fileActions';
import { listVersions, versionText, type Version } from '../files/versions';
import { parseFlowbook } from '../format';
import { sameWorkbook, type OpenDoc } from '../store/editorStore';
import { useUi } from '../store/uiStore';

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

/** "Today, 2:05 PM", "Yesterday, 2:05 PM" or "Tue, Dec 3, 2:05 PM". */
function whenOf(at: number): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === new Date().toDateString()) return `Today, ${time}`;
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday, ${time}`;
  const day = date.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  return `${day}, ${time}`;
}

/** What tells a version apart from the workbook now: "2 sheets, 14 steps (3 fewer than now)". */
function aboutOf(version: Version, now: { sheets: number; steps: number }): string {
  const more = version.steps - now.steps;
  const compared = more ? ` (${Math.abs(more)} ${more > 0 ? 'more' : 'fewer'} than now)` : '';
  return `${count(version.sheets, 'sheet')}, ${count(version.steps, 'step')}${compared}`;
}

/** File → Earlier versions: go back to how the workbook was, even before it was last opened. */
export function VersionsDialog({ doc }: { doc: OpenDoc }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [versions, setVersions] = useState<Version[] | null>(null);
  useEffect(() => dialog.current?.showModal(), []);

  const id = doc.file.workbook.id;
  const [opened] = useState(doc);
  useEffect(() => {
    const read = async () => {
      const list = await listVersions(id);
      // The newest is usually the workbook as it is now, which is nowhere to go back to.
      const newest = list[0] && (await versionText(id, list[0].at));
      if (newest && sameWorkbook(parseFlowbook(newest), opened.file)) list.shift();
      setVersions(list);
    };
    read().catch(() => setVersions([]));
  }, [id, opened]);

  const now = sizeOfWorkbook(doc.file);
  return (
    <dialog
      ref={dialog}
      className="versions"
      aria-labelledby="versions-title"
      onClose={() => useUi.getState().set({ versionsOpen: false })}
    >
      <h2 id="versions-title">Earlier versions</h2>
      <p className="muted">
        Flowbook keeps a version about every ten minutes while you work, in this browser only, for
        60 days.
      </p>
      {versions?.length === 0 && (
        <p>There are none yet. They appear here once you’ve changed the workbook.</p>
      )}
      {!!versions?.length && (
        <ul className="version-list">
          {versions.map((v) => {
            const when = whenOf(v.at);
            return (
              <li key={v.at}>
                <div>
                  <strong>{when}</strong>
                  <span className="muted">
                    {aboutOf(v, now)}
                    {v.fileName !== doc.fileName && ` · in “${v.fileName}”`}
                  </span>
                </div>
                <button
                  aria-label={`Go back to ${when}`}
                  onClick={() =>
                    void restoreVersion(
                      v.at,
                      when.replace(/^(Today|Yesterday)/, (d) => d.toLowerCase()),
                    ).then(() => dialog.current?.close())
                  }
                >
                  Go back to this
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="actions">
        <button onClick={() => dialog.current?.close()}>Close</button>
      </div>
    </dialog>
  );
}
