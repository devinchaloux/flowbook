import type { SheetData } from '../format';

const statusLabels = {
  live: 'Live',
  draft: 'Draft',
  proposed: 'Proposed',
  deprecated: 'Deprecated',
} as const;

/** A sheet's title and metadata, as readers see it in the editor and the viewer. */
export function SheetMeta({
  sheet,
  back,
}: {
  sheet: SheetData;
  /** After following a link: return to the sheet it came from. */
  back?: { title: string; onClick: () => void };
}) {
  const { status, owner, lastReviewed, sourceUrl, summary } = sheet.metadata;
  return (
    <header className="sheet-header">
      <div className="sheet-title-row">
        {back && (
          <button className="back-link" onClick={back.onClick}>
            ← Back to {back.title}
          </button>
        )}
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
