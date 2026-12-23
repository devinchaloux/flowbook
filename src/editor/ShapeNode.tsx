import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { memo } from 'react';
import type { FlowNodeData } from '../format';
import { BranchToggle } from '../shared/BranchToggle';
import { ShapeView } from '../shared/ShapeView';
import { modKey } from '../shared/useCanvasZoom';
import { useEditor } from '../store/editorStore';
import {
  openDetails,
  openLinkedSheet,
  quickAdd,
  quickAddAction,
  quickAddTitles,
  toggleBranches,
  type Side,
} from './commands';
import { LabelEditor } from './LabelEditor';

export type ShapeNodeData = {
  node: FlowNodeData;
  linkTitle?: string;
  /** Steps hidden in this one's branch: 0 while it's open, undefined if it has none. */
  hidden?: number;
  /** The label of the step before it. Undefined when nothing leads to it: a flow starts here. */
  after?: string;
};
export type ShapeFlowNode = Node<ShapeNodeData, 'shape'>;

/** A label on one line, cut to fit a tip. */
function short(label = '') {
  const line = label.replace(/\s+/g, ' ').trim() || 'Untitled';
  return line.length > 32 ? `${line.slice(0, 31).trimEnd()}…` : line;
}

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
  const { node, linkTitle, hidden, after } = data;
  const first = after === undefined;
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
          <LabelEditor
            kind="node"
            id={id}
            value={node.label}
            placeholder={
              node.type === 'hubspot.trigger' ? 'What starts this workflow?' : 'Type a label'
            }
          />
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
          // A collapsed step shows how much it hides here instead.
          if (hidden && action === 'next') return null;
          // Nothing comes before the trigger that starts a workflow.
          if (first && action === 'before' && node.type === 'hubspot.trigger') return null;
          // A branch beside starts from the step before, so a first step has none.
          if (first && action.startsWith('beside')) return null;
          return (
            <Handle
              key={side}
              type="source"
              position={position}
              id={`add-${side}`}
              className="quick-add nodrag"
              data-quick-add={action}
              data-tip={`${quickAddTitles[action]}\n${action.startsWith('beside') ? `from “${short(after)}”` : 'or drag to connect'}`}
              onClick={(e) => {
                e.stopPropagation();
                quickAdd(id, side);
              }}
            >
              <span aria-hidden>+</span>
            </Handle>
          );
        })}
      {!editing && hidden !== undefined && (
        <BranchToggle
          label={node.label || 'Untitled'}
          hidden={hidden}
          collapsed={hidden > 0}
          className={direction === 'right' ? 'to-right' : ''}
          title={`${hidden ? 'Expand' : 'Collapse'} this branch (${modKey}+.)`}
          onToggle={() => toggleBranches([id])}
        />
      )}
    </ShapeView>
  );
});
