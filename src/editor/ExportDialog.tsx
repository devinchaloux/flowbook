import { useEffect, useMemo, useRef, useState } from 'react';
import { parseFlowbook } from '../format';
import { saveExport } from '../files/fileAccess';
import { describeError, toFileText, userMessage } from '../files/fileActions';
import { exportFileName, sheetSvg, svgToPng } from '../export/imageExport';
import type { PdfOptions } from '../export/pdfExport';
import { makeDeliverable } from '../share/deliverable';
import { useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { PdfPreview } from './PdfPreview';
import { SheetChoice } from './SheetChoice';
import { useSheetChoice } from './useSheetChoice';

type Format = 'pdf' | 'png' | 'svg';
const formats: { id: Format; label: string; about: string }[] = [
  { id: 'pdf', label: 'PDF', about: 'To read, print or preview in Box.' },
  { id: 'png', label: 'PNG', about: 'A picture of one sheet, for slides and documents.' },
  { id: 'svg', label: 'SVG', about: 'A picture of one sheet that stays sharp at any size.' },
];
const fileTypes = {
  pdf: { description: 'PDF document', mime: 'application/pdf', extension: '.pdf' },
  png: { description: 'PNG image', mime: 'image/png', extension: '.png' },
  svg: { description: 'SVG image', mime: 'image/svg+xml', extension: '.svg' },
} as const;

/** Letter in the US and Canada, A4 everywhere else. */
const defaultPaper = (): 'letter' | 'a4' =>
  /^en-(US|CA)$|^es-US$|^fr-CA$/.test(navigator.language) ? 'letter' : 'a4';

/** Everything a file depends on. A new object whenever any of it changes. */
type Request = {
  file: ReturnType<typeof parseFlowbook>;
  state: PdfOptions['state'];
} & ({ kind: 'pdf'; options: PdfOptions } | { kind: 'picture'; sheetId: string });

type Made =
  | { kind: 'pdf'; request: Request; blob: Blob }
  | { kind: 'picture'; request: Request; svg: string; width: number; height: number };

async function make(request: Request): Promise<Made> {
  if (request.kind === 'pdf') {
    // The PDF code and its font load only when someone makes a PDF.
    const { makePdf } = await import('../export/pdfExport');
    return { kind: 'pdf', request, blob: await makePdf(request.file, request.options) };
  }
  const sheet = request.file.sheets.find((s) => s.id === request.sheetId)!;
  const { svg, drawing } = await sheetSvg(request.file, sheet, { kind: request.state });
  return { kind: 'picture', request, svg, width: drawing.width, height: drawing.height };
}

/** A tab left open across an update asks for code that is no longer there. */
function exportError(e: unknown): string {
  return /dynamically imported module|module script/i.test(String(e))
    ? 'Flowbook was updated since you opened it. Save your workbook, reload the page and try again.'
    : userMessage(e);
}

/** How long options may keep changing before the preview is drawn again. */
const PREVIEW_DELAY = 250;

/** Save a PDF of the chosen sheets, or a picture of one, with a preview of the result. */
export function ExportDialog() {
  const file = useEditor((s) => s.doc?.file);
  const activeSheetId = useEditor((s) => s.activeSheetId);
  const dialog = useRef<HTMLDialogElement>(null);
  const choice = useSheetChoice();
  const { sheetIds } = choice;
  const [format, setFormat] = useState<Format>('pdf');
  const [pictureOf, setPictureOf] = useState(activeSheetId ?? file?.sheets[0]?.id ?? '');
  const [state, setState] = useState<PdfOptions['state']>('open');
  const [pdf, setPdf] = useState({
    layout: 'split' as PdfOptions['layout'],
    paper: defaultPaper(),
    cover: true,
    contents: true,
    appendix: true,
    versionLabel: '',
  });
  const [status, setStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [made, setMade] = useState<Made | null>(null);
  const [previewError, setPreviewError] = useState<{ request: Request; text: string } | null>(null);

  useEffect(() => dialog.current?.showModal(), []);

  const isPdf = format === 'pdf';
  // PNG and SVG are the same drawing, so switching between them keeps the preview.
  const request = useMemo((): Request | null => {
    if (!file) return null;
    // Built from the same validated text a save would write.
    const data = parseFlowbook(toFileText(file));
    if (!isPdf) {
      // Cleaned up like any copy for clients, but keeping links to every sheet.
      const all = data.sheets.map((s) => s.id);
      const copy = makeDeliverable(data, all, { includeLogos: true });
      return { kind: 'picture', file: copy, sheetId: pictureOf, state };
    }
    if (sheetIds.length === 0) return null;
    return {
      kind: 'pdf',
      file: makeDeliverable(data, sheetIds, { includeLogos: true }),
      state,
      options: { ...pdf, state },
    };
  }, [file, isPdf, pictureOf, state, sheetIds, pdf]);

  useEffect(() => {
    if (!request) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      make(request)
        .then((next) => !cancelled && setMade(next))
        .catch((e: unknown) => {
          if (cancelled) return;
          setPreviewError({ request, text: exportError(e) });
          useEditor.getState().note(`Export preview failed: ${describeError(e)}`, 'error');
        });
    }, PREVIEW_DELAY);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [request]);

  if (!file) return null;

  async function save() {
    if (!request) return;
    setSaving(true);
    setStatus(null);
    try {
      // What the preview shows, unless an option changed a moment ago.
      const result = made?.request === request ? made : await make(request);
      const blob =
        result.kind === 'pdf'
          ? result.blob
          : format === 'svg'
            ? new Blob([result.svg], { type: 'image/svg+xml' })
            : await svgToPng(result.svg, result.width, result.height);
      const { workbook, sheets } = request.file;
      const sheet =
        request.kind === 'picture'
          ? sheets.find((s) => s.id === request.sheetId)
          : sheets.length === 1
            ? sheets[0]
            : undefined;
      const saved = await saveExport(
        blob,
        exportFileName([workbook.title, sheet?.title ?? ''], format),
        fileTypes[format],
      );
      if (saved) {
        setStatus(
          `${saved.downloaded ? 'Downloaded' : 'Saved'} “${saved.name}”.` +
            (isPdf ? ' In the client’s Box folder, it previews without downloading.' : ''),
        );
        useEditor.getState().note(`Exported "${saved.name}"`);
      }
    } catch (e) {
      setStatus(`Couldn’t export: ${exportError(e)}`);
      useEditor.getState().note(`Export failed: ${describeError(e)}`, 'error');
    } finally {
      setSaving(false);
    }
  }

  const check = (key: 'cover' | 'contents' | 'appendix', label: string, disabled = false) => (
    <label className="check">
      <input
        type="checkbox"
        checked={pdf[key]}
        disabled={disabled}
        onChange={(e) => setPdf({ ...pdf, [key]: e.target.checked })}
      />
      {label}
    </label>
  );
  const shown = made?.kind === (isPdf ? 'pdf' : 'picture') ? made : null;
  const failed = request && previewError?.request === request ? previewError.text : null;
  const drawing = !failed && request !== null && made?.request !== request;

  return (
    <dialog
      ref={dialog}
      className="settings export"
      onClose={() => useUi.getState().set({ exportOpen: false })}
      aria-label="Export"
    >
      <h2>Export</h2>
      <div className="export-columns">
        <div className="export-options">
          <div className="format-choice" role="radiogroup" aria-label="Format">
            {formats.map((f) => (
              <label key={f.id} className={format === f.id ? 'on' : ''}>
                <input
                  type="radio"
                  name="format"
                  checked={format === f.id}
                  onChange={() => {
                    setFormat(f.id);
                    setStatus(null);
                  }}
                />
                {f.label}
              </label>
            ))}
          </div>
          <p className="muted">{formats.find((f) => f.id === format)!.about}</p>

          {isPdf ? (
            <SheetChoice choice={choice} />
          ) : (
            <label>
              Sheet
              <select value={pictureOf} onChange={(e) => setPictureOf(e.target.value)}>
                {file.sheets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title || 'Untitled sheet'}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Steps
            <select value={state} onChange={(e) => setState(e.target.value as PdfOptions['state'])}>
              <option value="open">Everything open</option>
              <option value="clients">As clients first see it</option>
            </select>
          </label>
          {isPdf && (
            <>
              <label>
                Large sheets
                <select
                  value={pdf.layout}
                  onChange={(e) =>
                    setPdf({ ...pdf, layout: e.target.value as PdfOptions['layout'] })
                  }
                >
                  <option value="split">Split across pages, so text stays readable</option>
                  <option value="fit">Fit each sheet on one page (text can get tiny)</option>
                </select>
              </label>
              <label>
                Paper
                <select
                  value={pdf.paper}
                  onChange={(e) => setPdf({ ...pdf, paper: e.target.value as PdfOptions['paper'] })}
                >
                  <option value="letter">Letter</option>
                  <option value="a4">A4</option>
                </select>
              </label>
              <div className="export-extras">
                {check('cover', 'Cover page')}
                {check('contents', 'Contents', sheetIds.length < 2)}
                {check('appendix', 'Step details at the end')}
              </div>
              {pdf.cover && (
                <label>
                  Version on the cover (optional)
                  <input
                    value={pdf.versionLabel}
                    maxLength={80}
                    placeholder="For example: v2, for review"
                    onChange={(e) => setPdf({ ...pdf, versionLabel: e.target.value })}
                  />
                </label>
              )}
            </>
          )}
        </div>

        <section
          className={`export-preview${drawing ? ' drawing' : ''}`}
          aria-label="Preview"
          aria-busy={drawing}
        >
          {failed ? (
            <p className="field-error">{failed}</p>
          ) : !request ? (
            <p className="muted">Choose a sheet to see it here.</p>
          ) : !shown ? (
            <p className="muted">Drawing the preview…</p>
          ) : shown.kind === 'pdf' ? (
            <PdfPreview blob={shown.blob} />
          ) : (
            <img
              src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(shown.svg)}`}
              alt="Preview of the picture"
            />
          )}
        </section>
      </div>

      <div className="actions end">
        <p className="export-status" role="status">
          {status}
        </p>
        <button onClick={() => dialog.current?.close()}>Done</button>
        <button className="primary" onClick={() => void save()} disabled={saving || !request}>
          {saving ? 'Saving…' : `Save ${format.toUpperCase()}…`}
        </button>
      </div>
    </dialog>
  );
}
