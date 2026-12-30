/** The words typed, in lower case. */
const wordsOf = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean);

/** The sheets whose name has every word typed, in any order. They stay in tab order. */
export function findSheets<T extends { title: string }>(sheets: T[], query: string): T[] {
  const words = wordsOf(query);
  return sheets.filter(({ title }) => {
    const name = title.toLowerCase();
    return words.every((word) => name.includes(word));
  });
}

/** A name cut where the words typed start and end, so they can stand out. */
export function markWords(title: string, query: string): { text: string; hit: boolean }[] {
  const name = title.toLowerCase();
  const hits = new Array<boolean>(title.length).fill(false);
  for (const word of wordsOf(query))
    for (let at = name.indexOf(word); at >= 0; at = name.indexOf(word, at + 1))
      hits.fill(true, at, at + word.length);
  const parts: { text: string; hit: boolean }[] = [];
  [...title].reduce((at, char) => {
    const hit = hits[at]!;
    const last = parts.at(-1);
    if (last?.hit === hit) last.text += char;
    else parts.push({ text: char, hit });
    return at + char.length;
  }, 0);
  return parts;
}
