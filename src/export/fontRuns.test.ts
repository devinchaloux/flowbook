import { describe, expect, it } from 'vitest';
import { toSvg } from './drawing';
import { fontRuns } from './fontRuns';

const latin = (code: number) => code < 0x250;
const more = (code: number) => code < 0x2200;

describe('text a font can only partly draw', () => {
  it('uses the backup font for just the characters the font lacks', () => {
    expect(fontRuns('Lead → MQL', latin, more)).toEqual([
      { text: 'Lead ', backup: false },
      { text: '→', backup: true },
      { text: ' MQL', backup: false },
    ]);
    expect(fontRuns('Lead to MQL', latin, more)).toEqual([{ text: 'Lead to MQL', backup: false }]);
    // Neither font has it, so there is nothing to gain by switching.
    expect(fontRuns('A 漢', latin, more)).toEqual([{ text: 'A 漢', backup: false }]);
  });

  it('writes the pieces into one centered line of an SVG', () => {
    const text = { kind: 'text', x: 5, y: 9, size: 10, weight: 400, color: '#000000' } as const;
    const svg = toSvg(
      { width: 10, height: 10, items: [{ ...text, text: 'A → <B>' }] },
      {
        fontFamily: 'Lora',
        boldAt: 550,
        backup: { fontFamily: 'Inter', runs: (t) => fontRuns(t, latin, more) },
      },
    );
    expect(svg).toContain(
      '<tspan font-family="Lora">A </tspan><tspan font-family="Inter">→</tspan><tspan font-family="Lora"> &lt;B&gt;</tspan>',
    );
  });
});
