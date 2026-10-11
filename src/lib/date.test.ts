declare const process: { env: Record<string, string | undefined> };
// Run these in a zone with DST so the transitions are real. Node re-reads TZ when it is assigned.
process.env.TZ = 'Europe/London';

import { afterEach, describe, expect, it } from 'vitest';
import { addDays, dayStartTimestamp, diffDays, getDayStartHour, setDayStartHour, srsToday } from './date';

/** Local wall-clock timestamp in the test zone. */
const local = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime();

afterEach(() => setDayStartHour(4));

describe('test environment', () => {
  it('runs in Europe/London (GMT in winter, BST in summer)', () => {
    expect(new Date(2026, 0, 15, 12).getTimezoneOffset()).toBe(0);
    expect(new Date(2026, 6, 15, 12).getTimezoneOffset()).toBe(-60);
  });
});

describe('srsToday: day rollover at the cutoff (default 04:00 local)', () => {
  it('before the cutoff still counts as the previous day', () => {
    expect(srsToday(local(2026, 10, 11, 3, 59))).toBe('2026-10-10');
    expect(srsToday(local(2026, 10, 11, 4, 0))).toBe('2026-10-11');
    expect(srsToday(local(2026, 10, 11, 23, 59))).toBe('2026-10-11');
  });

  it('handles month and year boundaries', () => {
    expect(srsToday(local(2027, 1, 1, 2))).toBe('2026-12-31');
    expect(srsToday(local(2026, 3, 1, 1))).toBe('2026-02-28');
  });

  // UK clocks go forward at 01:00 GMT on 29 March 2026 (01:00 -> 02:00 BST).
  it('spring-forward day: 04:30 BST is already the new day', () => {
    expect(srsToday(local(2026, 3, 29, 4, 30))).toBe('2026-03-29');
    expect(srsToday(local(2026, 3, 29, 3, 30))).toBe('2026-03-28');
  });

  // UK clocks go back at 02:00 BST on 25 October 2026 (02:00 -> 01:00 GMT).
  it('fall-back day: 03:30 GMT is still the previous day', () => {
    expect(srsToday(local(2026, 10, 25, 3, 30))).toBe('2026-10-24');
    expect(srsToday(local(2026, 10, 25, 4, 0))).toBe('2026-10-25');
  });

  it('dayStartTimestamp lands on the cutoff wall-clock time across DST', () => {
    expect(new Date(dayStartTimestamp('2026-03-29')).getHours()).toBe(4);
    expect(new Date(dayStartTimestamp('2026-10-25')).getHours()).toBe(4);
    // The SRS day containing the fall-back is 25 hours long, the spring-forward one 23 hours.
    expect(dayStartTimestamp('2026-10-25') - dayStartTimestamp('2026-10-24')).toBe(25 * 3_600_000);
    expect(dayStartTimestamp('2026-03-29') - dayStartTimestamp('2026-03-28')).toBe(23 * 3_600_000);
    expect(dayStartTimestamp('2026-10-26') - dayStartTimestamp('2026-10-25')).toBe(24 * 3_600_000);
  });

  it('addDays / diffDays are calendar based across DST', () => {
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29');
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30');
    expect(addDays('2026-10-24', 2)).toBe('2026-10-26');
    expect(diffDays('2026-10-24', '2026-10-26')).toBe(2);
    expect(diffDays('2026-03-28', '2026-03-30')).toBe(2);
  });
});

describe('configurable day cutoff', () => {
  it('srsToday accepts an explicit cutoff hour', () => {
    const t = local(2026, 10, 11, 2, 30);
    expect(srsToday(t, 0)).toBe('2026-10-11'); // midnight rollover
    expect(srsToday(t, 2)).toBe('2026-10-11');
    expect(srsToday(t, 3)).toBe('2026-10-10');
  });

  it('setDayStartHour changes the app-wide default and dayStartTimestamp', () => {
    setDayStartHour(0);
    expect(getDayStartHour()).toBe(0);
    expect(srsToday(local(2026, 10, 11, 0, 30))).toBe('2026-10-11');
    expect(new Date(dayStartTimestamp('2026-10-11')).getHours()).toBe(0);
    setDayStartHour(6);
    expect(srsToday(local(2026, 10, 11, 5, 59))).toBe('2026-10-10');
  });

  it('rejects out-of-range values by clamping to a whole hour 0-23', () => {
    setDayStartHour(27);
    expect(getDayStartHour()).toBe(23);
    setDayStartHour(-3);
    expect(getDayStartHour()).toBe(0);
    setDayStartHour(Number.NaN);
    expect(getDayStartHour()).toBe(4);
  });
});
