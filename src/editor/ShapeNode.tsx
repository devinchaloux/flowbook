import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { memo } from 'react';
import type { FlowNodeData } from '../format';
import { ShapeView } from '../shared/ShapeView';
import { useEditor } from '../store/editorStore';
import {
  openDetails,
  openLinkedSheet,
  quickAdd,
  quickAddAction,
  quickAddTitles,
  type Side,
} from './commands';
import { LabelEditor } from './LabelEditor';

export type ShapeNodeData = { node: FlowNodeData; linkTitle?: string };
export type ShapeFlowNode = Node<ShapeNodeData, 'shape'>;

const sides: [Side, Position][] = [
  ['t', Position.Top],
  ['r', Position.Right],
  ['b', Position.Bottom],
  ['l', Position.Left],
];

export const ShapeNode = memo(function ShapeNode({ id, data, selected }: NodeProps<ShapeFlowNode>) {
  const editing = useEditor((s) => s.editing?.kind === 'node' && s.editing.id === id);
  const direction = useEditor(
    (s) =>
      (s.doc?.file.sheets.find((x) => x.id === s.activeSheetId) ?? s.doc?.file.sheets[0])
        ?.layoutDirection ?? 'down',
  );
  const { node, linkTitle } = data;
  return (
    <ShapeView
      node={node}
      linkTitle={linkTitle}
      internal={!!node.internalNotes}
      onOpenLink={() => openLinkedSheet(id)}
      onOpenNotes={() => {
        useEditor.getState().select({ nodes: [id], edges: [] });
        openDetails();
      }}
      className={`${selected ? 'selected' : ''}${editing ? ' editing' : ''}`}
      label={
        editing ? (
          <LabelEditor kind="node" id={id} value={node.label} placeholder="Type a label" />
        ) : undefined
      }
    >
      {/* Where connectors meet the step. */}
      <Handle type="target" position={Position.Top} id="t" className="anchor" />
      <Handle type="target" position={Position.Left} id="l" className="anchor" />
      <Handle type="source" position={Position.Bottom} id="b" className="anchor" />
      <Handle type="source" position={Position.Right} id="r" className="anchor" />
      {/* "+" on each side: click to add a step that way, drag to connect or pick a shape. */}
      {!editing &&
        sides.map(([side, position]) => {
          const action = quickAddAction(side, direction);
          return (
            <Handle
              key={side}
              type="source"
              position={position}
              id={`add-${side}`}
              className="quick-add nodrag"
              data-quick-add={action}
              title={`${quickAddTitles[action]}. Drag to connect`}
              onClick={(e) => {
                e.stopPropagation();
                quickAdd(id, side);
              }}
            >
              <span aria-hidden>+</span>
            </Handle>
          );
        })}
    </ShapeView>
  );
});
