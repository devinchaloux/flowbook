import { useEffect, useMemo, useRef, useState } from 'react';
import { parseFlowbook } from '../format';
import { saveExport } from '../files/fileAccess';
import { describeError, toFileText, userMessage } from '../files/fileActions';
import { exportFileName, sheetImage, type ImageFormat } from '../export/imageExport';
import type { ExportState } from '../export/sheetDrawing';
import { makeDeliverable } from '../share/deliverable';
import { assembleHtml, fetchViewerAssets, htmlFileName } from '../share/htmlExport';
import { encodeFragment, LONG_LINK, MAX_LINK, viewerUrl } from '../share/link';
import { useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';

type Scope = 'workbook' | 'sheet' | 'choose';

/** Letter in the US and Canada, A4 everywhere else. */
const defaultPaper = (): 'letter' | 'a4' =>
  /^en-(US|CA)$|^es-US$|^fr-CA$/.test(navigator.language) ? 'letter' : 'a4';

const appBase = () => new URL(import.meta.env.BASE_URL, location.origin).href;

/**
 * Share a read-only copy with a client: an interactive HTML file, or a view-only link.
 * Both are snapshots of the chosen sheets at this moment.
 */
export function ShareDialog() {
  const file = useEditor((s) => s.doc?.file);
  const activeSheetId = useEditor((s) => s.activeSheetId);
  const dialog = useRef<HTMLDialogElement>(null);
  const [scope, setScope] = useState<Scope>('workbook');
  const [chosen, setChosen] = useState<Set<string>>(
    () => new Set(activeSheetId ? [activeSheetId] : []),
  );
  const [includeLogos, setIncludeLogos] = useState(true);
  const [link, setLink] = useState<{ url: string } | { error: string } | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [imageState, setImageState] = useState<ExportState['kind']>('open');
  const [pdf, setPdf] = useState({
    layout: 'split' as 'fit' | 'split',
    paper: defaultPaper(),
    cover: true,
    contents: true,
    appendix: true,
    state: 'open' as 'open' | 'clients',
    versionLabel: '',
  });
  const close = () => useUi.getState().set({ shareOpen: false });

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const sheetIds = useMemo(() => {
    if (!file) return [];
    if (scope === 'workbook') return file.sheets.map((s) => s.id);
    if (scope === 'sheet') return activeSheetId ? [activeSheetId] : [];
    return file.sheets.filter((s) => chosen.has(s.id)).map((s) => s.id);
  }, [file, scope, activeSheetId, chosen]);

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
  const drafts = file.sheets.filter(
    (s) =>
      sheetIds.includes(s.id) &&
      (s.metadata.status === 'draft' || s.metadata.status === 'deprecated'),
  );
  const url = link && 'url' in link && !none ? link.url : null;

  async function saveHtml() {
    setBusy(true);
    setStatus(null);
    try {
      const data = snapshot(true);
      const html = assembleHtml(await fetchViewerAssets(appBase()), data);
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

  async function savePdf() {
    setBusy(true);
    setStatus('Making the PDF…');
    try {
      const data = snapshot(true);
      // The PDF code and its font load only when someone makes a PDF.
      const { makePdf } = await import('../export/pdfExport');
      const blob = await makePdf(data, pdf);
      const saved = await saveExport(
        blob,
        exportFileName(
          [data.workbook.title, data.sheets.length === 1 ? data.sheets[0]!.title : ''],
          'pdf',
        ),
        { description: 'PDF document', mime: 'application/pdf', extension: '.pdf' },
      );
      setStatus(
        saved
          ? `${saved.downloaded ? 'Downloaded' : 'Saved'} “${saved.name}”. Put it in the client’s Box folder, where it previews without downloading.`
          : null,
      );
      if (saved) {
        useEditor.getState().note(`Exported "${saved.name}" (${sheetIds.length} sheet(s))`);
      }
    } catch (e) {
      setStatus(`Couldn’t make the PDF: ${userMessage(e)}`);
      useEditor.getState().note(`PDF export failed: ${describeError(e)}`, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function saveImage(format: ImageFormat) {
    const sheet = file!.sheets.find((s) => s.id === activeSheetId);
    if (!sheet) return;
    setBusy(true);
    setStatus(null);
    try {
      const data = parseFlowbook(toFileText(file!));
      const copy = data.sheets.find((s) => s.id === sheet.id)!;
      const state: ExportState = imageState === 'clients' ? { kind: 'clients' } : { kind: 'open' };
      const blob = await sheetImage(data, copy, state, format);
      const saved = await saveExport(
        blob,
        exportFileName([data.workbook.title, copy.title], format),
        format === 'png'
          ? { description: 'PNG image', mime: 'image/png', extension: '.png' }
          : { description: 'SVG image', mime: 'image/svg+xml', extension: '.svg' },
      );
      if (saved) {
        setStatus(`${saved.downloaded ? 'Downloaded' : 'Saved'} “${saved.name}”.`);
        useEditor.getState().note(`Exported "${saved.name}"`);
      }
    } catch (e) {
      setStatus(`Couldn’t export: ${userMessage(e)}`);
      useEditor.getState().note(`Image export failed: ${describeError(e)}`, 'error');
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

      <fieldset>
        <legend>What to include</legend>
        <label className="check">
          <input
            type="radio"
            name="scope"
            checked={scope === 'workbook'}
            onChange={() => setScope('workbook')}
          />
          Whole workbook ({file.sheets.length} sheet{file.sheets.length === 1 ? '' : 's'})
        </label>
        <label className="check">
          <input
            type="radio"
            name="scope"
            checked={scope === 'sheet'}
            onChange={() => setScope('sheet')}
          />
          This sheet only
        </label>
        {file.sheets.length > 1 && (
          <label className="check">
            <input
              type="radio"
              name="scope"
              checked={scope === 'choose'}
              onChange={() => setScope('choose')}
            />
            Choose sheets
          </label>
        )}
        {scope === 'choose' && (
          <div className="sheet-choices">
            {file.sheets.map((s) => (
              <label key={s.id} className="check">
                <input
                  type="checkbox"
                  checked={chosen.has(s.id)}
                  onChange={(e) => {
                    const next = new Set(chosen);
                    if (e.target.checked) next.add(s.id);
                    else next.delete(s.id);
                    setChosen(next);
                  }}
                />
                {s.title || 'Untitled sheet'}
              </label>
            ))}
          </div>
        )}
        {none && <p className="field-error">Choose at least one sheet.</p>}
        {drafts.length > 0 && (
          <p className="hint">
            Marked {drafts.map((s) => `“${s.title}” ${s.metadata.status}`).join(', ')}. Clients will
            see that status.
          </p>
        )}
      </fieldset>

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
          <button onClick={() => void copyLink()} disabled={!url || url.length > MAX_LINK}>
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
        <h3>PDF</h3>
        <p className="muted">
          For reading, printing and Box previews. Diagrams stay sharp when zoomed. Each sheet starts
          on its own page.
        </p>
        <div className="pdf-options">
          <label>
            Large sheets
            <select
              value={pdf.layout}
              onChange={(e) => setPdf({ ...pdf, layout: e.target.value as 'fit' | 'split' })}
            >
              <option value="split">Split across pages, so text stays readable</option>
              <option value="fit">Fit each sheet on one page (text can get tiny)</option>
            </select>
          </label>
          <label>
            Paper
            <select
              value={pdf.paper}
              onChange={(e) => setPdf({ ...pdf, paper: e.target.value as 'letter' | 'a4' })}
            >
              <option value="letter">Letter</option>
              <option value="a4">A4</option>
            </select>
          </label>
          <label>
            Steps
            <select
              value={pdf.state}
              onChange={(e) => setPdf({ ...pdf, state: e.target.value as 'open' | 'clients' })}
            >
              <option value="open">Everything open</option>
              <option value="clients">As clients first see it</option>
            </select>
          </label>
        </div>
        <div className="choice-row">
          <label className="check">
            <input
              type="checkbox"
              checked={pdf.cover}
              onChange={(e) => setPdf({ ...pdf, cover: e.target.checked })}
            />
            Cover page
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={pdf.contents}
              disabled={sheetIds.length < 2}
              onChange={(e) => setPdf({ ...pdf, contents: e.target.checked })}
            />
            Contents
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={pdf.appendix}
              onChange={(e) => setPdf({ ...pdf, appendix: e.target.checked })}
            />
            Step details at the end
          </label>
        </div>
        {pdf.cover && (
          <label className="version-label">
            Version on the cover (optional)
            <input
              value={pdf.versionLabel}
              maxLength={80}
              placeholder="For example: v2, for review"
              onChange={(e) => setPdf({ ...pdf, versionLabel: e.target.value })}
            />
          </label>
        )}
        <button className="primary" onClick={() => void savePdf()} disabled={busy || none}>
          {busy ? 'Saving…' : 'Save PDF…'}
        </button>
      </section>

      <section>
        <h3>Picture of this sheet</h3>
        <p className="muted">
          A PNG for slides and documents, or an SVG that stays sharp at any size. It shows “
          {file.sheets.find((s) => s.id === activeSheetId)?.title || 'Untitled sheet'}”, whatever is
          chosen above.
        </p>
        <div className="choice-row" role="radiogroup" aria-label="Steps in the picture">
          <label className="check">
            <input
              type="radio"
              name="image-state"
              checked={imageState === 'open'}
              onChange={() => setImageState('open')}
            />
            Everything open
          </label>
          <label className="check">
            <input
              type="radio"
              name="image-state"
              checked={imageState === 'clients'}
              onChange={() => setImageState('clients')}
            />
            As clients first see it
          </label>
        </div>
        <div className="actions">
          <button onClick={() => void saveImage('png')} disabled={busy || !activeSheetId}>
            Save PNG…
          </button>
          <button onClick={() => void saveImage('svg')} disabled={busy || !activeSheetId}>
            Save SVG…
          </button>
        </div>
      </section>

      {status && (
        <p className="share-status" role="status">
          {status}
        </p>
      )}
      <div className="actions end">
        <button onClick={() => dialog.current?.close()}>Done</button>
      </div>
    </dialog>
  );
}
