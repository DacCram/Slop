import { describe, it, expect, beforeEach } from 'vitest';
import { setRepository, readSetting } from '../repo';
import { createMemoryRepository } from '../repo/memoryRepository';
import {
  STREAK_LOG_SETTING_KEY,
  readStreakLog,
  recordQueueClearedForDate,
  calculateQualifiedStreak,
} from './streakHygiene';
import { calculateStreak } from '../stats';

describe('streakHygiene & calculateQualifiedStreak (Sections 10 & 11)', () => {
  beforeEach(() => {
    setRepository(createMemoryRepository());
  });

  it('keeps calculateStreak(days, today) consistent with calculateQualifiedStreak', () => {
    const days = {
      '2026-10-22': 1,
      '2026-10-23': 2,
      '2026-10-24': 1,
    };
    expect(calculateStreak(days, '2026-10-24')).toBe(3);
  });

  it('qualifies a day with even a single review (1 review qualifies)', () => {
    const days = {
      '2026-10-23': 1,
      '2026-10-24': 1,
    };
    const res = calculateQualifiedStreak(days, '2026-10-24');
    expect(res.streak).toBe(2);
    expect(res.todayQualified).toBe(true);
    expect(res.streakAtRisk).toBe(false);
  });

  it('does not reset streak if today has 0 reviews yet, but marks streakAtRisk', () => {
    const days = {
      '2026-10-21': 5,
      '2026-10-22': 1,
      '2026-10-23': 2,
      '2026-10-24': 0, // Today: 0 reviews
    };
    const res = calculateQualifiedStreak(days, '2026-10-24');
    expect(res.streak).toBe(3);
    expect(res.todayQualified).toBe(false);
    expect(res.streakAtRisk).toBe(true);
  });

  it('breaks the streak when a previous day was completely missed (zero freeze mechanics)', () => {
    const days = {
      '2026-10-21': 5,
      '2026-10-22': 0, // Missed day
      '2026-10-23': 2,
      '2026-10-24': 1,
    };
    const res = calculateQualifiedStreak(days, '2026-10-24');
    // Only Oct 23 and Oct 24 count; missed Oct 22 breaks the streak with no freeze
    expect(res.streak).toBe(2);
  });

  it('persists clearedDates in recall.streak.log via writeSetting', () => {
    recordQueueClearedForDate('2026-10-23');
    const logAfterClear = readStreakLog();
    expect(logAfterClear.clearedDates).toContain('2026-10-23');
    expect(readSetting(STREAK_LOG_SETTING_KEY)).toBeTruthy();
  });
});
