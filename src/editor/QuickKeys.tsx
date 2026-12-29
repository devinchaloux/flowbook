import { Plus } from 'lucide-react';
import { Panel } from '@xyflow/react';
import type { SheetData } from '../format';
import { isContainer } from '../model/containers';
import { findNode } from '../model/graph';
import { modKey } from '../shared/useCanvasZoom';
import { useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { branchingFrom, separateFlowLabel, startSeparateFlow } from './commands';
import { focusCanvas } from './canvasHandle';

/** A key and what it does right now, most useful first: narrow canvases drop the last ones. */
type Hint = [key: string, does: string];

function useHints(sheet: SheetData): Hint[] {
  const { nodes, edges } = useEditor((s) => s.selection);
  const editing = useEditor((s) => s.editing?.kind);
  // Read again as the label is typed: that changes what Tab does.
  const branching = editing === 'node' && branchingFrom() !== null;
  const dragSelects = useUi((s) => s.dragSelects);
  const free = sheet.layoutMode === 'freeform';
  if (editing === 'node')
    return [
      ['Enter', 'finishes'],
      ['Tab', branching ? 'adds another branch' : 'finishes and adds the next step'],
      ['Esc', 'cancels'],
    ];
  if (editing)
    return [
      ['Enter', 'finishes'],
      ['Esc', 'cancels'],
    ];
  if (nodes.length + edges.length > 1)
    return [
      ...(nodes.length > 1 ? ([[`${modKey}+G`, 'groups them']] as Hint[]) : []),
      ['Delete', 'deletes them'],
      ['Esc', 'clears the selection'],
    ];
  if (edges.length)
    return [
      ['Enter', 'edits the label'],
      ['Delete', 'deletes it'],
    ];
  const step = nodes[0] ? findNode(sheet, nodes[0]) : undefined;
  if (!step)
    return [
      ['Enter', sheet.nodes.length ? 'adds a step' : 'adds the first step'],
      ...(sheet.nodes.length > 1
        ? ([
            [
              dragSelects ? 'Space+drag' : 'Shift+drag',
              dragSelects ? 'moves around' : 'selects an area',
            ],
          ] as Hint[])
        : []),
    ];
  if (isContainer(step))
    return [
      ['Enter', 'adds a step inside'],
      ['F2', 'renames it'],
    ];
  return [
    ['Enter', 'adds the next step'],
    ['Tab', 'adds a branch from it'],
    ['F2', 'edits the label'],
    free ? ['Arrows', 'move it'] : ['/', 'changes the type'],
  ];
}

/**
 * Along the bottom of the canvas: the keys that do something with what is selected, and the
 * button that starts another flow on the sheet.
 */
export function QuickKeys({ sheet }: { sheet: SheetData }) {
  const hints = useHints(sheet);
  const shown = useUi((s) => s.quickKeys);
  const empty = sheet.nodes.length === 0;
  if (empty && !shown) return null;
  return (
    <Panel position="bottom-center" className="quick-keys">
      {!empty && (
        <button
          // While a step is being named, keep the keyboard there until the click lands: ending
          // that on the way down changes the keys, and the button slides from under the pointer.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => startSeparateFlow()}
          title="Start another flow on this sheet, not connected to the others"
        >
          <Plus size={15} aria-hidden />
          {separateFlowLabel(sheet.kind)}
        </button>
      )}
      {shown && (
        <div className="keys">
          {hints.map(([key, does]) => (
            <span key={key}>
              <kbd>{key}</kbd> {does}
            </span>
          ))}
          <button
            className="all-keys"
            onClick={() => {
              useUi.getState().set({ shortcutsOpen: true });
              focusCanvas();
            }}
            title="Show every shortcut (?)"
          >
            <kbd>?</kbd> all keys
          </button>
        </div>
      )}
    </Panel>
  );
}
