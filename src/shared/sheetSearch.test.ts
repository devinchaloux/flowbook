import { describe, expect, it } from 'vitest';
import { findSheets, markWords } from './sheetSearch';

const sheets = ['Lead routing', 'Lead scoring', 'Renewal routing (old)'].map((title) => ({
  title,
}));
const titles = (query: string) => findSheets(sheets, query).map((s) => s.title);

describe('finding a sheet by name', () => {
  it('shows every sheet until something is typed', () => {
    expect(titles('  ')).toHaveLength(3);
  });

  it('takes parts of words, in any order and case, and keeps the tab order', () => {
    expect(titles('ROUT')).toEqual(['Lead routing', 'Renewal routing (old)']);
    expect(titles('rout lead')).toEqual(['Lead routing']);
    expect(titles('lead renewal')).toEqual([]);
  });

  it('marks what was typed in the name', () => {
    expect(markWords('Lead routing', 'rout le')).toEqual([
      { text: 'Le', hit: true },
      { text: 'ad ', hit: false },
      { text: 'rout', hit: true },
      { text: 'ing', hit: false },
    ]);
    expect(markWords('Lead routing', '')).toEqual([{ text: 'Lead routing', hit: false }]);
  });
});
