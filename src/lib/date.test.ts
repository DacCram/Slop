declare const process: { env: Record<string, string | undefined> };
// Run these in a zone with DST so the transitions are real. Node re-reads TZ when it is assigned.
process.env.TZ = 'Europe/London';

import { afterEach, describe, expect, it } from 'vitest';
import {
  addDays,
  dayStartTimestamp,
  diffDays,
  formatDays,
  formatMinutes,
  formatUntil,
  getDayStartHour,
  setDayStartHour,
  srsToday,
} from './date';

/** Local wall-clock timestamp in the test zone. */
const local = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime();

afterEach(() => setDayStartHour(0));

describe('test environment', () => {
  it('runs in Europe/London (GMT in winter, BST in summer)', () => {
    expect(new Date(2026, 0, 15, 12).getTimezoneOffset()).toBe(0);
    expect(new Date(2026, 6, 15, 12).getTimezoneOffset()).toBe(-60);
  });
});

describe('srsToday: day rollover at local midnight (default 00:00 local)', () => {
  it('rolls over cleanly at local midnight in device timezone', () => {
    expect(srsToday(local(2026, 10, 10, 23, 59))).toBe('2026-10-10');
    expect(srsToday(local(2026, 10, 11, 0, 0))).toBe('2026-10-11');
    expect(srsToday(local(2026, 10, 11, 0, 30))).toBe('2026-10-11');
    expect(srsToday(local(2026, 10, 11, 23, 59))).toBe('2026-10-11');
  });

  it('handles month and year boundaries', () => {
    expect(srsToday(local(2026, 12, 31, 23, 59))).toBe('2026-12-31');
    expect(srsToday(local(2027, 1, 1, 0, 1))).toBe('2027-01-01');
    expect(srsToday(local(2026, 3, 1, 0, 30))).toBe('2026-03-01');
  });

  // UK clocks go forward at 01:00 GMT on 29 March 2026 (01:00 -> 02:00 BST).
  it('spring-forward day: local midnight rolls over cleanly', () => {
    expect(srsToday(local(2026, 3, 28, 23, 59))).toBe('2026-03-28');
    expect(srsToday(local(2026, 3, 29, 0, 30))).toBe('2026-03-29');
    expect(srsToday(local(2026, 3, 29, 4, 30))).toBe('2026-03-29');
  });

  // UK clocks go back at 02:00 BST on 25 October 2026 (02:00 -> 01:00 GMT).
  it('fall-back day: local midnight rolls over cleanly', () => {
    expect(srsToday(local(2026, 10, 24, 23, 59))).toBe('2026-10-24');
    expect(srsToday(local(2026, 10, 25, 0, 30))).toBe('2026-10-25');
    expect(srsToday(local(2026, 10, 25, 4, 0))).toBe('2026-10-25');
  });

  it('dayStartTimestamp lands on the cutoff wall-clock time across DST', () => {
    expect(new Date(dayStartTimestamp('2026-03-29')).getHours()).toBe(0);
    expect(new Date(dayStartTimestamp('2026-10-25')).getHours()).toBe(0);
    // The SRS day containing the fall-back is 25 hours long, the spring-forward one 23 hours.
    expect(dayStartTimestamp('2026-10-26') - dayStartTimestamp('2026-10-25')).toBe(25 * 3_600_000);
    expect(dayStartTimestamp('2026-03-30') - dayStartTimestamp('2026-03-29')).toBe(23 * 3_600_000);
    expect(dayStartTimestamp('2026-10-25') - dayStartTimestamp('2026-10-24')).toBe(24 * 3_600_000);
    expect(dayStartTimestamp('2026-03-29') - dayStartTimestamp('2026-03-28')).toBe(24 * 3_600_000);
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
    expect(getDayStartHour()).toBe(0);
  });
});

describe('formatMinutes & formatDays intervals (kills Mutant 17)', () => {
  it('strictly distinguishes <1m from 1m at the exact 1-minute boundary', () => {
    expect(formatMinutes(0)).toBe('<1m');
    expect(formatMinutes(0.5)).toBe('<1m');
    expect(formatMinutes(0.99)).toBe('<1m');
    expect(formatMinutes(1)).toBe('1m'); // Mutant 17 changed mins < 1 to mins <= 1 which returned '<1m'
    expect(formatMinutes(5)).toBe('5m');
    expect(formatMinutes(60)).toBe('1h');
    expect(formatMinutes(1440)).toBe('1d');
  });

  it('formats day intervals correctly in days under 1 year and years above', () => {
    expect(formatDays(1)).toBe('1d');
    expect(formatDays(6)).toBe('6d');
    expect(formatDays(30)).toBe('30d');
    expect(formatDays(39)).toBe('39d');
    expect(formatDays(45)).toBe('45d');
    expect(formatDays(364)).toBe('364d');
    expect(formatDays(365)).toBe('1y');
    expect(formatDays(730)).toBe('2y');
  });

  it('formats relative due phrases (formatUntil) in days for intervals under 365 days', () => {
    const base = local(2026, 6, 1, 12, 0); // midday
    expect(formatUntil(base, base)).toBe('now');
    expect(formatUntil(base + 5 * 60_000, base)).toBe('in 5 minutes');
    expect(formatUntil(base + 120 * 60_000, base)).toBe('in 2 hours');
    expect(formatUntil(base + 24 * 3_600_000, base)).toBe('tomorrow');
    // 2 days
    expect(formatUntil(base + 2 * 86_400_000, base)).toBe('in 2 days');
    // 30 days
    expect(formatUntil(base + 30 * 86_400_000, base)).toBe('in 30 days');
    // 45 days
    expect(formatUntil(base + 45 * 86_400_000, base)).toBe('in 45 days');
    // 100 days
    expect(formatUntil(base + 100 * 86_400_000, base)).toBe('in 100 days');
    // 365 days
    expect(formatUntil(base + 365 * 86_400_000, base)).toBe('in 1 years');
  });
});

