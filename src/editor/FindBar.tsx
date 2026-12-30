import { ChevronDown, ChevronUp, Replace, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { replaceEverywhere, replaceInStep, type Replaced } from '../model/replace';
import { useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { replaceKeys } from '../shared/useCanvasZoom';
import { closeFind, matchesIn, openFind, showMatch, useFind, type Match } from './find';

const same = (a: Match | null, b: Match) => a?.sheetId === b.sheetId && a.nodeId === b.nodeId;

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
  const { query, replacement, from, current: chosen, scope: captured, scoped } = useFind();
  // Finding always looks everywhere; only replacing keeps to the selected steps.
  const scope = replacing && scoped ? captured : null;
  const [result, setResult] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const matches = useMemo(
    () => matchesIn(sheets ?? [], query, from, { replacing, scope }),
    [sheets, query, from, replacing, scope],
  );

  useEffect(() => input.current?.select(), []);

  const at = Math.max(
    matches.findIndex((m) => same(chosen, m)),
    0,
  );
  const current = matches[at];
  const sheetTitle = current && sheets?.find((s) => s.id === current.sheetId)?.title;
  const close = () => {
    closeFind();
    document.querySelector<HTMLElement>('.react-flow')?.focus();
  };
  const go = (step: number) => {
    if (!matches.length) return;
    setResult(null);
    showMatch(matches[(at + step + matches.length) % matches.length]!);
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
    if (!same(current, next)) showMatch(next);
  };
  const replaceAll = () => {
    let done: Replaced = { steps: 0, connectors: 0 };
    useEditor
      .getState()
      .edit((file) => void (done = replaceEverywhere(file, query, replacement, scope)), {
        layout: true,
      });
    setResult(describe(done));
    // Back to the steps it was for, ready to replace something else in them.
    if (scope && scope.sheetId === activeSheetId)
      useEditor.getState().select({ nodes: [...scope.nodes], edges: [] });
  };
  /** Whether Find alone would have found something: only whole words are replaced. */
  const partial =
    replacing &&
    matches.length === 0 &&
    matchesIn(sheets ?? [], query, from, { replacing: false, scope }).length > 0;
  const onSheet = matches.filter((m) => m.sheetId === activeSheetId);
  // Name the sheet when the matches aren't all on this one.
  const manySheets = onSheet.length !== matches.length;

  return (
    <div
      className="find-bar"
      role="search"
      aria-label="Find"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'h') {
          e.preventDefault();
          openFind({ replace: true });
          return;
        }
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
            const [first] = matchesIn(sheet ? [sheet] : [], e.target.value, null, {
              replacing,
              scope,
            });
            if (first) showMatch(first);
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
                ? partial
                  ? 'No whole words match'
                  : 'No matches'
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
        <>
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
              title={
                scope
                  ? 'Replace in the steps you selected and the connectors between them'
                  : 'Replace on every sheet, in steps and connector labels'
              }
            >
              Replace all
            </button>
          </div>
          {captured && (
            <label className="check find-scope">
              <input
                type="checkbox"
                checked={scoped}
                onChange={(e) => {
                  setResult(null);
                  useFind.setState({ scoped: e.target.checked });
                }}
              />
              Only in the {captured.nodes.size} steps you selected
            </label>
          )}
        </>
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
