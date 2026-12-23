import { useEffect, useRef, useState } from 'react';
import { parseFlowbook } from '../format';
import { saveExport } from '../files/fileAccess';
import { describeError, toFileText, userMessage } from '../files/fileActions';
import { makeDeliverable } from '../share/deliverable';
import { typefaceCss } from '../shared/typefaceFiles';
import { typefaceOf } from '../shared/typefaces';
import { assembleHtml, fetchViewerAssets, htmlFileName } from '../share/htmlExport';
import { encodeFragment, LONG_LINK, MAX_LINK, viewerUrl } from '../share/link';
import { useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { SheetChoice } from './SheetChoice';
import { useSheetChoice } from './useSheetChoice';

const appBase = () => new URL(import.meta.env.BASE_URL, location.origin).href;

/**
 * Share a read-only copy with a client: an interactive HTML file, or a view-only link.
 * Both are snapshots of the chosen sheets at this moment.
 */
export function ShareDialog() {
  const file = useEditor((s) => s.doc?.file);
  const dialog = useRef<HTMLDialogElement>(null);
  const choice = useSheetChoice();
  const { sheetIds } = choice;
  const [includeLogos, setIncludeLogos] = useState(true);
  const [link, setLink] = useState<{ url: string } | { error: string } | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => useUi.getState().set({ shareOpen: false });

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  /** The snapshot, built from the same validated text a save would write. */
  const snapshot = (logos: boolean) =>
    makeDeliverable(parseFlowbook(toFileText(file!)), sheetIds, { includeLogos: logos });

  // Keep the link (and its length) up to date with the choices.
  useEffect(() => {
    if (!file || sheetIds.length === 0) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      encodeFragment(makeDeliverable(parseFlowbook(toFileText(file)), sheetIds, { includeLogos }))
        .then((fragment) => !cancelled && setLink({ url: viewerUrl(appBase(), fragment) }))
        .catch((e: unknown) => !cancelled && setLink({ error: userMessage(e) }));
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [file, sheetIds, includeLogos]);

  if (!file) return null;
  const none = sheetIds.length === 0;
  const url = link && 'url' in link && !none ? link.url : null;

  async function saveHtml() {
    setBusy(true);
    setStatus(null);
    try {
      const data = snapshot(true);
      const typeface = typefaceOf(data.workbook.theme);
      const html = assembleHtml(
        await fetchViewerAssets(appBase()),
        data,
        typeface && (await typefaceCss(typeface)),
      );
      const saved = await saveExport(html, htmlFileName(data), {
        description: 'Web page',
        mime: 'text/html',
        extension: '.html',
      });
      if (saved) {
        setStatus(
          `${saved.downloaded ? 'Downloaded' : 'Saved'} “${saved.name}”. Put it in the client’s Box folder; they download it and open it in any browser.`,
        );
        useEditor.getState().note(`Exported "${saved.name}" (${sheetIds.length} sheet(s))`);
      }
    } catch (e) {
      setStatus(`Couldn’t export: ${userMessage(e)}`);
      useEditor.getState().note(`HTML export failed: ${describeError(e)}`, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setStatus('Link copied. Anyone with it can view these sheets; it can’t be taken back.');
    } catch {
      setStatus('Couldn’t copy automatically. Select the link above and copy it.');
    }
  }

  return (
    <dialog
      ref={dialog}
      className="settings share"
      onClose={close}
      aria-label="Share with a client"
    >
      <h2>Share with a client</h2>
      <p className="muted">
        Clients get a read-only copy they can explore: open and close branches, search and click
        steps for details. It’s a snapshot; after changes, share again.
      </p>

      <SheetChoice choice={choice} />

      <section>
        <h3>View-only link</h3>
        <p className="muted">
          The diagram is stored inside the link itself, not on any server. Best for one or a few
          sheets.
        </p>
        <label className="check">
          <input
            type="checkbox"
            checked={includeLogos}
            onChange={(e) => setIncludeLogos(e.target.checked)}
          />
          Include logos (they make the link longer)
        </label>
        {url && (
          <>
            <input
              className="link-box"
              readOnly
              value={url}
              aria-label="View-only link"
              onFocus={(e) => e.target.select()}
            />
            <p className={url.length > LONG_LINK ? 'field-error' : 'hint'}>
              {url.length.toLocaleString()} characters.
              {url.length > MAX_LINK
                ? ' Too long for browsers to open: send the HTML file instead.'
                : url.length > LONG_LINK
                  ? ' Long links can break in email and some chat apps. Try leaving logos out, fewer sheets, or the HTML file.'
                  : ''}
            </p>
          </>
        )}
        {link && 'error' in link && <p className="field-error">{link.error}</p>}
        <div className="actions">
          <button
            className="primary"
            onClick={() => void copyLink()}
            disabled={!url || url.length > MAX_LINK}
          >
            Copy link
          </button>
          <button
            onClick={() => url && window.open(url, '_blank', 'noopener')}
            disabled={!url || url.length > MAX_LINK}
          >
            Preview
          </button>
        </div>
      </section>

      <section>
        <h3>Interactive HTML file</h3>
        <p className="muted">
          One file that opens offline in any browser, with no account. Best for Box and for large
          workbooks.
        </p>
        <button className="primary" onClick={() => void saveHtml()} disabled={busy || none}>
          {busy ? 'Saving…' : 'Save HTML file…'}
        </button>
      </section>

      {status && (
        <p className="share-status" role="status">
          {status}
        </p>
      )}
      <div className="actions end">
        <button
          className="link to-export"
          onClick={() => useUi.getState().set({ shareOpen: false, exportOpen: true })}
        >
          Export a PDF or picture instead…
        </button>
        <button onClick={() => dialog.current?.close()}>Done</button>
      </div>
    </dialog>
  );
}
