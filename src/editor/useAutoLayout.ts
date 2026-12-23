import { useEffect, useRef, useState } from 'react';
import type { SheetData } from '../format';
import { applyPositions, computeLayout } from '../layout/elkLayout';
import { withMovesSince } from '../layout/keepFlows';
import { positionsOf } from '../model/branches';
import { isContainer, lanesOf } from '../model/containers';
import type { Positions } from '../model/graph';
import { getActiveSheet, getShownSheet, historyMoveCount, useEditor } from '../store/editorStore';

/** Sheets this big wait for a pause in typing before laying out again. */
const LARGE_SHEET = 150;
const TYPING_PAUSE_MS = 400;

/** Runs ELK when the store asks for a layout and every node has been measured. */
export function useAutoLayout(sheet: SheetData) {
  const pending = useEditor((s) => s.layoutPending);
  const sizes = useEditor((s) => s.sizes);
  const typing = useEditor((s) => s.editing !== null);
  const running = useRef(false);
  // Bumped after each run, so edits made while ELK was busy get their own pass.
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!pending || running.current) return;
    // Wait for new steps to be measured. Containers take their size from their steps.
    if (!sheet.nodes.every((n) => sizes[n.id] || isContainer(n))) return;
    const run = () => {
      running.current = true;
      const store = useEditor.getState();
      // Keep the step being worked on still: the one asked for, else the one being edited or
      // selected, so a rename or a type change doesn't slide the tree sideways.
      const anchor =
        store.layoutAnchor ??
        (store.editing?.kind === 'node' ? store.editing.id : null) ??
        (store.selection.nodes.length === 1 ? store.selection.nodes[0]! : null);
      // Separate flows stay where they are, unless the whole sheet is to be arranged.
      const keep = !store.layoutAll;
      store.setLayoutRunning(true);
      store.layoutDone();
      // Lay out the sheet as it is now: the timer may have waited out a few keystrokes.
      const current = getActiveSheet() ?? sheet;
      const shown = getShownSheet()!;
      const tidy = current.layoutMode === 'tidy';
      const draw = (placed: Positions | null) => useEditor.getState().setPlaced(current.id, placed);
      const moves = historyMoveCount();
      Promise.all([
        // Opening or closing a branch doesn't change the sheet's own layout.
        store.layoutViewOnly
          ? positionsOf(current)
          : computeLayout(current, useEditor.getState().sizes, anchor, { keep }),
        tidy && shown.partial
          ? computeLayout(shown.sheet, useEditor.getState().sizes, anchor, { keep })
          : null,
      ])
        .then(async ([laid, drawn]): Promise<unknown> => {
          // Undo or redo while ELK worked: the sheet it laid out is gone.
          if (historyMoveCount() !== moves) return;
          // A step being named may have moved since, to stay centered as its size changed.
          const now = getActiveSheet();
          const own =
            now?.id !== current.id
              ? laid
              : keep && !store.layoutViewOnly && !lanesOf(current).length
                ? withMovesSince(laid, current, now, anchor)
                : lineUp(laid, now, anchor);
          if (drawn) {
            if (!store.layoutViewOnly) applyLayout(own);
            return glideTo(drawn, moves, draw);
          }
          const placed = useEditor.getState().branches[current.id]?.placed;
          if (!tidy || !placed) return glideTo(own, moves, applyLayout);
          // Everything is open again: the sheet's own layout takes over, moved to where the
          // anchor is on screen so the view doesn't jump.
          const target = lineUp(own, shown.sheet, anchor);
          const landed = await glideTo(target, moves, draw);
          // Unless another branch or sheet was picked on the way.
          if (!landed || getActiveSheet()?.id !== current.id || getShownSheet()?.partial) return;
          applyLayout(target);
          draw(null);
        })
        .catch((e: unknown) => useEditor.getState().note(`Layout failed: ${String(e)}`, 'error'))
        .finally(() => {
          running.current = false;
          useEditor.getState().setLayoutRunning(false);
          setTick((t) => t + 1);
        });
    };
    // Small sheets reflow with every keystroke; big ones wait until typing pauses.
    if (!typing || sheet.nodes.length < LARGE_SHEET) return run();
    const timer = setTimeout(run, TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [pending, sizes, sheet, tick, typing]);
}

/** How long steps take to glide to their new places after a layout. */
const GLIDE_MS = 180;

/** Move a layout as a whole so the anchor (or else the first step) is where it's drawn now. */
function lineUp(positions: Positions, drawn: SheetData, anchorId: string | null): Positions {
  const anchor =
    drawn.nodes.find((n) => n.id === anchorId) ?? drawn.nodes.find((n) => !isContainer(n));
  const to = anchor && positions[anchor.id];
  if (!to) return positions;
  const dx = anchor.position.x - to.x;
  const dy = anchor.position.y - to.y;
  return Object.fromEntries(
    Object.entries(positions).map(([id, p]) => [id, { ...p, x: p.x + dx, y: p.y + dy }]),
  );
}

const applyLayout = (positions: Positions) =>
  useEditor.getState().editSheet((s) => void applyPositions(s, positions), { history: false });

/**
 * Move the steps to their laid-out places, with `move` putting them there. Steps that shift
 * to make room glide there instead of snapping, so you can follow where they went; connectors
 * follow along. Not while typing a label (layout runs on every keystroke then), on big sheets,
 * or when the computer asks for less motion. Resolves to false if an undo or redo cut it short.
 */
function glideTo(
  positions: Positions,
  moves: number,
  move: (positions: Positions) => void,
): Promise<boolean> {
  const sheet = getShownSheet()?.sheet;
  const still =
    !sheet ||
    sheet.nodes.length >= LARGE_SHEET ||
    useEditor.getState().arriving ||
    useEditor.getState().editing !== null ||
    matchMedia('(prefers-reduced-motion: reduce)').matches;
  const from = new Map(sheet?.nodes.map((n) => [n.id, n.position]));
  const far = Object.entries(positions).some(([id, p]) => {
    const was = from.get(id);
    return was && Math.hypot(p.x - was.x, p.y - was.y) > 2;
  });
  if (still || !far) {
    move(positions);
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const start = performance.now();
    const frame = (now: number) => {
      // Undo or redo mid-glide: that sheet is gone.
      if (historyMoveCount() !== moves) return resolve(false);
      const t = Math.min(1, (now - start) / GLIDE_MS);
      if (t >= 1) {
        move(positions);
        return resolve(true);
      }
      const ease = 1 - (1 - t) ** 3;
      const step: Positions = {};
      for (const [id, p] of Object.entries(positions)) {
        const was = from.get(id);
        // New steps appear in place; containers in the sheet take their final size at the end.
        step[id] = was
          ? { x: was.x + (p.x - was.x) * ease, y: was.y + (p.y - was.y) * ease }
          : { x: p.x, y: p.y };
      }
      move(step);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}
