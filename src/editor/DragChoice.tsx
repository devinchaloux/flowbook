import { Panel } from '@xyflow/react';
import { Hand, SquareDashedMousePointer } from 'lucide-react';
import { useUi } from '../store/uiStore';
import { byPointer, focusCanvas } from './canvasHandle';

/** In the bottom-left corner: what dragging on empty canvas does. It reads as a sentence. */
export function DragChoice() {
  const selects = useUi((s) => s.dragSelects);
  const { setView } = useUi.getState();
  return (
    <Panel
      position="bottom-left"
      className="zoom-control drag-choice"
      role="group"
      aria-label="Dragging on empty canvas"
      onClick={(e) => byPointer(e) && focusCanvas()}
    >
      <span className="muted" aria-hidden>
        Drag to
      </span>
      <button
        aria-pressed={!selects}
        onClick={() => setView({ dragSelects: false })}
        title="Dragging empty canvas moves around the sheet. Hold Shift to select instead."
      >
        <Hand size={15} aria-hidden />
        <span>Move around</span>
      </button>
      <button
        aria-pressed={selects}
        onClick={() => setView({ dragSelects: true })}
        title="Dragging empty canvas draws a box that selects the steps in it. Hold Space to move around instead."
      >
        <SquareDashedMousePointer size={15} aria-hidden />
        <span>Select</span>
      </button>
    </Panel>
  );
}
