import { Minus, Plus, Scan } from 'lucide-react';
import { Panel, useViewportStore } from '@xyflow/react';
import type { MouseEvent, ReactNode } from 'react';
import { modKey, type CanvasZoom } from './useCanvasZoom';

/** −, the zoom level (click for 100%), + and Fit, in the bottom-right corner. */
export function ZoomControl({
  zoom,
  children,
  onClick,
}: {
  zoom: CanvasZoom;
  children?: ReactNode;
  /** After a click on any of its buttons. */
  onClick?: (e: MouseEvent) => void;
}) {
  const level = useViewportStore((s) => Math.round(s.transform[2] * 100));
  return (
    <Panel
      position="bottom-right"
      className="zoom-control"
      role="toolbar"
      aria-label="Zoom"
      onClick={onClick}
    >
      {children}
      <button
        onClick={() => zoom.zoomBy(-1)}
        aria-label="Zoom out"
        title={`Zoom out (${modKey}+−)`}
      >
        <Minus size={15} aria-hidden />
      </button>
      <button
        className="zoom-level"
        onClick={() => zoom.zoomTo(1)}
        aria-label={`Zoom ${level}%: zoom to 100%`}
        title={`Zoom to 100% (${modKey}+0)`}
      >
        {level}%
      </button>
      <button onClick={() => zoom.zoomBy(1)} aria-label="Zoom in" title={`Zoom in (${modKey}+=)`}>
        <Plus size={15} aria-hidden />
      </button>
      <button onClick={() => zoom.fitAll()} title="Fit the whole sheet in view (Shift+1)">
        <Scan size={15} aria-hidden />
        Fit
      </button>
    </Panel>
  );
}
