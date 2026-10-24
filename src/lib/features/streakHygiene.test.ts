import { describe, it, expect, beforeEach } from 'vitest';
import { setRepository, readSetting } from '../repo';
import { createMemoryRepository } from '../repo/memoryRepository';
import {
  STREAK_LOG_SETTING_KEY,
  getIsoWeekKey,
  readStreakLog,
  recordQueueClearedForDate,
  claimWeeklyStreakFreeze,
  calculateQualifiedStreak,
} from './streakHygiene';
import { calculateStreak } from '../stats';

describe('streakHygiene & calculateQualifiedStreak (Item 8)', () => {
  beforeEach(() => {
    setRepository(createMemoryRepository());
  });

  it('keeps legacy calculateStreak(days, today) 100% backward-compatible when no hygiene options are passed', () => {
    const days = {
      '2026-10-22': 1,
      '2026-10-23': 2,
      '2026-10-24': 1,
    };
    expect(calculateStreak(days, '2026-10-24')).toBe(3);
  });

  it('rejects days where cards covered < dailyGoal and queue was not cleared', () => {
    const days = {
      '2026-10-22': 4,
      '2026-10-23': 6,
      '2026-10-24': 3,
    };
    const res = calculateQualifiedStreak(days, '2026-10-24', {
      dailyGoal: 15,
      clearedDates: [],
      freezeUsedDates: [],
    });
    expect(res.streak).toBe(0);
    expect(res.todayQualified).toBe(false);
    expect(res.streakAtRisk).toBe(false);
  });

  it('qualifies days that either hit dailyGoal OR cleared the daily due queue', () => {
    const days = {
      '2026-10-21': 20, // Hit goal (>= 15)
      '2026-10-22': 5,  // Below goal, but cleared due queue
      '2026-10-23': 15, // Hit goal (>= 15)
      '2026-10-24': 2,  // Today: in progress, not yet qualified
    };
    const res = calculateQualifiedStreak(days, '2026-10-24', {
      dailyGoal: 15,
      clearedDates: ['2026-10-22'],
      freezeUsedDates: [],
    });
    expect(res.streak).toBe(3);
    expect(res.todayQualified).toBe(false);
    expect(res.streakAtRisk).toBe(true);
  });

  it('clears streakAtRisk as soon as today qualifies via dailyGoal or queue clearance', () => {
    const days = {
      '2026-10-23': 18,
      '2026-10-24': 15,
    };
    const res = calculateQualifiedStreak(days, '2026-10-24', {
      dailyGoal: 15,
      clearedDates: [],
      freezeUsedDates: [],
    });
    expect(res.streak).toBe(2);
    expect(res.todayQualified).toBe(true);
    expect(res.streakAtRisk).toBe(false);
  });

  it('automatically applies at most 1 streak freeze per ISO week to bridge a single missed day', () => {
    // 2026-10-21 (Wed), 2026-10-22 (Thu), 2026-10-23 (Fri - missed), 2026-10-24 (Sat) are all in ISO week 2026-W43
    expect(getIsoWeekKey('2026-10-21')).toBe('2026-W43');
    expect(getIsoWeekKey('2026-10-24')).toBe('2026-W43');

    const days = {
      '2026-10-21': 16,
      '2026-10-22': 18,
      '2026-10-23': 0, // Missed day bridged by weekly freeze
      '2026-10-24': 20,
    };
    const res = calculateQualifiedStreak(days, '2026-10-24', {
      dailyGoal: 15,
      clearedDates: [],
      freezeUsedDates: [],
    });
    expect(res.streak).toBe(3);
    expect(res.freezeUsedDates).toContain('2026-10-23');
    expect(res.freezesAvailable).toBe(0);
    expect(res.freezeUsedThisWeek).toBe(true);
  });

  it('breaks the streak if 2 days are missed in the same ISO week (only 1 freeze per week)', () => {
    const days = {
      '2026-10-20': 20, // Tue W43
      '2026-10-21': 0,  // Wed W43 (missed 1)
      '2026-10-22': 0,  // Thu W43 (missed 2)
      '2026-10-24': 20, // Sat W43
    };
    const res = calculateQualifiedStreak(days, '2026-10-24', {
      dailyGoal: 15,
      clearedDates: [],
      freezeUsedDates: [],
    });
    // Only Saturday counts; the 2-day gap in W43 cannot be bridged by 1 weekly freeze
    expect(res.streak).toBe(1);
  });

  it('persists clearedDates and claimable weekly freeze in recall.streak.log via writeSetting', () => {
    recordQueueClearedForDate('2026-10-23');
    const logAfterClear = readStreakLog();
    expect(logAfterClear.clearedDates).toContain('2026-10-23');
    expect(readSetting(STREAK_LOG_SETTING_KEY)).toBeTruthy();

    const claimed = claimWeeklyStreakFreeze('2026-10-24');
    expect(claimed.claimed).toBe(true);
    expect(claimed.log.freezeUsedDates).toContain('2026-10-24');

    // Second claim in the same ISO week is rejected (only 1 freeze per week)
    const secondClaim = claimWeeklyStreakFreeze('2026-10-22');
    expect(secondClaim.claimed).toBe(false);
  });
});
