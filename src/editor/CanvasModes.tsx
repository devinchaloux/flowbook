import { MoveDown, MoveRight } from 'lucide-react';
import type { MouseEvent } from 'react';
import type { SheetData } from '../format';
import { byPointer, focusCanvas } from './canvasHandle';
import { directionNames, setAutoArrange, turnSheet } from './commands';

/** Above the canvas, always in sight: which way the sheet runs, and whether steps arrange themselves. */
export function CanvasModes({ sheet }: { sheet: SheetData }) {
  const auto = sheet.layoutMode === 'tidy';
  // After a click with the mouse, the building keys go on working.
  const done = (e: MouseEvent) => {
    if (byPointer(e)) focusCanvas();
  };
  return (
    <div className="canvas-modes" onClick={done}>
      <div className="mode-pair" role="group" aria-label="Direction">
        {(['down', 'right'] as const).map((way) => {
          const Icon = way === 'down' ? MoveDown : MoveRight;
          return (
            <button
              key={way}
              aria-pressed={sheet.layoutDirection === way}
              onClick={() => turnSheet(way)}
              title={`Run the whole sheet ${directionNames[way].toLowerCase()}`}
            >
              <Icon size={15} aria-hidden />
              <span>{directionNames[way]}</span>
            </button>
          );
        })}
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
