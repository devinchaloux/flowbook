import { Handle, NodeResizer, Position, type Node, type NodeProps } from '@xyflow/react';
import { memo } from 'react';
import type { FlowNodeData, LayoutDirection } from '../format';
import { ContainerView } from '../shared/ContainerView';
import { useEditor } from '../store/editorStore';
import { LabelEditor } from './LabelEditor';
import { resizing } from './resizeState';

export type ContainerNodeData = {
  node: FlowNodeData;
  direction: LayoutDirection;
  /** Freeform sheets only: drag the edges to resize. */
  resizable: boolean;
};
export type ContainerFlowNode = Node<ContainerNodeData, 'container'>;

let resizeSession = 0;

export const ContainerNode = memo(function ContainerNode({
  id,
  data,
  selected,
}: NodeProps<ContainerFlowNode>) {
  const editing = useEditor((s) => s.editing?.kind === 'node' && s.editing.id === id);
  const { node, direction, resizable } = data;

  const commit = (
    p: { x: number; y: number; width: number; height: number },
    merge: string,
    grow: boolean,
  ) =>
    useEditor.getState().editSheet(
      (s) => {
        const target = s.nodes.find((n) => n.id === id);
        if (!target) return;
        target.position = { x: Math.round(p.x), y: Math.round(p.y) };
        target.size = { width: Math.round(p.width), height: Math.round(p.height) };
      },
      { merge, ...(grow ? {} : { grow: false as const }) },
    );

  return (
    <>
      {resizable && (
        <NodeResizer
          isVisible={selected}
          minWidth={160}
          minHeight={80}
          lineClassName="container-resize-line"
          handleClassName="container-resize-handle"
          onResizeStart={() => {
            resizing.current = true;
            resizeSession++;
          }}
          onResize={(_, p) => commit(p, `resize:${id}:${resizeSession}`, false)}
          onResizeEnd={(_, p) => {
            commit(p, `resize:${id}:${resizeSession}`, true);
            resizing.current = false;
          }}
        />
      )}
      <ContainerView
        node={node}
        direction={direction}
        className={selected ? 'selected' : ''}
        label={
          editing ? (
            <LabelEditor kind="node" id={id} value={node.label} placeholder="Name this group" />
          ) : undefined
        }
      >
        <Handle type="target" position={Position.Top} id="t" />
        <Handle type="target" position={Position.Left} id="l" />
        <Handle type="source" position={Position.Bottom} id="b" />
        <Handle type="source" position={Position.Right} id="r" />
      </ContainerView>
    </>
  );
});
