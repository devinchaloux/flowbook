import { describe, expect, it } from 'vitest';
import { thinned, withVersion, type Version } from './versions';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const start = new Date(2026, 11, 1, 9, 0).getTime();
const at = (time: number, fixed = false): Version => ({
  at: time,
  fileName: 'a.flowbook',
  sheets: 1,
  steps: 1,
  fixed,
});
const minutes = (list: Version[]) => list.map((v) => (v.at - start) / MIN);

describe('earlier versions', () => {
  it('keeps one about every ten minutes of work, and the latest', () => {
    let list = [at(start, true)];
    for (let m = 1; m <= 35; m++) list = withVersion(list, at(start + m * MIN));
    expect(minutes(list)).toEqual([0, 9, 18, 27, 35]);
  });

  it('never writes over a version kept for good, or one from another file', () => {
    const list = [at(start, true), at(start + MIN, true)];
    expect(withVersion(list, at(start + 2 * MIN))).toHaveLength(3);
    const copy = { ...at(start + MIN), fileName: 'copy.flowbook' };
    expect(withVersion([at(start), copy], at(start + 2 * MIN))).toHaveLength(3);
  });

  it('keeps fewer as they get older, and none after 60 days', () => {
    const now = start + 90 * DAY;
    const every10 = Array.from({ length: 144 * 90 }, (_, i) => at(start + i * 10 * MIN));
    const kept = thinned([...every10, at(now)], now);
    expect(kept.length).toBeLessThan(110);
    expect(now - kept[0]!.at).toBeLessThanOrEqual(60 * DAY);
    expect(kept.filter((v) => now - v.at < 3 * HOUR)).toHaveLength(18);
    expect(kept.at(-1)!.at).toBe(now);
  });
});
