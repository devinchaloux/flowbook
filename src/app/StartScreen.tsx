import { Compass } from 'lucide-react';
import { useEffect, useState } from 'react';
import { listRecent, type RecentFile } from '../files/fileAccess';
import {
  discardDraft,
  newWorkbook,
  openFile,
  openRecentFile,
  recoverDraft,
} from '../files/fileActions';
import { listDrafts, type RecoveryDraft } from '../files/recovery';
import { useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { TeamTemplateButton, TemplateGallery } from '../templates/TemplateGallery';
import { openExample } from '../templates/templateActions';
import { installApp } from './installedApp';

export function StartScreen({ onNeedFileInput }: { onNeedFileInput: () => void }) {
  // Null until read, so a returning person never sees the welcome flash by.
  const [recent, setRecent] = useState<RecentFile[] | null>(null);
  const [drafts, setDrafts] = useState<RecoveryDraft[]>([]);
  const installable = useUi((s) => s.installable);

  const refresh = () => {
    listRecent()
      .then(setRecent)
      .catch(() => setRecent([]));
    listDrafts()
      .then(setDrafts)
      .catch(() => setDrafts([]));
  };
  useEffect(refresh, []);

  return (
    <section className="start">
      <h1>{recent?.length === 0 ? 'Welcome to Flowbook' : 'Open or start a workbook'}</h1>
      {recent?.length === 0 && (
        <p className="welcome">
          Map processes, HubSpot workflows and decision trees, then send clients a copy they can
          explore. A workbook is one file you keep on your computer, with a sheet for each diagram.
        </p>
      )}
      <div className="actions">
        <button className="primary" onClick={newWorkbook}>
          New workbook
        </button>
        <button onClick={() => void openFile().then((ok) => ok || onNeedFileInput())}>
          Open a file…
        </button>
        {recent?.length === 0 && (
          <button onClick={() => void openExample()}>
            <Compass size={15} aria-hidden />
            Explore an example
          </button>
        )}
      </div>
      {installable && (
        <p className="install">
          <button className="link" onClick={() => void installApp()}>
            Install Flowbook
          </button>{' '}
          <span className="muted">
            to open it in its own window, use it with no internet, and open <code>.flowbook</code>{' '}
            files by double-clicking them.
          </span>
        </p>
      )}

      {drafts.length > 0 && (
        <>
          <h2>Unsaved work</h2>
          <p className="muted">
            These changes were never saved, probably because a tab closed. Recover them or let them
            go.
          </p>
          <ul className="recent">
            {drafts.map((d) => (
              <li key={d.workbookId}>
                <strong>{d.title}</strong> <span className="muted">{whenOpened(d.at)}</span>{' '}
                <button className="link" onClick={() => void recoverDraft(d)}>
                  Recover
                </button>
                <button
                  className="link"
                  onClick={() => {
                    if (window.confirm(`Throw away the unsaved changes to "${d.title}"?`)) {
                      void discardDraft(d).then(refresh);
                    }
                  }}
                >
                  Discard
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {!!recent?.length && (
        <>
          <h2>Recent files</h2>
          <ul className="recent">
            {recent.map((item) => (
              <li key={`${item.name}-${item.openedAt}`}>
                <button className="link" onClick={() => void openRecentFile(item).finally(refresh)}>
                  {item.name}
                </button>
                <span className="muted">{whenOpened(item.openedAt)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <h2>Start from a template</h2>
      <TemplateGallery />
      <div className="muted team-templates">
        <span>
          Your team’s own templates are in the Box <strong>Templates</strong> folder.
        </span>
        <TeamTemplateButton />
      </div>
      <StartLog />
    </section>
  );
}

/** "Today, 2:05 PM", or "Dec 3, 2:05 PM". */
function whenOpened(at: number): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (date.toDateString() === new Date().toDateString()) return `Today, ${time}`;
  return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${time}`;
}

/** Errors from the start screen (e.g. a damaged file) also go to diagnostics. */
function StartLog() {
  const last = useEditor((s) => s.log.at(-1));
  return last?.level === 'error' ? (
    <p className="muted">See Help, Diagnostics for details.</p>
  ) : null;
}
