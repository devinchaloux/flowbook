import { useEffect } from 'react';
import { useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { runZoomKey, zoomKeyOf, type CanvasZoom } from '../shared/useCanvasZoom';
import {
  addChildOfSelection,
  addOutlineText,
  addFreeNode,
  addSiblingOfSelection,
  bufferTypeAhead,
  closeDetails,
  copySelectionText,
  deleteSelection,
  duplicateSelection,
  groupSelection,
  ungroupSelection,
  navigate,
  openDetails,
  pasteText,
  selectAll,
  selectParentOf,
  startEditingEdge,
  startEditingNode,
} from './commands';

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}

const arrows = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
} as const;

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
      const zoomKey = zoomKeyOf(e);
      if (zoomKey) {
        e.preventDefault();
        runZoomKey(zoomKey, zoom, nodes);
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key;

      if (mod) {
        const k = key.toLowerCase();
        if (k === 'z' && !e.shiftKey) store.undo();
        else if ((k === 'z' && e.shiftKey) || k === 'y') store.redo();
        else if (k === 'a') selectAll();
        else if (k === 'd') duplicateSelection();
        else if (k === 'g' && e.shiftKey) ungroupSelection();
        else if (k === 'g') groupSelection();
        else if (k === 'f') ui.set({ findOpen: true });
        else return;
        e.preventDefault();
        return;
      }
      if (e.altKey) {
        if (key === 'Enter') {
          e.preventDefault();
          openDetails();
        }
        return;
      }
      // Let Enter and Space activate a focused button as usual.
      if (
        (key === 'Enter' || key === ' ') &&
        (e.target as HTMLElement | null)?.tagName === 'BUTTON'
      )
        return;

      const single = nodes.length === 1 && edges.length === 0 ? nodes[0]! : null;
      const singleEdge = edges.length === 1 && nodes.length === 0 ? edges[0]! : null;

      if (key === 'Tab') {
        e.preventDefault();
        if (single && e.shiftKey) selectParentOf(single);
        else if (single) addChildOfSelection();
      } else if (key === 'Enter') {
        e.preventDefault();
        if (single) addSiblingOfSelection();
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
        navigate(arrows[key as keyof typeof arrows]);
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
      // Copied steps paste as steps; any other text becomes steps, one per line.
      if (!pasteText(text)) addOutlineText(text, newNodePosition());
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
