/**
 * src/lib/features/streakHygiene.ts
 * Streak hygiene & weekly streak freeze engine (Item 8).
 *
 * Rules:
 * 1. A day qualifies for the streak only if:
 *    - cardsCoveredOnDay >= dailyGoal (user's configured daily goal or default 15), OR
 *    - the user cleared their due queue on that day (recorded in `recall.streak.log`).
 * 2. One streak freeze is available per ISO week (Monday-Sunday).
 *    - Can automatically bridge a single missed day in an ISO week when preceded by a qualified day,
 *      or be explicitly claimed for today/yesterday via `claimWeeklyStreakFreeze`.
 * 3. "Streak at risk" is true when `streak > 0` and `today` is not yet qualified.
 */

import { addDays, srsToday } from '../date';
import { readSetting, writeSetting } from '../repo';
import { DAILY_GOAL_SETTING_KEY, DEFAULT_DAILY_GOAL, readDailyGoal } from './dailyGoal';

export const STREAK_LOG_SETTING_KEY = 'recall.streak.log';
export const DEFAULT_STREAK_GOAL = DEFAULT_DAILY_GOAL;

export interface StreakLogData {
  clearedDates: string[];
  freezeUsedDates: string[];
}

export interface StreakHygieneOptions {
  dailyGoal?: number;
  clearedDates?: string[];
  freezeUsedDates?: string[];
  todayQueueCleared?: boolean;
  autoFreeze?: boolean;
}

export interface QualifiedStreakResult {
  streak: number;
  dailyGoal: number;
  todayQualified: boolean;
  streakAtRisk: boolean;
  freezesAvailable: number;
  freezeUsedThisWeek: boolean;
  freezeUsedDates: string[];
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
    return { clearedDates: [], freezeUsedDates: [] };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<StreakLogData>;
    const clearedDates = Array.isArray(parsed.clearedDates)
      ? Array.from(new Set(parsed.clearedDates.filter((x): x is string => typeof x === 'string' && DATE_RE.test(x)))).sort()
      : [];
    const freezeUsedDates = Array.isArray(parsed.freezeUsedDates)
      ? Array.from(new Set(parsed.freezeUsedDates.filter((x): x is string => typeof x === 'string' && DATE_RE.test(x)))).sort()
      : [];
    return { clearedDates, freezeUsedDates };
  } catch {
    return { clearedDates: [], freezeUsedDates: [] };
  }
}

/** Writes `recall.streak.log` to repository settings. */
export function writeStreakLog(log: StreakLogData): StreakLogData {
  const normalized: StreakLogData = {
    clearedDates: Array.from(new Set(log.clearedDates.filter((d) => DATE_RE.test(d)))).sort(),
    freezeUsedDates: Array.from(new Set(log.freezeUsedDates.filter((d) => DATE_RE.test(d)))).sort(),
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
    ...current,
    clearedDates: [...current.clearedDates, dateStr],
  });
}

/**
 * Claims the weekly streak freeze for `targetDate` (defaults to today) if no freeze has been used
 * in the same ISO week yet.
 */
export function claimWeeklyStreakFreeze(targetDate: string = srsToday()): {
  claimed: boolean;
  log: StreakLogData;
} {
  const current = readStreakLog();
  const targetWeek = getIsoWeekKey(targetDate);
  const alreadyUsedInWeek = current.freezeUsedDates.some((d) => getIsoWeekKey(d) === targetWeek);
  if (alreadyUsedInWeek) {
    return { claimed: false, log: current };
  }
  const updated = writeStreakLog({
    ...current,
    freezeUsedDates: [...current.freezeUsedDates, targetDate],
  });
  return { claimed: true, log: updated };
}

/** Resolves the effective daily goal for streak qualification. */
export function getEffectiveStreakGoal(explicitGoal?: number): number {
  if (explicitGoal !== undefined && Number.isFinite(explicitGoal) && explicitGoal > 0) {
    return Math.max(1, Math.round(explicitGoal));
  }
  const hasStoredGoal = readSetting(DAILY_GOAL_SETTING_KEY) !== null;
  return hasStoredGoal ? readDailyGoal() : DEFAULT_STREAK_GOAL;
}

/**
 * Computes the qualified streak, streak-at-risk status, and weekly freeze availability.
 */
export function calculateQualifiedStreak(
  days: Record<string, number>,
  today: string = srsToday(),
  options?: StreakHygieneOptions,
): QualifiedStreakResult {
  const dailyGoal = getEffectiveStreakGoal(options?.dailyGoal);
  const storedLog = readStreakLog();

  const clearedSet = new Set<string>(options?.clearedDates ?? storedLog.clearedDates);
  if (options?.todayQueueCleared) {
    clearedSet.add(today);
  }

  const explicitFreezeSet = new Set<string>(options?.freezeUsedDates ?? storedLog.freezeUsedDates);
  const effectiveFreezeSet = new Set<string>(explicitFreezeSet);
  const usedWeeks = new Set<string>();
  for (const fd of explicitFreezeSet) {
    usedWeeks.add(getIsoWeekKey(fd));
  }

  const autoFreeze = options?.autoFreeze ?? true;

  const isDayQualified = (d: string): boolean => {
    return (days[d] ?? 0) >= dailyGoal || clearedSet.has(d);
  };

  const todayQualified = isDayQualified(today);
  const currentIsoWeek = getIsoWeekKey(today);

  let d = today;
  if (!todayQualified) {
    d = addDays(today, -1);
  }

  let streak = 0;
  const qualifiedDates: string[] = [];

  // Walk backwards up to 3650 days max safety bound
  for (let step = 0; step < 3650; step++) {
    if (isDayQualified(d)) {
      streak++;
      qualifiedDates.push(d);
      d = addDays(d, -1);
      continue;
    }

    const prevDay = addDays(d, -1);

    // Check if this missed day was explicitly frozen and bridges to a qualified previous day
    if (effectiveFreezeSet.has(d) && isDayQualified(prevDay)) {
      d = prevDay;
      continue;
    }

    // Check if automatic weekly freeze (1 per ISO week) can bridge this single missed day
    const weekKey = getIsoWeekKey(d);
    if (autoFreeze && !usedWeeks.has(weekKey) && isDayQualified(prevDay)) {
      usedWeeks.add(weekKey);
      effectiveFreezeSet.add(d);
      d = prevDay;
      continue;
    }

    break;
  }

  const freezeUsedThisWeek = usedWeeks.has(currentIsoWeek);
  const freezesAvailable = freezeUsedThisWeek ? 0 : 1;
  const streakAtRisk = streak > 0 && !todayQualified && !effectiveFreezeSet.has(today);

  return {
    streak,
    dailyGoal,
    todayQualified,
    streakAtRisk,
    freezesAvailable,
    freezeUsedThisWeek,
    freezeUsedDates: Array.from(effectiveFreezeSet).sort(),
    qualifiedDates,
    currentIsoWeek,
  };
}
