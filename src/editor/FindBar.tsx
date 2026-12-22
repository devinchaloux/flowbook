import { ChevronDown, ChevronUp, Replace, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import type { SheetData } from '../format';
import { replaceEverywhere, replaceInStep, type Replaced } from '../model/replace';
import { searchSheet } from '../model/visibility';
import { useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { replaceKeys } from '../shared/useCanvasZoom';

interface Match {
  sheetId: string;
  nodeId: string;
}

interface FindState {
  query: string;
  replacement: string;
  /** The sheet the search started on: its matches come first. */
  from: string | null;
  /** The match being shown. */
  current: Match | null;
}
const empty: FindState = { query: '', replacement: '', from: null, current: null };

/** Outside the bar, which is drawn afresh with each sheet: a search goes on across sheets. */
const useFind = create<FindState>()(() => empty);

const same = (a: Match | null, b: Match) => a?.sheetId === b.sheetId && a.nodeId === b.nodeId;

/** Every match: those on the sheet the search started on, then the others in tab order. */
function matchesIn(sheets: SheetData[], query: string, from: string | null): Match[] {
  const first = sheets.find((s) => s.id === from) ?? sheets[0];
  const ordered = first ? [first, ...sheets.filter((s) => s !== first)] : sheets;
  return ordered.flatMap((sheet) =>
    searchSheet(sheet, query).map((nodeId) => ({ sheetId: sheet.id, nodeId })),
  );
}

/** Go to a match: its sheet, then the step itself, selected and in view. */
function show(match: Match) {
  useFind.setState({ current: match });
  const store = useEditor.getState();
  if (store.activeSheetId !== match.sheetId) store.setActiveSheet(match.sheetId);
  useEditor.getState().select({ nodes: [match.nodeId], edges: [] });
}

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function describe({ steps, connectors }: Replaced): string {
  const parts = [
    ...(steps ? [count(steps, 'step')] : []),
    ...(connectors ? [count(connectors, 'connector')] : []),
  ];
  return parts.length ? `Replaced in ${parts.join(' and ')}` : 'Nothing to replace';
}

/**
 * Ctrl/⌘+F: find steps by their label, notes or HubSpot fields, on every sheet. Enter goes to
 * the next match and Shift+Enter to the previous one; Escape closes it. A second row replaces
 * the text, in one step or everywhere at once.
 */
export function FindBar() {
  const sheets = useEditor((s) => s.doc?.file.sheets);
  const activeSheetId = useEditor((s) => s.activeSheetId);
  const replacing = useUi((s) => s.replaceOpen);
  const { query, replacement, from, current: chosen } = useFind();
  const [result, setResult] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const matches = useMemo(() => matchesIn(sheets ?? [], query, from), [sheets, query, from]);

  useEffect(() => input.current?.select(), []);

  const at = Math.max(
    matches.findIndex((m) => same(chosen, m)),
    0,
  );
  const current = matches[at];
  const sheetTitle = current && sheets?.find((s) => s.id === current.sheetId)?.title;
  const close = () => {
    useFind.setState(empty);
    useUi.getState().set({ findOpen: false, replaceOpen: false });
    document.querySelector<HTMLElement>('.react-flow')?.focus();
  };
  const go = (step: number) => {
    if (!matches.length) return;
    setResult(null);
    show(matches[(at + step + matches.length) % matches.length]!);
  };
  /** Replace in the match being shown, then go on to the next one. */
  const replaceOne = () => {
    if (!current) return;
    let changed = false;
    useEditor
      .getState()
      .edit((file) => void (changed = replaceInStep(file, current, query, replacement)), {
        layout: true,
        anchor: current.nodeId,
      });
    setResult(changed ? null : 'Nothing to replace here');
    const next = matches[(at + 1) % matches.length]!;
    if (!same(current, next)) show(next);
  };
  const replaceAll = () => {
    let done: Replaced = { steps: 0, connectors: 0 };
    useEditor
      .getState()
      .edit((file) => void (done = replaceEverywhere(file, query, replacement)), { layout: true });
    setResult(describe(done));
  };
  const onSheet = matches.filter((m) => m.sheetId === activeSheetId);
  // Name the sheet when the matches aren't all on this one.
  const manySheets = onSheet.length !== matches.length;

  return (
    <div
      className="find-bar"
      role="search"
      aria-label="Find"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        close();
      }}
    >
      <div className="find-row">
        <input
          ref={input}
          value={query}
          placeholder="Find steps"
          aria-label="Find steps"
          aria-describedby="find-count"
          onChange={(e) => {
            setResult(null);
            useFind.setState({ query: e.target.value, from: activeSheetId, current: null });
            const sheet = sheets?.find((s) => s.id === activeSheetId);
            const first = sheet && searchSheet(sheet, e.target.value)[0];
            if (first) show({ sheetId: sheet.id, nodeId: first });
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.stopPropagation();
            e.preventDefault();
            go(e.shiftKey ? -1 : 1);
          }}
        />
        <span id="find-count" className="find-count" aria-live="polite">
          {result !== null
            ? result
            : !query.trim()
              ? ''
              : matches.length === 0
                ? 'No matches'
                : `${at + 1} of ${matches.length}` +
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
        <button
          onClick={() => useUi.getState().set({ replaceOpen: !replacing })}
          title={`Replace (${replaceKeys})`}
          aria-label="Find and replace"
          aria-expanded={replacing}
        >
          <Replace size={16} aria-hidden />
        </button>
        <button onClick={close} title="Close (Esc)" aria-label="Close find">
          <X size={16} aria-hidden />
        </button>
      </div>
      {replacing && (
        <div className="find-row">
          <input
            value={replacement}
            placeholder="Replace with"
            aria-label="Replace with"
            onChange={(e) => useFind.setState({ replacement: e.target.value })}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.stopPropagation();
              e.preventDefault();
              replaceOne();
            }}
          />
          <button onClick={replaceOne} disabled={!matches.length} title="Replace in this step">
            Replace
          </button>
          <button
            onClick={replaceAll}
            disabled={!query.trim()}
            title="Replace on every sheet, in steps and connector labels"
          >
            Replace all
          </button>
        </div>
      )}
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
