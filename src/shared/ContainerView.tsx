import type { ReactNode } from 'react';
import type { FlowNodeData, LayoutDirection } from '../format';

/**
 * A group or swimlane, shared by the editor and the viewer. Open, it is a box drawn behind its
 * steps with its title on top (or down the side, for lanes in a left-to-right flow). Closed
 * (viewer only), it is a single summary step standing in for everything inside.
 */
export function ContainerView({
  node,
  direction,
  className = '',
  label,
  toggle,
  closed,
  children,
}: {
  node: FlowNodeData;
  direction: LayoutDirection;
  className?: string;
  /** Replaces the title (the editor puts its text box there). */
  label?: ReactNode;
  /** The open/close button, in the viewer. */
  toggle?: ReactNode;
  /** When closed: how many steps it holds. */
  closed?: { count: number };
  children?: ReactNode;
}) {
  const color = node.style?.color ?? 'neutral';
  const lane = node.containerStyle === 'lane';
  const title = label ?? (
    <span className="container-title">
      {node.label || (
        <span className="placeholder">{lane ? 'Untitled lane' : 'Untitled group'}</span>
      )}
    </span>
  );

  if (closed) {
    return (
      <div
        className={`shape shape-box container-summary color-${color} ${className}`.trim()}
        data-testid="node"
        data-node-id={node.id}
        data-node-type={node.type}
      >
        <div className="shape-tag">{lane ? 'Lane' : 'Group'}</div>
        <div className="shape-label">{title}</div>
        <div className="shape-meta">
          {closed.count} step{closed.count === 1 ? '' : 's'} inside
        </div>
        {toggle}
        {children}
      </div>
    );
  }

  const rail = lane && direction === 'right';
  return (
    <div
      className={`container container-${lane ? 'lane' : 'group'}${rail ? ' container-rail' : ''} color-${color} ${className}`.trim()}
      data-testid="container"
      data-node-id={node.id}
    >
      <div className="container-header">
        {title}
        {toggle}
      </div>
      {children}
    </div>
  );
}
