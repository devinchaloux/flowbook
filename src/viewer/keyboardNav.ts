export type Direction = 'up' | 'down' | 'left' | 'right';
export interface Box {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The step an arrow key moves to: the nearest one whose center lies that way, favoring steps
 * in line with this one over steps off to the side. Works the same for top-down, left-to-right
 * and Freeform sheets, because it goes by what the reader sees.
 */
export function nearestInDirection(
  boxes: readonly Box[],
  fromId: string,
  direction: Direction,
): string | undefined {
  const from = boxes.find((b) => b.id === fromId);
  if (!from) return undefined;
  const center = (b: Box) => [b.x + b.width / 2, b.y + b.height / 2] as const;
  const [fx, fy] = center(from);
  let best: { id: string; score: number } | undefined;
  for (const box of boxes) {
    if (box.id === fromId) continue;
    const [x, y] = center(box);
    const [dx, dy] = [x - fx, y - fy];
    const ahead = { up: -dy, down: dy, left: -dx, right: dx }[direction];
    const aside = Math.abs(direction === 'up' || direction === 'down' ? dx : dy);
    // Ahead, and not too far off to the side: within about 56° either way of straight ahead.
    if (ahead <= 1 || aside > ahead * 1.5) continue;
    const score = ahead + aside * 2;
    if (!best || score < best.score) best = { id: box.id, score };
  }
  return best?.id;
}
