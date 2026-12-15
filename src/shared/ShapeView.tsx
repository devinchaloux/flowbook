import type { ReactNode } from 'react';
import type { FlowNodeData } from '../format';
import { defaultColor, nodeTypeInfo, shapeOf } from './theme';

/**
 * How a step looks, shared by the editor and the client viewer so both always match.
 * `label` replaces the label text (the editor puts its text box there); `children` go last.
 */
export function ShapeView({
  node,
  linkTitle,
  className = '',
  label,
  children,
}: {
  node: FlowNodeData;
  linkTitle?: string;
  className?: string;
  label?: ReactNode;
  children?: ReactNode;
}) {
  const shape = shapeOf(node.type);
  const color = node.style?.color ?? defaultColor(node.type);
  const tag = nodeTypeInfo[node.type].tag;
  return (
    <div
      className={`shape shape-${shape} color-${color} ${className}`.trim()}
      data-testid="node"
      data-node-id={node.id}
      data-node-type={node.type}
    >
      {shape === 'diamond' && (
        <svg className="diamond-bg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <polygon points="50,1 99,50 50,99 1,50" />
        </svg>
      )}
      {tag && <div className="shape-tag">HubSpot · {tag}</div>}
      {label ?? (
        <div className="shape-label">
          {node.label || <span className="placeholder">Untitled</span>}
        </div>
      )}
      {(node.details || linkTitle) && (
        <div className="shape-meta">
          {node.details && <span title="Has notes">Notes</span>}
          {linkTitle && <span title={`Links to sheet: ${linkTitle}`}>→ {linkTitle}</span>}
        </div>
      )}
      {children}
    </div>
  );
}
