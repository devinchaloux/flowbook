/** Parts of a map that have no place in Flowbook, by what people call one, and how many. */
export type Lost = Map<string, number>;

const plurals: Record<string, string> = {
  'box inside a box': 'boxes inside boxes',
  'line to a box': 'lines to boxes',
  'link within a map': 'links within a map',
};

/** "3 pictures and 1 icon", or nothing. */
export function describeLost(lost: Lost): string {
  const parts = [...lost].map(
    ([what, n]) => `${n} ${n === 1 ? what : (plurals[what] ?? `${what}s`)}`,
  );
  return new Intl.ListFormat('en', { type: 'conjunction' }).format(parts);
}
