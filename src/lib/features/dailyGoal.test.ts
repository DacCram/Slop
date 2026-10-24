import { describe, it, expect, beforeEach } from 'vitest';
import { setRepository, readSetting } from '../repo';
import { createMemoryRepository } from '../repo/memoryRepository';
import {
  DAILY_GOAL_SETTING_KEY,
  DEFAULT_DAILY_GOAL,
  MIN_DAILY_GOAL,
  MAX_DAILY_GOAL,
  DAILY_GOAL_PRESETS,
  clampDailyGoal,
  readDailyGoal,
  writeDailyGoal,
  stepDailyGoal,
  calculateDailyGoalProgress,
} from './dailyGoal';

describe('dailyGoal feature helper (Item 6)', () => {
  beforeEach(() => {
    setRepository(createMemoryRepository());
  });

  it('exposes presets 15, 30, 50, 100 and sensible default (30)', () => {
    expect(DAILY_GOAL_PRESETS).toEqual([15, 30, 50, 100]);
    expect(DEFAULT_DAILY_GOAL).toBe(30);
    expect(readDailyGoal()).toBe(30);
  });

  it('clamps invalid, negative, or out-of-range goals safely', () => {
    expect(clampDailyGoal(NaN)).toBe(DEFAULT_DAILY_GOAL);
    expect(clampDailyGoal(-10)).toBe(MIN_DAILY_GOAL);
    expect(clampDailyGoal(1)).toBe(MIN_DAILY_GOAL);
    expect(clampDailyGoal(9999)).toBe(MAX_DAILY_GOAL);
    expect(clampDailyGoal(45.6)).toBe(46);
  });

  it('persists daily goal via writeSetting("recall.daily.goal", ...) and reads it back', () => {
    const saved = writeDailyGoal(50);
    expect(saved).toBe(50);
    expect(readSetting(DAILY_GOAL_SETTING_KEY)).toBe('50');
    expect(readDailyGoal()).toBe(50);
  });

  it('steps daily goal up and down in increments of 5 within bounds', () => {
    writeDailyGoal(30);
    expect(stepDailyGoal(30, 1)).toBe(35);
    expect(readDailyGoal()).toBe(35);
    expect(stepDailyGoal(35, -2)).toBe(25);
    expect(readDailyGoal()).toBe(25);
    expect(stepDailyGoal(5, -1)).toBe(MIN_DAILY_GOAL);
  });

  it('calculates progress accurately when in progress (neither goal met nor queue cleared)', () => {
    const status = calculateDailyGoalProgress({
      cardsCoveredToday: 12,
      dailyGoal: 30,
      totalDue: 18,
    });
    expect(status.cardsCoveredToday).toBe(12);
    expect(status.dailyGoal).toBe(30);
    expect(status.progressPct).toBe(40);
    expect(status.remainingToGoal).toBe(18);
    expect(status.goalMet).toBe(false);
    expect(status.queueCleared).toBe(false);
    expect(status.isCaughtUp).toBe(false);
    expect(status.caughtUpReason).toBeNull();
  });

  it('marks caught up for today when cardsCoveredToday >= dailyGoal even if queue has due cards', () => {
    const status = calculateDailyGoalProgress({
      cardsCoveredToday: 30,
      dailyGoal: 30,
      totalDue: 15,
    });
    expect(status.progressPct).toBe(100);
    expect(status.remainingToGoal).toBe(0);
    expect(status.goalMet).toBe(true);
    expect(status.queueCleared).toBe(false);
    expect(status.isCaughtUp).toBe(true);
    expect(status.caughtUpReason).toBe('goal');
    expect(status.statusLabel).toContain('Caught up for today');
  });

  it('marks caught up for today when due queue is cleared (0 due) even if below dailyGoal', () => {
    const status = calculateDailyGoalProgress({
      cardsCoveredToday: 8,
      dailyGoal: 30,
      totalDue: 0,
    });
    expect(status.progressPct).toBe(27);
    expect(status.goalMet).toBe(false);
    expect(status.queueCleared).toBe(true);
    expect(status.isCaughtUp).toBe(true);
    expect(status.caughtUpReason).toBe('queue');
    expect(status.statusLabel).toContain('Caught up for today');
  });

  it('marks caughtUpReason as "both" when both goalMet and queueCleared are true', () => {
    const status = calculateDailyGoalProgress({
      cardsCoveredToday: 40,
      dailyGoal: 30,
      totalDue: 0,
    });
    expect(status.progressPct).toBe(100);
    expect(status.goalMet).toBe(true);
    expect(status.queueCleared).toBe(true);
    expect(status.isCaughtUp).toBe(true);
    expect(status.caughtUpReason).toBe('both');
  });
});
