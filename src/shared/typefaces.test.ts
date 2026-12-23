import { describe, expect, it } from 'vitest';
import { BrandTheme, createWorkbook, parseFlowbook, serializeFlowbook } from '../format';
import { fontStackOf } from './brand';
import { typefaceOf } from './typefaces';

describe('typefaces', () => {
  it('uses the typeface, or the computer’s font when there is none', () => {
    expect(fontStackOf(undefined)).toMatch(/^system-ui/);
    expect(fontStackOf(BrandTheme.parse({ font: 'serif' }))).toMatch(/^Charter/);
    expect(fontStackOf(BrandTheme.parse({ typeface: 'raleway' }))).toMatch(/^'Raleway', system-ui/);
  });

  it('opens and keeps a typeface from a newer version, showing the computer’s font', () => {
    const file = createWorkbook('Newer');
    file.workbook.theme = BrandTheme.parse({ font: 'serif', typeface: 'not-made-yet' });
    const reopened = parseFlowbook(serializeFlowbook(file));
    expect(reopened.workbook.theme?.typeface).toBe('not-made-yet');
    expect(typefaceOf(reopened.workbook.theme)).toBeUndefined();
    expect(typefaceOf({ typeface: 'constructor' })).toBeUndefined();
    expect(fontStackOf(reopened.workbook.theme)).toMatch(/^Charter/);
  });
});
