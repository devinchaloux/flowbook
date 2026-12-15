import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { memo } from 'react';
import type { FlowNodeData } from '../format';
import { useEditor } from '../store/editorStore';
import { LabelEditor } from './LabelEditor';
import { defaultColor, nodeTypeInfo, shapeOf } from './theme';

export type ShapeNodeData = { node: FlowNodeData; linkTitle?: string };
export type ShapeFlowNode = Node<ShapeNodeData, 'shape'>;

export const ShapeNode = memo(function ShapeNode({ id, data, selected }: NodeProps<ShapeFlowNode>) {
  const editing = useEditor((s) => s.editing?.kind === 'node' && s.editing.id === id);
  const { node, linkTitle } = data;
  const shape = shapeOf(node.type);
  const color = node.style?.color ?? defaultColor(node.type);
  const tag = nodeTypeInfo[node.type].tag;

  return (
    <div
      className={`shape shape-${shape} color-${color}${selected ? ' selected' : ''}${editing ? ' editing' : ''}`}
      data-testid="node"
      data-node-id={id}
      data-node-type={node.type}
      title={node.details ? node.details.slice(0, 300) : undefined}
    >
      {shape === 'diamond' && (
        <svg className="diamond-bg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <polygon points="50,1 99,50 50,99 1,50" />
        </svg>
      )}
      {tag && <div className="shape-tag">HubSpot · {tag}</div>}
      {editing ? (
        <LabelEditor kind="node" id={id} value={node.label} placeholder="Type a label" />
      ) : (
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
      <Handle type="target" position={Position.Top} id="t" />
      <Handle type="target" position={Position.Left} id="l" />
      <Handle type="source" position={Position.Bottom} id="b" />
      <Handle type="source" position={Position.Right} id="r" />
    </div>
  );
});
