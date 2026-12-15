import { useEffect, useMemo, useRef, useState } from 'react';
import { countSteps, parseOutline } from '../model/outline';
import { useActiveSheet, useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { addOutlineText } from './commands';

/**
 * Type or paste an indented list and get steps. Pasting text straight onto the canvas does
 * the same; this dialog shows how and previews the result.
 */
export function OutlineDialog({ origin }: { origin: () => { x: number; y: number } }) {
  const sheet = useActiveSheet();
  const selected = useEditor((s) =>
    s.selection.nodes.length === 1 && s.selection.edges.length === 0 ? s.selection.nodes[0] : null,
  );
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState('');
  const close = () => useUi.getState().set({ outlineOpen: false });
  useEffect(() => dialog.current?.showModal(), []);

  const hubspot = sheet?.kind === 'hubspotWorkflow';
  const counts = useMemo(() => countSteps(parseOutline(text, { hubspot })), [text, hubspot]);
  const parentLabel = selected ? sheet?.nodes.find((n) => n.id === selected)?.label : undefined;
  if (!sheet) return null;

  return (
    <dialog
      ref={dialog}
      className="settings outline"
      onClose={close}
      aria-label="Add from an outline"
    >
      <h2>Add from an outline</h2>
      <p className="muted">
        Type or paste an indented list. Each line becomes a step and indentation makes the branches.
        You can also paste a list straight onto the canvas.
      </p>
      <textarea
        aria-label="Outline"
        rows={12}
        value={text}
        autoFocus
        spellCheck={false}
        placeholder={
          hubspot
            ? '[Trigger] Contact submits demo form\n  ? Company size\n    1-50: Assign to SMB team\n    51+:\n      Rotate owner\n      [Delay] 1 day\n      Create task'
            : '? Is the owner assigned?\n  Yes: Notify the owner\n  No:\n    Assign by territory\n    > Uses the region property'
        }
        onChange={(e) => setText(e.target.value)}
      />
      <details className="outline-help">
        <summary>How to write it</summary>
        <ul>
          <li>
            Indent a line (spaces, tab or a nested bullet) to make it a step under the one above.
          </li>
          <li>
            Start with <code>?</code> or end with <code>?</code> for a decision.
          </li>
          <li>
            Under a decision, <code>Yes: Send email</code> labels the branch. A label on its own,
            like <code>No:</code>, applies to the lines under it.
          </li>
          <li>
            <code>[Trigger]</code>, <code>[Action]</code>, <code>[Delay]</code>,{' '}
            <code>[Branch]</code>, <code>[Goal]</code>, <code>[Start]</code>, <code>[End]</code> and{' '}
            <code>[Note]</code> set the step type.
          </li>
          <li>
            <code>&gt; text</code> adds notes to the step above.
          </li>
        </ul>
      </details>
      <p className="muted" role="status">
        {counts.steps === 0
          ? 'Nothing to add yet.'
          : `${counts.steps} step${counts.steps === 1 ? '' : 's'}` +
            (counts.decisions
              ? `, ${counts.decisions} decision${counts.decisions === 1 ? '' : 's'}`
              : '') +
            (parentLabel !== undefined ? `, under “${parentLabel || 'Untitled'}”` : '')}
      </p>
      <div className="actions end">
        <button onClick={() => dialog.current?.close()}>Cancel</button>
        <button
          className="primary"
          disabled={counts.steps === 0}
          onClick={() => {
            addOutlineText(text, origin());
            dialog.current?.close();
          }}
        >
          Add steps
        </button>
      </div>
    </dialog>
  );
}
