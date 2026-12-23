/**
 * Fonts that come with Flowbook, so they look the same on every computer, in client copies and
 * in PDFs. All are under the SIL Open Font License. The font files are in typefaceFiles.ts.
 *
 * The file stores the key. A key this version doesn't know shows the brand's `font` instead.
 */
export const typefaces = {
  inter: { name: 'Inter', family: 'Inter' },
  'open-sans': { name: 'Open Sans', family: 'Open Sans' },
  montserrat: { name: 'Montserrat', family: 'Montserrat' },
  poppins: { name: 'Poppins', family: 'Poppins' },
  raleway: { name: 'Raleway', family: 'Raleway' },
  lora: { name: 'Lora (serif)', family: 'Lora' },
} as const;

export type TypefaceId = keyof typeof typefaces;

export const typefaceIds = Object.keys(typefaces) as TypefaceId[];

/** The typeface a workbook uses, or undefined for a font already on the reader's computer. */
export function typefaceOf(theme: { typeface?: string } | undefined): TypefaceId | undefined {
  const id = theme?.typeface;
  return id !== undefined && Object.hasOwn(typefaces, id) ? (id as TypefaceId) : undefined;
}
