import { addDays, srsToday } from './date';

/**
 * Current review streak in days. Counts consecutive SRS days with at least one review, ending today,
 * or ending yesterday when nothing has been reviewed yet today (today is not over, so the streak is
 * still alive). `days` keys are SRS days recorded with srsToday() at answer time.
 */
export function calculateStreak(days: Record<string, number>, today: string = srsToday()): number {
  let d = today;
  if (!(days[d] > 0)) d = addDays(d, -1);
  let n = 0;
  while (days[d] > 0) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}
