import { describe, expect, it } from 'vitest';
import { createWorkbook } from '../format';
import { decodeFragment, encodeFragment } from '../share/link';
import { documentPart, hashWithSheet, sheetInHash } from './sheetHistory';

describe('the open sheet in the address', () => {
  it('goes after the document in a view-only link, replacing the last one', () => {
    const one = hashWithSheet('#d=abc', 'first');
    expect(one).toBe('#d=abc&s=first');
    expect(hashWithSheet(one, 'a&b')).toBe('#d=abc&s=a%26b');
    expect(sheetInHash('#d=abc&s=a%26b')).toBe('a&b');
    expect(documentPart('#d=abc&s=a%26b')).toBe('d=abc');
  });

  it('stands alone in an exported file', () => {
    expect(hashWithSheet('', 'first')).toBe('#s=first');
    expect(documentPart('#s=first')).toBe('');
    expect(sheetInHash('')).toBeUndefined();
  });

  it('ignores a damaged sheet name', () => {
    expect(sheetInHash('#d=abc&s=%E0%A4')).toBeUndefined();
  });

  it('leaves the document readable', async () => {
    const file = createWorkbook('Shared');
    const link = `#${await encodeFragment(file)}`;
    const opened = await decodeFragment(hashWithSheet(link, file.sheets[0]!.id));
    expect(opened.workbook.title).toBe('Shared');
  });
});
