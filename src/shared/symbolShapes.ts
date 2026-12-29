import type { SymbolName } from '../format';

/** Half the outline's 1.5px line, so the line stays inside the step's box. */
const LINE = 0.75;
/** How far a slanted side leans, from top to bottom. */
const SLANT = 18;
/** Height of a document's wave, above and below its bottom edge. */
const WAVE = 5;
/** How far each sheet of a stack of documents shows behind the one in front. */
const SHEET = 4;
/** Half the height of a database's lid. */
const LID = 7;

/** How far an outline can reach past its step's box, with its line: a page is cut clear of it. */
export const SYMBOL_OVERHANG = SLANT / 2 + 1;

/**
 * A flowchart symbol's outline, for a step this size. The middle of each side is on the step's
 * box, where connectors attach, so slanted and wavy sides reach a few pixels past it. Every part
 * runs clockwise: parts that overlap would otherwise cut holes in the fill.
 */
export function symbolPath(symbol: SymbolName, width: number, height: number): string {
  const [l, t, r, b] = [LINE, LINE, width - LINE, height - LINE];
  const lean = SLANT / 2;
  const sheet = (left: number, top: number, right: number) => {
    const quarter = (right - left) / 4;
    return (
      `M${left} ${top}H${right}V${b}Q${right - quarter} ${b - 2 * WAVE} ${left + 2 * quarter} ${b}` +
      `Q${left + quarter} ${b + 2 * WAVE} ${left} ${b}Z`
    );
  };
  switch (symbol) {
    case 'subprocess':
      return `M${l} ${t}H${r}V${b}H${l}ZM10 ${t}V${b}M${width - 10} ${t}V${b}`;
    case 'data':
      return `M${l + lean} ${t}H${r + lean}L${r - lean} ${b}H${l - lean}Z`;
    case 'document':
      return sheet(l, t, r);
    case 'documents': {
      // Only the edges that show of the sheets behind; the fill is one color throughout.
      const behind = [2, 1].map((n) => {
        const [x, y] = [l + n * SHEET, t + (2 - n) * SHEET];
        const right = r - (2 - n) * SHEET;
        return `M${x} ${y + SHEET}V${y}H${right}V${b - n * SHEET}H${right - SHEET}`;
      });
      return [...behind, sheet(l, t + 2 * SHEET, r - 2 * SHEET)].join('');
    }
    case 'database': {
      const arc = `A${(r - l) / 2} ${LID} 0 0 1`;
      return (
        `M${l} ${t + LID}${arc} ${r} ${t + LID}V${b - LID}${arc} ${l} ${b - LID}Z` +
        `M${r} ${t + LID}${arc} ${l} ${t + LID}`
      );
    }
    case 'manual':
      return `M${l - lean} ${t}H${r + lean}L${r - lean} ${b}H${l + lean}Z`;
    case 'manualInput':
      return `M${l} ${t + 6}L${r} ${t - 6}V${b}H${l}Z`;
    case 'preparation':
      return `M${l} ${height / 2}L${l + 16} ${t}H${r - 16}L${r} ${height / 2}L${r - 16} ${b}H${l + 16}Z`;
    case 'wait': {
      const round = Math.min(28, height / 2);
      return `M${l} ${t}H${r - round}A${round} ${(b - t) / 2} 0 0 1 ${r - round} ${b}H${l}Z`;
    }
    case 'onPage': {
      const arc = `A${(r - l) / 2} ${(b - t) / 2} 0 0 1`;
      return `M${l} ${height / 2}${arc} ${r} ${height / 2}${arc} ${l} ${height / 2}Z`;
    }
    case 'offPage':
      return `M${l} ${t}H${r}V${b - 14}L${width / 2} ${b}L${l} ${b - 14}Z`;
  }
}
