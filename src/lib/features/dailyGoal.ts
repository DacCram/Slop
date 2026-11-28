/**
 * src/lib/features/dailyGoal.ts
 * Pure helper and repository-backed settings for the user's daily card goal ("X cards/day").
 */

import { readSetting, writeSetting } from '../repo';

export const DAILY_GOAL_SETTING_KEY = 'recall.daily.goal';
export const DEFAULT_DAILY_GOAL = 30;
export const MIN_DAILY_GOAL = 5;
export const MAX_DAILY_GOAL = 500;
export const DAILY_GOAL_STEP = 5;
export const DAILY_GOAL_PRESETS = [15, 30, 50, 100] as const;

export interface DailyGoalProgress {
  cardsCoveredToday: number;
  dailyGoal: number;
  totalDue: number;
  progressPct: number;
  uncappedProgressPct: number;
  remainingToGoal: number;
  goalMet: boolean;
  queueCleared: boolean;
  isCaughtUp: boolean;
  caughtUpReason: 'both' | 'goal' | 'queue' | null;
  statusLabel: string;
  caughtUpDetail: string | null;
}

/** Clamps a raw numeric input into a valid integer daily goal [5..500]. */
export function clampDailyGoal(raw: number): number {
  if (!Number.isFinite(raw)) return DEFAULT_DAILY_GOAL;
  const rounded = Math.round(raw);
  return Math.min(MAX_DAILY_GOAL, Math.max(MIN_DAILY_GOAL, rounded));
}

/** Reads the user's daily card goal from repository settings (defaults to 30). */
export function readDailyGoal(): number {
  const raw = readSetting(DAILY_GOAL_SETTING_KEY);
  if (raw === null || raw === undefined || raw.trim() === '') {
    return DEFAULT_DAILY_GOAL;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_DAILY_GOAL;
  }
  return clampDailyGoal(parsed);
}

/** Persists the user's daily card goal via writeSetting('recall.daily.goal', ...). */
export function writeDailyGoal(goal: number): number {
  const clamped = clampDailyGoal(goal);
  writeSetting(DAILY_GOAL_SETTING_KEY, String(clamped));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('recall:daily-goal-changed', { detail: { goal: clamped } }));
  }
  return clamped;
}

/** Adjusts the daily goal by deltaSteps * 5 cards and persists it. */
export function stepDailyGoal(currentGoal: number, deltaSteps: number): number {
  const base = Number.isFinite(currentGoal) ? currentGoal : readDailyGoal();
  return writeDailyGoal(base + deltaSteps * DAILY_GOAL_STEP);
}

/**
 * Pure calculation of today's daily goal progress and "Caught up for today" state.
 * A student is caught up when EITHER:
 *   1. Today's due queue from getQueueCounts is cleared (totalDue <= 0), OR
 *   2. Today's cards covered >= dailyGoal.
 */
export function calculateDailyGoalProgress(params: {
  cardsCoveredToday: number;
  dailyGoal?: number;
  totalDue: number;
}): DailyGoalProgress {
  const dailyGoal = clampDailyGoal(params.dailyGoal ?? readDailyGoal());
  const cardsCoveredToday = Math.max(0, Math.floor(params.cardsCoveredToday || 0));
  const totalDue = Math.max(0, Math.floor(params.totalDue || 0));

  const uncappedProgressPct = Math.round((cardsCoveredToday / dailyGoal) * 100);
  const progressPct = Math.min(100, uncappedProgressPct);
  const remainingToGoal = Math.max(0, dailyGoal - cardsCoveredToday);
  const goalMet = cardsCoveredToday >= dailyGoal;
  const queueCleared = totalDue <= 0;
  const isCaughtUp = goalMet || queueCleared;

  let caughtUpReason: 'both' | 'goal' | 'queue' | null = null;
  let caughtUpDetail: string | null = null;
  if (goalMet && queueCleared) {
    caughtUpReason = 'both';
    caughtUpDetail = 'Daily goal reached & due queue cleared';
  } else if (goalMet) {
    caughtUpReason = 'goal';
    caughtUpDetail = 'Daily goal reached';
  } else if (queueCleared) {
    caughtUpReason = 'queue';
    caughtUpDetail = 'Due queue cleared';
  }

  const statusLabel = isCaughtUp
    ? `Caught up for today · ${caughtUpDetail}`
    : `${remainingToGoal} left to reach goal`;

  return {
    cardsCoveredToday,
    dailyGoal,
    totalDue,
    progressPct,
    uncappedProgressPct,
    remainingToGoal,
    goalMet,
    queueCleared,
    isCaughtUp,
    caughtUpReason,
    statusLabel,
    caughtUpDetail,
  };
}
