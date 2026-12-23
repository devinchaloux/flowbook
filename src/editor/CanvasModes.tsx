import { Hand, SquareDashedMousePointer } from 'lucide-react';
import type { MouseEvent } from 'react';
import type { SheetData } from '../format';
import { useUi } from '../store/uiStore';
import { byPointer, focusCanvas } from './canvasHandle';
import { setAutoArrange } from './commands';

/**
 * Above the canvas, always in sight: what dragging on empty canvas does, and whether steps
 * arrange themselves.
 */
export function CanvasModes({ sheet }: { sheet: SheetData }) {
  const selects = useUi((s) => s.dragSelects);
  const { setView } = useUi.getState();
  const auto = sheet.layoutMode === 'tidy';
  // After a click with the mouse, the building keys go on working.
  const done = (e: MouseEvent) => {
    if (byPointer(e)) focusCanvas();
  };
  return (
    <div className="canvas-modes" onClick={done}>
      <div className="mode-pair" role="group" aria-label="Dragging on empty canvas">
        <button
          aria-pressed={!selects}
          onClick={() => setView({ dragSelects: false })}
          title="Drag on empty canvas to move around (Shift+drag selects an area)"
        >
          <Hand size={15} aria-hidden />
          Move around
        </button>
        <button
          aria-pressed={selects}
          onClick={() => setView({ dragSelects: true })}
          title="Drag on empty canvas to select an area (Space+drag moves around)"
        >
          <SquareDashedMousePointer size={15} aria-hidden />
          Select
        </button>
      </div>
      <button
        className="switch"
        role="switch"
        aria-checked={auto}
        onClick={() => setAutoArrange(!auto)}
        title={
          auto
            ? 'Steps line themselves up. Turn off to drag them anywhere.'
            : 'Steps stay where you put them. Turn on to line them all up again.'
        }
      >
        Auto-arrange
        <span className="switch-track" aria-hidden />
        <span className="switch-state" aria-hidden>
          {auto ? 'On' : 'Off'}
        </span>
      </button>
    </div>
  );
}
