/** A piece of text drawn in one font. */
export interface FontRun {
  text: string;
  /** Drawn in the backup font, because the main one lacks these characters. */
  backup: boolean;
}

/**
 * Split text by the font that can draw it. A PDF has no fonts to fall back on: a character its
 * font lacks (an arrow, in several typefaces) would silently go missing.
 * Spaces stay with the text before them, so words keep their font's own spacing.
 */
export function fontRuns(
  text: string,
  inMain: (code: number) => boolean,
  inBackup: (code: number) => boolean,
): FontRun[] {
  const runs: FontRun[] = [];
  for (const char of text) {
    const code = char.codePointAt(0)!;
    const last = runs.at(-1);
    const backup = !/\s/.test(char) && !inMain(code) && inBackup(code);
    if (last && last.backup === backup) last.text += char;
    else runs.push({ text: char, backup });
  }
  return runs;
}
