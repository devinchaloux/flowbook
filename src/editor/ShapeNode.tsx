import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { memo } from 'react';
import type { FlowNodeData } from '../format';
import { ShapeView } from '../shared/ShapeView';
import { useEditor } from '../store/editorStore';
import { openLinkedSheet } from './commands';
import { LabelEditor } from './LabelEditor';

export type ShapeNodeData = { node: FlowNodeData; linkTitle?: string };
export type ShapeFlowNode = Node<ShapeNodeData, 'shape'>;

export const ShapeNode = memo(function ShapeNode({ id, data, selected }: NodeProps<ShapeFlowNode>) {
  const editing = useEditor((s) => s.editing?.kind === 'node' && s.editing.id === id);
  const { node, linkTitle } = data;
  return (
    <ShapeView
      node={node}
      linkTitle={linkTitle}
      onOpenLink={() => openLinkedSheet(id)}
      className={`${selected ? 'selected' : ''}${editing ? ' editing' : ''}`}
      label={
        editing ? (
          <LabelEditor kind="node" id={id} value={node.label} placeholder="Type a label" />
        ) : undefined
      }
    >
      <Handle type="target" position={Position.Top} id="t" />
      <Handle type="target" position={Position.Left} id="l" />
      <Handle type="source" position={Position.Bottom} id="b" />
      <Handle type="source" position={Position.Right} id="r" />
    </ShapeView>
  );
});
