import { useEffect, useState } from 'react';
import { parseFlowbook, type FlowbookFile } from '../format';
import { decodeFragment } from '../share/link';
import { ViewerApp } from './ViewerApp';

/**
 * The read-only viewer. Its data comes from one of two places:
 * - an exported HTML file carries it in <script id="flowbook-data">;
 * - a view-only link carries it after the "#".
 */
async function loadSnapshot(): Promise<FlowbookFile | null> {
  const embedded = document.getElementById('flowbook-data')?.textContent?.trim();
  if (embedded) return parseFlowbook(embedded);
  if (location.hash.length > 1) return decodeFragment(location.hash);
  return null;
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
    window.addEventListener('hashchange', load);
    return () => window.removeEventListener('hashchange', load);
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
