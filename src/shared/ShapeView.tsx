import { LockKeyhole } from 'lucide-react';
import type { ReactNode } from 'react';
import { stepKind, symbolOf, type FlowNodeData } from '../format';
import { hubspotSubline } from './hubspot';
import { iconFor } from './iconPaths';
import { Icon } from './icons';
import { SymbolOutline } from './SymbolOutline';
import { webLinkName } from './webLink';
import { defaultColor, nodeTypeInfo, shapeOf } from './theme';

/** Characters in a question that still fits in a diamond. */
const LONG_QUESTION = 36;
/** And in the circle of an on-page reference, before it needs the room an oval takes. */
const LONG_REFERENCE = 16;

/**
 * How a step looks, shared by the editor and the client viewer so both always match.
 * `label` replaces the label text (the editor puts its text box there); `children` go last.
 * With `onOpenLink`, the link to another sheet is a button that opens it, and a web link opens;
 * with `onOpenNotes`, so is the notes marker.
 */
export function ShapeView({
  node,
  number,
  linkTitle,
  internal = false,
  onOpenLink,
  onOpenNotes,
  className = '',
  label,
  children,
}: {
  node: FlowNodeData;
  /** Its step number, on sheets that show them. */
  number?: number;
  linkTitle?: string;
  /** The editor marks steps with internal notes; nothing a client sees does. */
  internal?: boolean;
  onOpenLink?: () => void;
  onOpenNotes?: () => void;
  className?: string;
  label?: ReactNode;
  children?: ReactNode;
}) {
  const shape = shapeOf(node.type);
  const color = node.style?.color ?? defaultColor(node.type);
  const tag = nodeTypeInfo[stepKind(node)].tag;
  const symbol = symbolOf(node);
  const icon = iconFor(node);
  const subline = hubspotSubline(node);
  // A diamond has no room for a long question: it gets flat ends, so the words stay inside.
  const long =
    (shape === 'diamond' && node.label.length > LONG_QUESTION) ||
    (symbol === 'onPage' && node.label.length > LONG_REFERENCE);
  const large = node.style?.textSize === 'large' ? ' text-large' : '';
  return (
    <div
      className={`shape ${symbol ? `shape-symbol symbol-${symbol}` : `shape-${shape}`}${long ? ' long' : ''} color-${color}${large} ${className}`.trim()}
      data-testid="node"
      data-node-id={node.id}
      data-node-type={node.type}
    >
      {symbol && <SymbolOutline key={symbol} symbol={symbol} />}
      {shape === 'diamond' && (
        <svg className="outline-bg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <polygon points={long ? '12,1 88,1 99,50 88,99 12,99 1,50' : '50,1 99,50 50,99 1,50'} />
        </svg>
      )}
      {tag && (
        <div className="shape-tag">
          {icon && <Icon name={icon} />}
          <span>{tag}</span>
          {subline && <span className="subline">· {subline}</span>}
        </div>
      )}
      {label ?? (
        <div className="shape-label">
          {node.label || <span className="placeholder">Untitled</span>}
        </div>
      )}
      {(node.details || linkTitle || node.url) && (
        <div className="shape-meta">
          {node.details &&
            (onOpenNotes ? (
              <button
                className="notes-link nodrag"
                title="Open the notes"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenNotes();
                }}
                onDoubleClick={(e) => e.stopPropagation()}
              >
                <Icon name="note" />
                Notes
              </button>
            ) : (
              <span title="Has notes">Notes</span>
            ))}
          {linkTitle &&
            (onOpenLink ? (
              <button
                className="sheet-link nodrag"
                title={`Open the sheet “${linkTitle}”`}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenLink();
                }}
                onDoubleClick={(e) => e.stopPropagation()}
              >
                → {linkTitle}
              </button>
            ) : (
              <span title={`Links to sheet: ${linkTitle}`}>→ {linkTitle}</span>
            ))}
          {node.url &&
            (onOpenLink ? (
              <a
                className="web-link nodrag"
                href={node.url}
                target="_blank"
                rel="noreferrer noopener"
                title={node.url}
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
              >
                ↗ {webLinkName(node.url)}
              </a>
            ) : (
              <span className="web-link">↗ {webLinkName(node.url)}</span>
            ))}
        </div>
      )}
      {number !== undefined && <div className="step-number">{number}</div>}
      {(node.openQuestion || internal) && (
        <div className="shape-flags">
          {internal && (
            <span className="flag-internal" title="Has internal notes. Clients never get them">
              <LockKeyhole size={10} aria-hidden />
            </span>
          )}
          {node.openQuestion && (
            <span className="flag-question" title={`Open question: ${node.openQuestion}`}>
              ?
            </span>
          )}
        </div>
      )}
      {children}
    </div>
  );
}
