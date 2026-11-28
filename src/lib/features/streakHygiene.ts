/**
 * src/lib/features/streakHygiene.ts
 * Spaced repetition study streak engine.
 *
 * Rules:
 * 1. A day qualifies for the streak if the user completed at least 1 real review (rated card in Review mode).
 * 2. Exposure alone (games, tests, Warm-Up, opening app) does NOT qualify.
 * 3. Daily goal does NOT trigger qualification; 1 completed review qualifies the day.
 * 4. No freeze mechanics exist (Section 10).
 */

import { addDays, srsToday } from '../date';
import { readSetting, writeSetting } from '../repo';
import { DEFAULT_DAILY_GOAL, readDailyGoal } from './dailyGoal';

export const STREAK_LOG_SETTING_KEY = 'recall.streak.log';
export const DEFAULT_STREAK_GOAL = DEFAULT_DAILY_GOAL;

export interface StreakLogData {
  clearedDates: string[];
}

export interface StreakHygieneOptions {
  dailyGoal?: number;
  clearedDates?: string[];
  todayQueueCleared?: boolean;
}

export interface QualifiedStreakResult {
  streak: number;
  dailyGoal: number;
  todayQualified: boolean;
  streakAtRisk: boolean;
  qualifiedDates: string[];
  currentIsoWeek: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Computes the ISO-8601 week key (`YYYY-Www`, Monday start) for a `YYYY-MM-DD` date string. */
export function getIsoWeekKey(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
  const dayNum = dt.getUTCDay() || 7; // Monday = 1 .. Sunday = 7
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/** Reads `recall.streak.log` from repository settings safely. */
export function readStreakLog(): StreakLogData {
  const raw = readSetting(STREAK_LOG_SETTING_KEY);
  if (!raw) {
    return { clearedDates: [] };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<StreakLogData>;
    const clearedDates = Array.isArray(parsed.clearedDates)
      ? Array.from(new Set(parsed.clearedDates.filter((x): x is string => typeof x === 'string' && DATE_RE.test(x)))).sort()
      : [];
    return { clearedDates };
  } catch {
    return { clearedDates: [] };
  }
}

/** Writes `recall.streak.log` to repository settings. */
export function writeStreakLog(log: StreakLogData): StreakLogData {
  const normalized: StreakLogData = {
    clearedDates: Array.from(new Set(log.clearedDates.filter((d) => DATE_RE.test(d)))).sort(),
  };
  writeSetting(STREAK_LOG_SETTING_KEY, JSON.stringify(normalized));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('recall:streak-log-changed', { detail: normalized }));
  }
  return normalized;
}

/** Records that the user cleared their due queue on `dateStr` (idempotent). */
export function recordQueueClearedForDate(dateStr: string = srsToday()): StreakLogData {
  const current = readStreakLog();
  if (current.clearedDates.includes(dateStr)) {
    return current;
  }
  return writeStreakLog({
    clearedDates: [...current.clearedDates, dateStr],
  });
}

/**
 * Computes the consecutive review streak.
 * Streak: days in a row with at least one review.
 */
export function calculateQualifiedStreak(
  days: Record<string, number>,
  today: string = srsToday(),
  _options?: StreakHygieneOptions,
): QualifiedStreakResult {
  const isDayQualified = (d: string): boolean => {
    return (days[d] ?? 0) >= 1;
  };

  const todayQualified = isDayQualified(today);
  const currentIsoWeek = getIsoWeekKey(today);

  let d = todayQualified ? today : addDays(today, -1);
  let streak = 0;
  const qualifiedDates: string[] = [];

  // Walk backwards consecutively up to 3650 days max safety bound
  for (let step = 0; step < 3650; step++) {
    if (isDayQualified(d)) {
      streak++;
      qualifiedDates.push(d);
      d = addDays(d, -1);
    } else {
      break;
    }
  }

  return {
    streak,
    dailyGoal: _options?.dailyGoal ?? readDailyGoal(),
    todayQualified,
    streakAtRisk: streak > 0 && !todayQualified,
    qualifiedDates,
    currentIsoWeek,
  };
}
