import type { SheetData } from '../format';
import { legendEntries, showsLegend } from './legendEntries';

export function Legend({ sheet }: { sheet: SheetData }) {
  if (!showsLegend(sheet)) return null;
  return (
    <div className="legend" role="group" aria-label="Legend">
      {legendEntries(sheet).map((e) => (
        <div key={e.color} className="legend-entry">
          <span className={`legend-swatch color-${e.color}`} aria-hidden />
          {e.label}
        </div>
      ))}
    </div>
  );
}
