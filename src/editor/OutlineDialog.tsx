import { Copy } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { findNode } from '../model/graph';
import { countSteps } from '../model/outline';
import { useActiveSheet, useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { addOutlineText, readOutline } from './commands';
import { instructionsFor, readsLikeProse } from './listInstructions';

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
  const list = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState<'yes' | 'refused' | null>(null);
  const close = () => useUi.getState().set({ outlineOpen: false });
  useEffect(() => dialog.current?.showModal(), []);

  const hubspot = sheet?.kind === 'hubspotWorkflow';
  const parent = sheet && selected ? findNode(sheet, selected) : undefined;
  const counts = useMemo(
    () => countSteps(sheet ? readOutline(text, sheet, parent).items : []),
    [text, sheet, parent],
  );
  const prose = useMemo(() => readsLikeProse(text), [text]);
  const instructions = instructionsFor(prose ? text : '');

  async function copyInstructions() {
    try {
      await navigator.clipboard.writeText(instructions);
      setCopied('yes');
      // Ready for the answer: pasting it replaces what is there.
      list.current?.focus();
      list.current?.select();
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
      <div className="outline-ai">
        <p>
          <strong>Have a call transcript or notes?</strong>{' '}
          <span role="status">
            {copied === 'yes'
              ? 'Copied. Paste into Claude, ChatGPT or another assistant' +
                (prose ? '' : ' with your transcript') +
                ', then paste its answer below.'
              : copied === 'refused'
                ? 'The browser didn’t allow copying. Select the instructions below and copy them.'
                : prose
                  ? 'This doesn’t look like a list yet. Copy it with instructions for an AI assistant, which will write the list.'
                  : 'Copy these instructions for an AI assistant, and it will write the list for you.'}
          </span>
        </p>
        <button onClick={() => void copyInstructions()}>
          <Copy size={15} aria-hidden />
          {prose ? 'Copy text with AI instructions' : 'Copy AI instructions'}
        </button>
      </div>
      {copied === 'refused' && (
        <textarea
          aria-label="AI instructions"
          rows={4}
          readOnly
          value={instructions}
          onFocus={(e) => e.target.select()}
        />
      )}
      <textarea
        ref={list}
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
        onChange={(e) => {
          setText(e.target.value);
          setCopied(null);
        }}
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
            dialog.current?.close();
          }}
        >
          Add steps
        </button>
      </div>
    </dialog>
  );
}
