import type { CanvasZoom } from '../shared/useCanvasZoom';

/** What the app bar's menus need from the canvas on screen: zooming and where to add. */
export interface CanvasHandle {
  zoom: CanvasZoom;
  /** The middle of the visible canvas, in flow coordinates. */
  center: () => { x: number; y: number };
  /** Move the view by this many pixels on screen. */
  moveBy: (dx: number, dy: number) => void;
}

let current: CanvasHandle | null = null;

/** The canvas registers itself while it is on screen. */
export function setCanvasHandle(handle: CanvasHandle | null) {
  current = handle;
}

export function canvasHandle(): CanvasHandle | null {
  return current;
}

/**
 * Put the keyboard back on the canvas: the selected step if there is one, else the canvas
 * itself. Used when a menu, toolbar or panel is done with the keyboard.
 */
export function focusCanvas() {
  const target =
    document.querySelector<HTMLElement>('.react-flow__node.selected') ??
    document.querySelector<HTMLElement>('.canvas');
  if (!target) return;
  // The ring around the canvas is for people who Tab to it, not for the keyboard coming back.
  if (target.matches('.canvas')) {
    target.dataset.returned = '';
    target.addEventListener('blur', () => delete target.dataset.returned, { once: true });
  }
  target.focus({ preventScroll: true });
}

/**
 * Whether a button was clicked, not pressed with a key. Then the canvas takes the keyboard
 * back, or Enter would press that button again instead of adding a step.
 */
export const byPointer = (e: { detail: number }) => e.detail > 0;
