import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { searchSheet } from '../model/visibility';
import { useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';

interface Match {
  sheetId: string;
  nodeId: string;
}

/** Go to a match: its sheet, then the step itself, selected and in view. */
function show(match: Match) {
  const store = useEditor.getState();
  if (store.activeSheetId !== match.sheetId) store.setActiveSheet(match.sheetId);
  useEditor.getState().select({ nodes: [match.nodeId], edges: [] });
}

/**
 * Ctrl/⌘+F: find steps by their label, notes or HubSpot fields, on every sheet. Enter goes to
 * the next match and Shift+Enter to the previous one; Escape closes it.
 */
export function FindBar() {
  const sheets = useEditor((s) => s.doc?.file.sheets);
  const activeSheetId = useEditor((s) => s.activeSheetId);
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  // This sheet's matches first, then the other sheets' in tab order.
  const matches = useMemo((): Match[] => {
    if (!sheets) return [];
    const active = sheets.find((s) => s.id === activeSheetId) ?? sheets[0];
    const ordered = active ? [active, ...sheets.filter((s) => s !== active)] : sheets;
    return ordered.flatMap((sheet) =>
      searchSheet(sheet, query).map((nodeId) => ({ sheetId: sheet.id, nodeId })),
    );
    // Only a new query reorders the list: going to another sheet's match keeps your place.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheets, query]);

  useEffect(() => input.current?.select(), []);

  const current = matches[Math.min(at, matches.length - 1)];
  const sheetTitle = current && sheets?.find((s) => s.id === current.sheetId)?.title;
  const close = () => {
    useUi.getState().set({ findOpen: false });
    document.querySelector<HTMLElement>('.react-flow')?.focus();
  };
  const go = (step: number) => {
    if (!matches.length) return;
    const next = (at + step + matches.length) % matches.length;
    setAt(next);
    show(matches[next]!);
  };
  const onSheet = matches.filter((m) => m.sheetId === activeSheetId);
  // Name the sheet when the matches aren't all on this one.
  const manySheets = onSheet.length !== matches.length;

  return (
    <div className="find-bar" role="search" aria-label="Find">
      <input
        ref={input}
        value={query}
        placeholder="Find steps"
        aria-label="Find steps"
        aria-describedby="find-count"
        onChange={(e) => {
          setQuery(e.target.value);
          setAt(0);
          const sheet = sheets?.find((s) => s.id === activeSheetId);
          const first = sheet && searchSheet(sheet, e.target.value)[0];
          if (first) show({ sheetId: sheet.id, nodeId: first });
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            go(e.shiftKey ? -1 : 1);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            close();
          }
        }}
      />
      <span id="find-count" className="find-count" aria-live="polite">
        {!query.trim()
          ? ''
          : matches.length === 0
            ? 'No matches'
            : `${Math.min(at, matches.length - 1) + 1} of ${matches.length}` +
              (current && manySheets ? ` · ${sheetTitle}` : '')}
      </span>
      <button
        onClick={() => go(-1)}
        disabled={matches.length === 0}
        title="Previous (Shift+Enter)"
        aria-label="Previous match"
      >
        <ChevronUp size={16} aria-hidden />
      </button>
      <button
        onClick={() => go(1)}
        disabled={matches.length === 0}
        title="Next (Enter)"
        aria-label="Next match"
      >
        <ChevronDown size={16} aria-hidden />
      </button>
      <button onClick={close} title="Close (Esc)" aria-label="Close find">
        <X size={16} aria-hidden />
      </button>
      {/* Outline every match on this sheet. */}
      {onSheet.length > 0 && (
        <style>
          {onSheet
            .map((m) => `.react-flow__node[data-id="${CSS.escape(m.nodeId)}"] .shape`)
            .join(',\n') + ' { box-shadow: 0 0 0 3px var(--find-match); }'}
        </style>
      )}
    </div>
  );
}
