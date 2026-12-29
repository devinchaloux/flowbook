import { SlidersHorizontal } from 'lucide-react';
import type { ReactNode } from 'react';
import type { SheetData } from '../format';
import { statusLabels } from './theme';

/** A sheet's title and metadata, as readers see it in the editor and the viewer. */
export function SheetMeta({
  sheet,
  back,
  onEdit,
  children,
}: {
  sheet: SheetData;
  /** In the editor: clicking the title opens the sheet's settings. */
  onEdit?: () => void;
  /** After following a link: return to the sheet it came from. */
  back?: { title: string; onClick: () => void };
  /** In the editor: the canvas's switches, at the end of the row. */
  children?: ReactNode;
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
        <h1>
          {onEdit ? (
            <button className="sheet-title-button" onClick={onEdit} title="Sheet settings">
              <span>{sheet.title || 'Untitled sheet'}</span>
              <SlidersHorizontal size={14} aria-hidden />
            </button>
          ) : (
            sheet.title || 'Untitled sheet'
          )}
        </h1>
        {status && <span className={`status status-${status}`}>{statusLabels[status]}</span>}
        {owner && <span className="meta">Owner: {owner}</span>}
        {lastReviewed && <span className="meta">Reviewed {lastReviewed}</span>}
        {sourceUrl && (
          <a className="meta" href={sourceUrl} target="_blank" rel="noreferrer noopener">
            Source
          </a>
        )}
      </div>
      {summary && (
        <p className="summary" title={onEdit && summary}>
          {summary}
        </p>
      )}
      {children}
    </header>
  );
}
