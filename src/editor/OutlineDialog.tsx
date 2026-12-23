import { Copy } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { findNode } from '../model/graph';
import { countSteps } from '../model/outline';
import { useActiveSheet, useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { focusCanvas } from './canvasHandle';
import { addOutlineText, readOutline } from './commands';
import { LIST_INSTRUCTIONS } from './listInstructions';

/** Lists typed but not added, by sheet: Escape closes the window without losing them. */
const unfinished = new Map<string, string>();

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
  const [text, setText] = useState(() => (sheet && unfinished.get(sheet.id)) ?? '');
  const close = () => {
    useUi.getState().set({ outlineOpen: false });
    focusCanvas();
  };
  const write = (next: string) => {
    setText(next);
    if (sheet) unfinished.set(sheet.id, next);
  };
  const [copied, setCopied] = useState<'yes' | 'refused' | null>(null);
  useEffect(() => dialog.current?.showModal(), []);

  const hubspot = sheet?.kind === 'hubspotWorkflow';
  const parent = sheet && selected ? findNode(sheet, selected) : undefined;
  const counts = useMemo(
    () => countSteps(sheet ? readOutline(text, sheet, parent).items : []),
    [text, sheet, parent],
  );

  async function copyInstructions() {
    try {
      await navigator.clipboard.writeText(LIST_INSTRUCTIONS);
      setCopied('yes');
    } catch {
      setCopied('refused');
    }
  }
  const parentLabel = parent?.label;
  if (!sheet) return null;

  return (
    <dialog
      ref={dialog}
      className="settings outline"
      onClose={close}
      aria-label="Steps from a list"
    >
      <h2>Steps from a list</h2>
      <p className="muted">
        Type or paste a list. Each line becomes the next step, and the lines indented under a
        question are its branches. You can also paste a list straight onto the canvas.
      </p>
      <section className="outline-ai" aria-labelledby="outline-ai-title">
        <header>
          <h3 id="outline-ai-title">Have an AI assistant write it</h3>
          <span role="status" aria-label="Copying">
            {copied === 'yes' && 'Copied'}
            {copied === 'refused' && 'Couldn’t copy. Copy them from the box below.'}
          </span>
          <button onClick={() => void copyInstructions()}>
            <Copy size={15} aria-hidden />
            Copy instructions
          </button>
        </header>
        <ol>
          <li>Once: paste our instructions into a new Claude skill, custom GPT or Gem.</li>
          <li>There, describe your process out loud, or paste your call notes.</li>
          <li>Paste the list it writes in the box below.</li>
        </ol>
      </section>
      {copied === 'refused' && (
        <textarea
          aria-label="AI instructions"
          rows={4}
          readOnly
          value={LIST_INSTRUCTIONS}
          onFocus={(e) => e.target.select()}
        />
      )}
      <textarea
        aria-label="List"
        rows={12}
        value={text}
        autoFocus
        spellCheck={false}
        placeholder={
          hubspot
            ? 'Trigger: Contact submits demo form\nSet property: Lead status = New\nIs it a large company?\n  Yes:\n    Rotate owner among Enterprise reps\n    Wait 1 day\n  No: Send email: Welcome\nCreate task: Follow up'
            : 'New lead comes in\nIs the owner assigned?\n  Yes: Notify the owner\n  No:\n    Assign by territory\n    > Uses the region property\nCall within a day'
        }
        onChange={(e) => write(e.target.value)}
      />
      <details className="outline-help">
        <summary>How to write it</summary>
        <ul>
          <li>
            Each line follows the one before it. Bullets and numbers are fine. Indent a line
            (spaces, tab or a nested bullet) to put it under the one above.
          </li>
          <li>
            Start with <code>?</code> or end with <code>?</code> for a decision. The line after its
            branches is where they meet again.
          </li>
          <li>
            Under a decision, <code>Yes: Send email</code> labels the branch. A label on its own,
            like <code>No:</code>, applies to the lines under it.
          </li>
          <li>
            <code>Trigger:</code>, <code>Action:</code>, <code>Delay:</code>, <code>Branch:</code>,{' '}
            <code>Goal:</code>, <code>Start:</code> and <code>End:</code> set the step type (so does{' '}
            <code>[Trigger]</code>). A line that only says <code>End</code> ends that branch.
          </li>
          <li>
            To make an empty sheet a HubSpot workflow, start the list with <code>Trigger:</code>.
          </li>
          <li>
            <code>&gt; text</code> adds notes to the step above, and{' '}
            <code>&gt; Question: text</code> adds an open question.
          </li>
        </ul>
      </details>
      <p className="muted" role="status" aria-label="Steps to add">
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
            write('');
            dialog.current?.close();
          }}
        >
          Add steps
        </button>
      </div>
    </dialog>
  );
}
