import { useEffect, useState } from 'react';
import { parseFlowbook, type FlowbookFile } from '../format';
import { decodeFragment } from '../share/link';
import { typefaceReady } from '../shared/typefaceFiles';
import { typefaceOf } from '../shared/typefaces';
import { documentPart } from './sheetHistory';
import { ViewerApp } from './ViewerApp';

/**
 * The read-only viewer. Its data comes from one of two places:
 * - an exported HTML file carries it in <script id="flowbook-data">;
 * - a view-only link carries it after the "#".
 */
const embeddedData = () => document.getElementById('flowbook-data')?.textContent?.trim();

async function readSnapshot(): Promise<FlowbookFile | null> {
  const embedded = embeddedData();
  if (embedded) return parseFlowbook(embedded);
  if (documentPart(location.hash)) return decodeFragment(location.hash);
  return null;
}

async function loadSnapshot(): Promise<FlowbookFile | null> {
  const file = await readSnapshot();
  await typefaceReady(typefaceOf(file?.workbook.theme));
  return file;
}

export function ViewerRoot() {
  const [state, setState] = useState<
    | { kind: 'loading' }
    | { kind: 'ready'; file: FlowbookFile }
    | { kind: 'empty' }
    | { kind: 'error'; message: string }
  >({ kind: 'loading' });

  useEffect(() => {
    const load = () =>
      loadSnapshot().then(
        (file) => setState(file ? { kind: 'ready', file } : { kind: 'empty' }),
        (e: unknown) =>
          setState({ kind: 'error', message: e instanceof Error ? e.message : String(e) }),
      );
    void load();
    // A different link pasted into this tab opens it. Moving between sheets also changes the
    // part after "#", but the document is the same.
    let shown = documentPart(location.hash);
    const onHashChange = () => {
      const next = documentPart(location.hash);
      if (next === shown || embeddedData()) return;
      shown = next;
      void load();
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  if (state.kind === 'ready') return <ViewerApp file={state.file} />;
  if (state.kind === 'loading') return null;
  return (
    <div className="viewer-message">
      <h1>{state.kind === 'empty' ? 'Nothing to show' : 'This diagram can’t be opened'}</h1>
      <p>
        {state.kind === 'empty'
          ? 'This page shows diagrams shared as view-only links, and this link has no diagram in it. Check that you copied the whole link.'
          : state.message}
      </p>
    </div>
  );
}
