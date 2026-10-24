import { addDays, srsToday } from './date';
import {
  calculateQualifiedStreak,
  type QualifiedStreakResult,
  type StreakHygieneOptions,
} from './features/streakHygiene';

export { calculateQualifiedStreak, type QualifiedStreakResult, type StreakHygieneOptions };

/**
 * Current review streak in days. Counts consecutive SRS days with at least one review, ending today,
 * or ending yesterday when nothing has been reviewed yet today (today is not over, so the streak is
 * still alive). `days` keys are SRS days recorded with srsToday() at answer time.
 *
 * When `options` is provided, enforces streak hygiene (requiring `cardsCovered >= dailyGoal` or
 * clearing the due queue, plus 1 weekly streak freeze per ISO week). When `options` is omitted,
 * preserves legacy backward-compatible behavior (`days[d] > 0`) for simulator and legacy callers.
 */
export function calculateStreak(
  days: Record<string, number>,
  today: string = srsToday(),
  options?: StreakHygieneOptions,
): number {
  if (options !== undefined) {
    return calculateQualifiedStreak(days, today, options).streak;
  }
  let d = today;
  if (!(days[d] > 0)) d = addDays(d, -1);
  let n = 0;
  while (days[d] > 0) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

/**
 * Largest Remainder Method (Hare-Niemeyer):
 * Computes integer percentages for an array of counts such that they sum to exactly 100%.
 */
export function distributePercentages100(counts: number[]): number[] {
  const total = counts.reduce((acc, c) => acc + (c > 0 ? c : 0), 0);
  if (total <= 0) return counts.map(() => 0);

  const exacts = counts.map((c) => (Math.max(0, c) / total) * 100);
  const floors = exacts.map((e) => Math.floor(e));
  const remaining = 100 - floors.reduce((acc, f) => acc + f, 0);

  // Sort indices by fractional remainder descending, tie-breaking by original count
  const indices = counts.map((_, i) => i);
  indices.sort((a, b) => {
    const remDiff = (exacts[b] - floors[b]) - (exacts[a] - floors[a]);
    if (Math.abs(remDiff) > 1e-9) return remDiff;
    return counts[b] - counts[a];
  });

  const result = [...floors];
  for (let i = 0; i < remaining && i < indices.length; i++) {
    result[indices[i]]++;
  }
  return result;
}
