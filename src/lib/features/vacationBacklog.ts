/**
 * src/lib/features/vacationBacklog.ts
 * Vacation mode ("Pause new cards for N days") and Backlog Catch-Up Planner (Item 9).
 *
 * Shares the burn-down pace projection math with StudyHistorySection.tsx and enforces
 * `newAvailable = 0` across Home, Sidebar, Library, and SRS via `src/lib/counts.ts`
 * whenever `srsToday(now) <= vacationUntil` without altering any card data.
 */

import { addDays, diffDays, srsToday } from '../date';
import { readSetting, writeSetting } from '../repo';

export const VACATION_UNTIL_SETTING_KEY = 'recall.vacation.until';
export const VACATION_PRESET_DAYS = [3, 7, 14] as const;
export const CATCH_UP_SPREAD_PRESETS = [3, 5, 7, 14] as const;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface VacationStatus {
  active: boolean;
  vacationUntil: string | null;
  daysRemaining: number;
}

export interface BurnDownProjectionResult {
  daysToZero: number;
  zeroDate: string;
  projectedByOffset: Record<number, number>;
}

export interface CatchUpDayPlan {
  dayIndex: number;
  dateStr: string;
  label: string;
  backlogQuota: number;
  scheduledReviews: number;
  totalTargetForDay: number;
  projectedRemainingAfterDay: number;
}

export interface CatchUpPlan {
  dueBacklog: number;
  spreadDays: number;
  dailyCatchUpQuota: number;
  daysToZero: number;
  zeroDate: string;
  days: CatchUpDayPlan[];
}

/** Reads `recall.vacation.until` (`YYYY-MM-DD`) from repository settings, or `null` if unset/invalid. */
export function readVacationUntil(): string | null {
  const raw = readSetting(VACATION_UNTIL_SETTING_KEY);
  if (!raw) return null;
  const trimmed = raw.trim();
  return DATE_RE.test(trimmed) ? trimmed : null;
}

/** Writes `recall.vacation.until` (`YYYY-MM-DD` or `null` to clear) via `writeSetting`. */
export function writeVacationUntil(untilDate: string | null): string | null {
  const normalized = untilDate && DATE_RE.test(untilDate.trim()) ? untilDate.trim() : null;
  writeSetting(VACATION_UNTIL_SETTING_KEY, normalized);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('recall:vacation-changed', { detail: { vacationUntil: normalized } }));
  }
  return normalized;
}

/** Returns true when a vacation pause is currently active (`today <= vacationUntil`). */
export function isVacationActive(today: string = srsToday(), explicitUntil?: string | null): boolean {
  const until = explicitUntil !== undefined ? explicitUntil : readVacationUntil();
  if (!until || !DATE_RE.test(until)) return false;
  return today <= until;
}

/** Pauses new cards for `days` days starting from `today` and persists `recall.vacation.until`. */
export function pauseNewCardsForDays(days: number, today: string = srsToday()): string {
  const clampedDays = Math.min(365, Math.max(1, Math.round(Number.isFinite(days) ? days : 3)));
  const until = addDays(today, clampedDays);
  writeVacationUntil(until);
  return until;
}

/** Immediately resumes new cards by clearing `recall.vacation.until`. */
export function resumeNewCards(): void {
  writeVacationUntil(null);
}

/** Returns structured vacation status including days remaining. */
export function getVacationStatus(today: string = srsToday(), explicitUntil?: string | null): VacationStatus {
  const vacationUntil = explicitUntil !== undefined ? explicitUntil : readVacationUntil();
  const active = isVacationActive(today, vacationUntil);
  const daysRemaining = active && vacationUntil ? Math.max(1, diffDays(today, vacationUntil)) : 0;
  return {
    active,
    vacationUntil: active ? vacationUntil : null,
    daysRemaining,
  };
}

/**
 * Shared burn-down pace projection math (used by both StudyHistorySection.tsx and VacationBacklogModal).
 */
export function computeBurnDownProjection(params: {
  currentDueCount: number;
  effectiveBurnPace: number;
  todayKey: string;
  paceBoost?: number;
  dayOffsets?: number[];
}): BurnDownProjectionResult {
  const currentDueCount = Math.max(0, Math.floor(params.currentDueCount || 0));
  const effectiveBurnPace = Math.max(1, Math.floor(params.effectiveBurnPace || 15));
  const paceBoost = params.paceBoost ?? 0;
  const offsets = params.dayOffsets ?? [1, 2, 4, 7, 14];

  const projectedByOffset: Record<number, number> = {};
  for (const offset of offsets) {
    if (offset > 0) {
      projectedByOffset[offset] = Math.max(0, currentDueCount - offset * effectiveBurnPace);
    }
  }

  const daysToZero =
    currentDueCount > 0
      ? Math.max(1, Math.ceil(currentDueCount / effectiveBurnPace))
      : paceBoost > 0
        ? Math.max(1, Math.ceil(60 / effectiveBurnPace))
        : 0;
  const zeroDate = daysToZero > 0 ? addDays(params.todayKey, daysToZero) : params.todayKey;

  return {
    daysToZero,
    zeroDate,
    projectedByOffset,
  };
}

function formatDayLabel(dateStr: string, offset: number): string {
  if (offset === 0) return 'Today';
  if (offset === 1) return 'Tomorrow';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y || 2026, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

/**
 * Computes a day-by-day catch-up plan spreading `dueBacklog` over `spreadDays` days.
 */
export function calculateCatchUpPlan(params: {
  dueBacklog: number;
  spreadDays: number;
  today?: string;
  scheduledByDate?: Record<string, number>;
}): CatchUpPlan {
  const today = params.today ?? srsToday();
  const dueBacklog = Math.max(0, Math.floor(params.dueBacklog || 0));
  const spreadDays = Math.min(90, Math.max(1, Math.round(params.spreadDays || 7)));
  const dailyCatchUpQuota = dueBacklog > 0 ? Math.ceil(dueBacklog / spreadDays) : 0;

  const projection = computeBurnDownProjection({
    currentDueCount: dueBacklog,
    effectiveBurnPace: Math.max(1, dailyCatchUpQuota),
    todayKey: today,
  });

  const days: CatchUpDayPlan[] = [];
  let remaining = dueBacklog;

  for (let i = 0; i < spreadDays; i++) {
    const dateStr = addDays(today, i);
    const backlogQuota = remaining > 0 ? Math.min(remaining, dailyCatchUpQuota) : 0;
    remaining = Math.max(0, remaining - backlogQuota);
    const scheduledReviews = Math.max(0, Math.floor(params.scheduledByDate?.[dateStr] ?? 0));

    days.push({
      dayIndex: i + 1,
      dateStr,
      label: formatDayLabel(dateStr, i),
      backlogQuota,
      scheduledReviews,
      totalTargetForDay: backlogQuota + scheduledReviews,
      projectedRemainingAfterDay: remaining,
    });
  }

  return {
    dueBacklog,
    spreadDays,
    dailyCatchUpQuota,
    daysToZero: dueBacklog > 0 ? projection.daysToZero : 0,
    zeroDate: projection.zeroDate,
    days,
  };
}
