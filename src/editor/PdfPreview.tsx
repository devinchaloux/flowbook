import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { describeError } from '../files/fileActions';
import { useEditor } from '../store/editorStore';

/** The PDF reader loads only when someone opens the preview. */
async function openPdf(blob: Blob) {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
}

/** The PDF that would be saved, a page at a time. */
export function PdfPreview({ blob }: { blob: Blob }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [wanted, setWanted] = useState(1);
  const [failed, setFailed] = useState(false);
  const pages = doc?.numPages ?? 0;
  // Fewer pages after an option changed: show the last one.
  const page = Math.min(wanted, Math.max(pages, 1));

  useEffect(() => {
    let gone = false;
    let close: (() => unknown) | undefined;
    openPdf(blob)
      .then(async (task) => {
        close = () => task.destroy();
        if (gone) return close();
        const opened = await task.promise;
        if (gone) return;
        setFailed(false);
        setDoc(opened);
      })
      .catch((e: unknown) => {
        if (gone) return;
        setFailed(true);
        useEditor.getState().note(`PDF preview failed: ${describeError(e)}`, 'warn');
      });
    return () => {
      gone = true;
      close?.();
    };
  }, [blob]);

  useEffect(() => {
    if (!doc) return;
    let gone = false;
    let stop: (() => void) | undefined;
    void (async () => {
      const sheet = await doc.getPage(page);
      const target = canvas.current;
      if (gone || !target) return;
      // Sharp at the size it's shown, whichever way the page is turned.
      const size = sheet.getViewport({ scale: 1 });
      const box = target.parentElement!.getBoundingClientRect();
      const fit = Math.min(box.width / size.width, box.height / size.height);
      const viewport = sheet.getViewport({ scale: fit * Math.max(window.devicePixelRatio, 1) });
      // Drawn aside first, so the page on screen doesn't blink.
      const draft = document.createElement('canvas');
      draft.width = Math.round(viewport.width);
      draft.height = Math.round(viewport.height);
      const task = sheet.render({ canvas: draft, viewport });
      stop = () => task.cancel();
      await task.promise;
      if (gone) return;
      target.width = draft.width;
      target.height = draft.height;
      target.style.width = `${size.width * fit}px`;
      target.getContext('2d')?.drawImage(draft, 0, 0);
      target.dataset.page = String(page);
    })().catch((e: unknown) => {
      if (!gone) useEditor.getState().note(`PDF preview failed: ${describeError(e)}`, 'warn');
    });
    return () => {
      gone = true;
      stop?.();
    };
  }, [doc, page]);

  if (failed)
    return <p className="muted">The preview couldn’t be shown. You can still save the PDF.</p>;
  return (
    <>
      <div className="preview-page">
        <canvas ref={canvas} role="img" aria-label={`Preview of page ${page}`} />
      </div>
      {pages > 0 && (
        <div className="preview-pages">
          <button
            className="icon-button"
            onClick={() => setWanted(page - 1)}
            disabled={page <= 1}
            aria-label="Previous page"
          >
            <ChevronLeft size={18} aria-hidden />
          </button>
          <span aria-live="polite">
            Page {page} of {pages}
          </span>
          <button
            className="icon-button"
            onClick={() => setWanted(page + 1)}
            disabled={page >= pages}
            aria-label="Next page"
          >
            <ChevronRight size={18} aria-hidden />
          </button>
        </div>
      )}
    </>
  );
}
