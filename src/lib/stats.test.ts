declare const process: { env: Record<string, string | undefined> };
process.env.TZ = 'Europe/London';

import { afterEach, describe, expect, it } from 'vitest';
import { setDayStartHour, srsToday } from './date';
import { calculateStreak, distributePercentages100 } from './stats';

const local = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();

afterEach(() => setDayStartHour(0));

describe('distributePercentages100', () => {
  it('distributes percentages using Largest Remainder Method so sum is strictly 100%', () => {
    // BUG 9 repro: [1, 1, 20, 2] -> 24 total.
    // Naive round: 4%, 4%, 83%, 8% = 99%.
    const result = distributePercentages100([1, 1, 20, 2]);
    const sum = result.reduce((a, b) => a + b, 0);
    expect(sum).toBe(100);
    expect(result).toEqual([4, 4, 84, 8]);
  });

  it('handles empty and 0 counts gracefully', () => {
    expect(distributePercentages100([0, 0, 0, 0])).toEqual([0, 0, 0, 0]);
    expect(distributePercentages100([])).toEqual([]);
  });
});

describe('calculateStreak', () => {
  it('is 0 with no history', () => {
    expect(calculateStreak({}, '2026-10-11')).toBe(0);
  });

  it('counts consecutive days ending today', () => {
    const days = { '2026-10-09': 3, '2026-10-10': 5, '2026-10-11': 1 };
    expect(calculateStreak(days, '2026-10-11')).toBe(3);
  });

  it('keeps yesterday\'s streak alive while today has no reviews yet', () => {
    const days = { '2026-10-09': 3, '2026-10-10': 5 };
    expect(calculateStreak(days, '2026-10-11')).toBe(2);
  });

  it('is broken by a missed day even if earlier days in the week were active', () => {
    // Four active days earlier in the week but nothing yesterday or today: streak is 0.
    const days = { '2026-10-05': 1, '2026-10-06': 1, '2026-10-07': 1, '2026-10-08': 1 };
    expect(calculateStreak(days, '2026-10-11')).toBe(0);
  });

  it('ignores zero-count days', () => {
    expect(calculateStreak({ '2026-10-10': 0, '2026-10-11': 2 }, '2026-10-11')).toBe(1);
  });

  it('spans both DST transitions without gaps or double counting', () => {
    const spring: Record<string, number> = {};
    for (const d of ['2026-03-27', '2026-03-28', '2026-03-29', '2026-03-30']) spring[d] = 1;
    expect(calculateStreak(spring, '2026-03-30')).toBe(4);
    const autumn: Record<string, number> = {};
    for (const d of ['2026-10-23', '2026-10-24', '2026-10-25', '2026-10-26']) autumn[d] = 1;
    expect(calculateStreak(autumn, '2026-10-26')).toBe(4);
  });

  it('a late-night session before the cutoff counts towards the previous day', () => {
    // Review at 01:30 on the 11th with a 04:00 cutoff is logged against the 10th.
    setDayStartHour(4);
    const key = srsToday(local(2026, 10, 11, 1, 30));
    expect(key).toBe('2026-10-10');
    const days = { '2026-10-09': 1, [key]: 1 };
    // At 10:00 on the 11th nothing has been done "today", the streak (9th, 10th) is still alive.
    expect(calculateStreak(days, srsToday(local(2026, 10, 11, 10)))).toBe(2);
  });

  it('defaults "today" to the current SRS day using the configured cutoff', () => {
    const today = srsToday();
    expect(calculateStreak({ [today]: 1 })).toBe(1);
  });
});
