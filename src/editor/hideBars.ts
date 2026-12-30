import { flushSync } from 'react-dom';
import { useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { canvasHandle, focusCanvas } from './canvasHandle';

const corner = () => document.querySelector('.canvas')?.getBoundingClientRect();

let detailsWereOpen = false;

/**
 * Hide the menus and bars, or bring them back. The canvas gets bigger or smaller, but the steps
 * stay where they are on screen. The details panel goes too, and comes back with them.
 */
export function toggleBars() {
  if (!useEditor.getState().doc) return;
  const before = corner();
  const { barsHidden, detailsOpen, set, setView } = useUi.getState();
  flushSync(() => {
    if (barsHidden) setView({ detailsOpen: detailsOpen || detailsWereOpen });
    else {
      detailsWereOpen = detailsOpen;
      set({ detailsOpen: false });
    }
    set({ barsHidden: !barsHidden });
  });
  const after = corner();
  if (before && after) canvasHandle()?.moveBy(before.left - after.left, before.top - after.top);
  // What had the keyboard may be gone. A label being typed keeps it.
  if (!document.activeElement || document.activeElement === document.body) focusCanvas();
}
