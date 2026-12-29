import { useEffect, useRef, useState } from 'react';
import {
  addAnotherBranch,
  addChildOfSelection,
  branchingFrom,
  cancelEditing,
  commitEditing,
  currentLabel,
  selectParentOf,
  setEditingText,
  startEditingNode,
  takeTypeAhead,
} from './commands';
import { LIMITS } from '../format';
import { useEditor } from '../store/editorStore';
import { BLANK } from '../shared/hubspot';

/** Select the next "___" after the caret (or the first, from the end). False when none is left. */
function nextBlank(el: HTMLTextAreaElement): boolean {
  const after = el.value.indexOf(BLANK, el.selectionEnd);
  const at = after >= 0 ? after : el.value.indexOf(BLANK);
  if (at < 0) return false;
  el.setSelectionRange(at, at + BLANK.length);
  return true;
}

/**
 * Inline label editor for nodes and connectors.
 * Enter: done. Shift+Enter: new line. Tab: the next ___ blank, if any, else done + add child
 * (from a branch left blank, one more branch beside it).
 * Escape: cancel.
 */
export function LabelEditor({
  value,
  kind,
  id,
  placeholder,
}: {
  value: string;
  kind: 'node' | 'edge';
  id: string;
  placeholder: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // The editor keeps its own copy of the text. The node's label reaches it through React
  // Flow a render later, and a controlled field fed that way drops fast keystrokes.
  // Start from the store: a key typed to begin editing is already in the label there.
  const [text, setText] = useState(() => currentLabel(kind, id) ?? value);
  const [seeded] = useState(() => useEditor.getState().editing?.seed !== undefined);

  useEffect(() => {
    // React Flow keeps a new node invisible until it has been measured, and an invisible
    // element can't take focus, so keep trying for a few frames.
    let frame = 0;
    let tries = 0;
    const tryFocus = () => {
      const el = ref.current;
      if (!el) return;
      el.focus();
      if (document.activeElement === el) {
        const early = takeTypeAhead();
        if (early) {
          const next = el.value + early;
          setText(next);
          setEditingText(next);
        }
        // A pattern such as "Set property: ___ = ___" starts on its first blank.
        const blank = early ? -1 : el.value.indexOf(BLANK);
        if (blank >= 0) el.setSelectionRange(blank, blank + BLANK.length);
        else if (kind === 'edge' && !early && !seeded) {
          // "Yes" is mostly replaced, by a region or a size.
          el.select();
        } else {
          const end = el.value.length + early.length;
          el.setSelectionRange(end, end);
        }
      } else if (tries++ < 30) {
        frame = requestAnimationFrame(tryFocus);
      }
    };
    tryFocus();
    return () => cancelAnimationFrame(frame);
  }, [kind, seeded]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);

  return (
    <textarea
      ref={ref}
      className={`label-editor nodrag nopan ${kind}`}
      aria-label={kind === 'node' ? 'Step label' : 'Connector label'}
      value={text}
      placeholder={placeholder}
      rows={1}
      maxLength={kind === 'node' ? LIMITS.label : LIMITS.edgeLabel}
      onChange={(e) => {
        setText(e.target.value);
        setEditingText(e.target.value);
      }}
      onBlur={() => commitEditing()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          commitEditing();
          // Pressing Enter again (now not editing) adds a sibling; see useEditorKeyboard.
        } else if (
          e.key === 'Tab' &&
          kind === 'node' &&
          !e.shiftKey &&
          nextBlank(e.currentTarget)
        ) {
          // Still blanks to fill in: Tab goes to the next one.
          e.preventDefault();
        } else if (e.key === 'Tab' && kind === 'node') {
          e.preventDefault();
          const parent = branchingFrom();
          if (parent && !e.shiftKey) {
            addAnotherBranch(parent);
            return;
          }
          // A question that just became a decision goes on to its Yes branch.
          const yes = commitEditing();
          if (e.shiftKey) selectParentOf(id);
          else if (yes) startEditingNode(yes);
          else addChildOfSelection();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          cancelEditing();
        }
      }}
    />
  );
}
