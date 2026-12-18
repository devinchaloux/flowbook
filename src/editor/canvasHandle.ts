import type { CanvasZoom } from '../shared/useCanvasZoom';

/** What the app bar's menus need from the canvas on screen: zooming and where to add. */
export interface CanvasHandle {
  zoom: CanvasZoom;
  /** The middle of the visible canvas, in flow coordinates. */
  center: () => { x: number; y: number };
}

let current: CanvasHandle | null = null;

/** The canvas registers itself while it is on screen. */
export function setCanvasHandle(handle: CanvasHandle | null) {
  current = handle;
}

export function canvasHandle(): CanvasHandle | null {
  return current;
}
