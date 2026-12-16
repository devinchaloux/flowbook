import { useEffect, useRef, useState } from 'react';
import {
  addChildOfSelection,
  cancelEditing,
  commitEditing,
  currentLabel,
  selectParentOf,
  setEditingText,
  startEditingNode,
  takeTypeAhead,
} from './commands';

/**
 * Inline label editor for nodes and connectors.
 * Enter: done. Shift+Enter: new line. Tab: done + add child. Escape: cancel.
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
        const end = el.value.length + early.length;
        el.setSelectionRange(end, end);
      } else if (tries++ < 30) {
        frame = requestAnimationFrame(tryFocus);
      }
    };
    tryFocus();
    return () => cancelAnimationFrame(frame);
  }, []);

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
        } else if (e.key === 'Tab' && kind === 'node') {
          e.preventDefault();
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
