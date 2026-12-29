import { flushSync } from 'react-dom';
import { useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { canvasHandle, focusCanvas } from './canvasHandle';

const corner = () => document.querySelector('.canvas')?.getBoundingClientRect();

/**
 * Hide the menus and bars, or bring them back. The canvas gets bigger or smaller, but the steps
 * stay where they are on screen.
 */
export function toggleBars() {
  if (!useEditor.getState().doc) return;
  const before = corner();
  flushSync(() => useUi.getState().set({ barsHidden: !useUi.getState().barsHidden }));
  const after = corner();
  if (before && after) canvasHandle()?.moveBy(before.left - after.left, before.top - after.top);
  // What had the keyboard may be gone. A label being typed keeps it.
  if (!document.activeElement || document.activeElement === document.body) focusCanvas();
}
