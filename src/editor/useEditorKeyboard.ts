import { useEffect } from 'react';
import { getActiveSheet, useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { runZoomKey, zoomKeyOf, type CanvasZoom } from '../shared/useCanvasZoom';
import {
  addBranchOfSelection,
  addChildOfSelection,
  addOutlineText,
  addFreeNode,
  bufferTypeAhead,
  closeDetails,
  copySelectionText,
  deleteSelection,
  duplicateSelection,
  goToNextSheet,
  groupSelection,
  ungroupSelection,
  navigate,
  nudgeSelection,
  openDetails,
  openSheetList,
  pasteLink,
  pasteText,
  quickAdd,
  selectAll,
  selectParentOf,
  startEditingEdge,
  startEditingNode,
  toggleBranches,
} from './commands';
import type { Side } from '../model/place';
import { openFind } from './find';
import { copyPicture } from './copyPicture';

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}

/**
 * Whether focus is on a control outside the canvas (a menu, toolbar button, tab or link).
 * There the keys do their usual job: Tab moves on, Enter presses, letters do nothing.
 */
function onControl(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || el === document.body || !el.closest) return false;
  return !!el.closest(
    'button, a[href], summary, [role^="menuitem"], [role="tab"], [role="menubar"], [role="toolbar"], [role="dialog"]',
  );
}

/** The selection toolbar: Delete still deletes after a click on one of its buttons. */
function inSelectionToolbar(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el?.closest?.('.selection-toolbar') && !el.closest('[role="menu"]');
}

const arrows = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
} as const;

/** The step side each arrow key adds on, with Ctrl/⌘. */
const arrowSides: Record<keyof typeof arrows, Side> = {
  ArrowUp: 't',
  ArrowDown: 'b',
  ArrowLeft: 'l',
  ArrowRight: 'r',
};

/** Keyboard building and editing shortcuts for the canvas. See ShortcutsHelp for the list. */
export function useEditorKeyboard(
  zoom: CanvasZoom,
  newNodePosition: () => { x: number; y: number },
) {
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented || isTyping(e.target)) return;
      const ui = useUi.getState();
      if (ui.typeMenuOpen || ui.settingsOpen || ui.outlineOpen || ui.contextMenu) return;
      const store = useEditor.getState();
      if (store.editing) {
        // The label editor is opening but doesn't have focus yet: keep the keys for it.
        if (
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          (e.key.length === 1 || e.key === 'Backspace')
        ) {
          e.preventDefault();
          bufferTypeAhead(e.key);
        }
        return;
      }
      const { nodes, edges } = store.selection;
      const single = nodes.length === 1 && edges.length === 0 ? nodes[0]! : null;
      const singleEdge = edges.length === 1 && nodes.length === 0 ? edges[0]! : null;
      const zoomKey = zoomKeyOf(e);
      if (zoomKey) {
        e.preventDefault();
        runZoomKey(zoomKey, zoom, nodes);
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key;

      if (mod) {
        // Ctrl/⌘+arrow: a connected step that way.
        if (key in arrows && !e.shiftKey && !e.altKey) {
          e.preventDefault();
          if (single) quickAdd(single, arrowSides[key as keyof typeof arrowSides]);
          return;
        }
        const k = key.toLowerCase();
        if (k === 'z' && !e.shiftKey) store.undo();
        else if ((k === 'z' && e.shiftKey) || k === 'y') store.redo();
        else if (k === 'a') selectAll();
        else if (k === 'd') duplicateSelection();
        else if (k === 'g' && e.shiftKey) ungroupSelection();
        else if (k === 'g') groupSelection();
        else if (k === '.') toggleBranches();
        else if (k === 'c' && e.shiftKey) void copyPicture();
        else if (k === 'f') openFind();
        else if (k === 'k') openSheetList();
        // Ctrl+H on Windows. On a Mac ⌘+H hides the app, so there it takes Shift.
        else if (k === 'h' && (e.ctrlKey || e.shiftKey)) openFind({ replace: true });
        else return;
        e.preventDefault();
        return;
      }
      if (e.altKey) {
        if (key === 'Enter') {
          e.preventDefault();
          openDetails();
        } else if ((key === 'ArrowDown' || key === 'ArrowUp') && !e.shiftKey) {
          e.preventDefault();
          goToNextSheet(key === 'ArrowDown' ? 1 : -1);
        }
        return;
      }
      // On a button, menu, tab or link the keys keep their usual job. "?" (the shortcuts)
      // works from anywhere.
      if (onControl(e.target) && key !== '?') {
        if ((key === 'Delete' || key === 'Backspace') && inSelectionToolbar(e.target)) {
          e.preventDefault();
          deleteSelection();
        }
        return;
      }

      if (key === 'Tab') {
        // Tab adds a branch from the selected step; Shift+Tab goes back up the flow.
        // With no step selected, Tab moves focus on as usual.
        if (!single) return;
        e.preventDefault();
        if (e.shiftKey) selectParentOf(single);
        else addBranchOfSelection();
      } else if (key === 'Enter') {
        // Enter continues the flow: the next step (Yes and No after a bare decision).
        e.preventDefault();
        if (single) addChildOfSelection();
        else if (singleEdge) startEditingEdge(singleEdge);
        else if (nodes.length === 0) addFreeNode(newNodePosition());
      } else if (key === 'F2') {
        e.preventDefault();
        if (single) startEditingNode(single);
        else if (singleEdge) startEditingEdge(singleEdge);
      } else if (key === 'Delete' || key === 'Backspace') {
        e.preventDefault();
        deleteSelection();
      } else if (key in arrows) {
        e.preventDefault();
        const direction = arrows[key as keyof typeof arrows];
        // Where steps stay as put, arrows move them, as in other diagram tools. Shift+arrow
        // goes from step to step there.
        const free = getActiveSheet()?.layoutMode === 'freeform';
        if (free && nodes.length && !e.shiftKey) nudgeSelection(direction);
        else navigate(direction);
      } else if (key === 'Escape') {
        // Close the details panel first, then let go of the selection.
        if (ui.detailsOpen) closeDetails();
        else store.select({ nodes: [], edges: [] });
      } else if (key === '/') {
        e.preventDefault();
        if (nodes.length > 0) ui.set({ typeMenuOpen: true });
      } else if (key === '?') {
        e.preventDefault();
        ui.set({ shortcutsOpen: !ui.shortcutsOpen });
      } else if (key.length === 1 && key !== ' ') {
        // Typing on a selected step replaces its label.
        if (single) {
          e.preventDefault();
          startEditingNode(single, { seed: key });
        } else if (singleEdge) {
          e.preventDefault();
          startEditingEdge(singleEdge, key);
        }
      }
    }

    function onCopy(e: ClipboardEvent) {
      if (isTyping(e.target) || useEditor.getState().editing) return;
      const text = copySelectionText();
      if (!text) return;
      e.clipboardData?.setData('text/plain', text);
      e.preventDefault();
    }
    function onCut(e: ClipboardEvent) {
      onCopy(e);
      if (e.defaultPrevented) deleteSelection();
    }
    function onPaste(e: ClipboardEvent) {
      if (isTyping(e.target) || useEditor.getState().editing) return;
      const text = e.clipboardData?.getData('text/plain');
      if (!text) return;
      e.preventDefault();
      // Copied steps paste as steps, and a link goes on the selected step; any other text
      // becomes steps, one per line.
      if (!pasteText(text) && !pasteLink(text)) addOutlineText(text, newNodePosition());
    }

    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('copy', onCopy);
    document.addEventListener('cut', onCut);
    document.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('cut', onCut);
      document.removeEventListener('paste', onPaste);
    };
  }, [zoom, newNodePosition]);
}
