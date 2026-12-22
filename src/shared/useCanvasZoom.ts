import { useReactFlow, useReactFlowStoreApi, type InternalNode } from '@xyflow/react';
import { useMemo } from 'react';
import type { LayoutDirection } from '../format';
import {
  fitViewport,
  nextZoom,
  readableViewport,
  startStep,
  type Insets,
  type Rect,
} from './viewport';

export interface CanvasZoom {
  /** Open view: all of the sheet if it is readable, else 100% at the start of the flow. */
  readable(duration?: number): void;
  /** All of the sheet, however small (the Fit button and Shift+1). */
  fitAll(duration?: number): void;
  /** These steps (Shift+2). Does nothing without any. */
  fitSteps(ids: string[], duration?: number): void;
  zoomBy(direction: 1 | -1): void;
  zoomTo(level: number): void;
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
export const modKey = isMac ? '⌘' : 'Ctrl';
/** Find and replace. On a Mac, ⌘+H hides the app. */
export const replaceKeys = isMac ? '⌘+Shift+H' : 'Ctrl+H';

function rectOf(node: InternalNode): Rect & { id: string } {
  return {
    id: node.id,
    x: node.internals.positionAbsolute.x,
    y: node.internals.positionAbsolute.y,
    width: node.measured.width ?? node.width ?? 0,
    height: node.measured.height ?? node.height ?? 0,
  };
}

function boundsOf(rects: Rect[]): Rect | null {
  if (!rects.length) return null;
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  const right = Math.max(...rects.map((r) => r.x + r.width));
  const bottom = Math.max(...rects.map((r) => r.y + r.height));
  return { x, y, width: right - x, height: bottom - y };
}

const notContainer = (node: InternalNode) => node.type !== 'container';

/**
 * Zooming for a React Flow canvas, shared by the editor and the viewer. `insets` keeps the
 * diagram clear of anything floating over the canvas; `isStep` says which nodes a reader
 * could start from (not groups or lanes).
 */
export function useCanvasZoom(
  insets: Insets,
  direction: LayoutDirection,
  isStep: (node: InternalNode) => boolean = notContainer,
): CanvasZoom {
  const flow = useReactFlow();
  const api = useReactFlowStoreApi();
  const { top, right, bottom, left } = insets;

  return useMemo(() => {
    const pad = { top, right, bottom, left };
    const view = () => {
      const { width, height } = api.viewportStore.getState();
      return { width, height };
    };
    const limits = () => {
      const { minZoom, maxZoom } = api.optionsStore.getState();
      return { minZoom, maxZoom };
    };
    const all = () => [...api.nodesStore.getState().nodeLookup.values()].filter((n) => !n.hidden);
    const go = (vp: { x: number; y: number; zoom: number }, duration = 0) =>
      void flow.setViewport(vp, duration ? { duration } : undefined);

    return {
      readable(duration = 0) {
        const nodes = all();
        const bounds = boundsOf(nodes.map(rectOf));
        if (!bounds) return;
        const steps = nodes.filter(isStep).map(rectOf);
        const start = startStep(steps, flow.getEdges(), direction);
        go(readableViewport(bounds, start, view(), pad, direction), duration);
      },
      fitAll(duration = 200) {
        const bounds = boundsOf(all().map(rectOf));
        if (bounds) go(fitViewport(bounds, view(), pad, { ...limits(), maxZoom: 1 }), duration);
      },
      fitSteps(ids, duration = 200) {
        const wanted = new Set(ids);
        const bounds = boundsOf(
          all()
            .filter((n) => wanted.has(n.id))
            .map(rectOf),
        );
        if (bounds) go(fitViewport(bounds, view(), pad, { ...limits(), maxZoom: 1 }), duration);
      },
      zoomBy(dir) {
        const { minZoom, maxZoom } = limits();
        void flow.zoomTo(nextZoom(flow.getZoom(), dir, minZoom, maxZoom), { duration: 150 });
      },
      zoomTo(level) {
        void flow.zoomTo(level, { duration: 150 });
      },
    };
  }, [flow, api, top, right, bottom, left, direction, isStep]);
}

export type ZoomKey = 'in' | 'out' | 'reset' | 'fit' | 'selection';

/** The zoom shortcut a key press means, if any. Shift+1 and Shift+2 go by key position. */
export function zoomKeyOf(e: KeyboardEvent | React.KeyboardEvent): ZoomKey | null {
  if (e.altKey) return null;
  const mod = e.ctrlKey || e.metaKey;
  if (mod) {
    if (e.key === '=' || e.key === '+') return 'in';
    if (e.key === '-' || e.key === '_') return 'out';
    if (e.key === '0') return 'reset';
    return null;
  }
  if (e.shiftKey && e.code === 'Digit1') return 'fit';
  if (e.shiftKey && e.code === 'Digit2') return 'selection';
  return null;
}

export function runZoomKey(key: ZoomKey, zoom: CanvasZoom, selection: string[]) {
  if (key === 'in') zoom.zoomBy(1);
  else if (key === 'out') zoom.zoomBy(-1);
  else if (key === 'reset') zoom.zoomTo(1);
  else if (key === 'fit') zoom.fitAll();
  else zoom.fitSteps(selection);
}
