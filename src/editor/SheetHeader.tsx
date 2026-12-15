import { useActiveSheet } from '../store/editorStore';

const statusLabels = {
  live: 'Live',
  draft: 'Draft',
  proposed: 'Proposed',
  deprecated: 'Deprecated',
} as const;

/** The sheet's title and metadata, as readers will see it. Edited in the side panel. */
export function SheetHeader() {
  const sheet = useActiveSheet();
  if (!sheet) return null;
  const { status, owner, lastReviewed, sourceUrl, summary } = sheet.metadata;
  return (
    <header className="sheet-header">
      <div className="sheet-title-row">
        <h1>{sheet.title || 'Untitled sheet'}</h1>
        {status && <span className={`status status-${status}`}>{statusLabels[status]}</span>}
        {owner && <span className="meta">Owner: {owner}</span>}
        {lastReviewed && <span className="meta">Reviewed {lastReviewed}</span>}
        {sourceUrl && (
          <a className="meta" href={sourceUrl} target="_blank" rel="noreferrer noopener">
            Source
          </a>
        )}
      </div>
      {summary && <p className="summary">{summary}</p>}
    </header>
  );
}
