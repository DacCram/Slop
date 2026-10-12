/**
 * src/lib/features/history.ts
 * Study history metrics, heatmap aggregations, and weekly retention tracking.
 *
 * Uses the shared day-rollover helper in src/lib/date.ts so that late-night
 * study sessions (e.g. 1am, before the 4am cutoff) are credited to the prior study day,
 * guaranteeing consistent metrics with streak and queue counters across DST boundaries.
 */

import { addDays, srsToday, getDayStartHour } from '../date';
import type { ReviewLogEntry, SRSCard } from '../../types';

export interface DailyReviewCount {
  date: string;
  count: number;
}

export interface WeeklyRetentionItem {
  weekIndex: number;
  startDate: string;
  endDate: string;
  totalReviews: number;
  successfulReviews: number;
  /** Share of reviews rated Good (3) or Easy (4). Null if no reviews occurred in the week. */
  retentionPercentage: number | null;
}

/**
 * Extracts a flat array of ReviewLogEntry items from either raw review log arrays
 * or full SRSCard collections.
 */
function extractEntries(entriesOrCards: ReviewLogEntry[] | SRSCard[]): ReviewLogEntry[] {
  if (!Array.isArray(entriesOrCards) || entriesOrCards.length === 0) {
    return [];
  }

  const first = entriesOrCards[0];
  if ('t' in first && 'r' in first) {
    return entriesOrCards as ReviewLogEntry[];
  }

  const entries: ReviewLogEntry[] = [];
  for (const card of entriesOrCards as SRSCard[]) {
    if (card && Array.isArray(card.history)) {
      entries.push(...card.history);
    }
  }
  return entries;
}

/**
 * Aggregates review counts per day for the last N weeks (N * 7 calendar days ending today).
 * Properly assigns late-night reviews (e.g. 1:00 AM) to the previous study day.
 *
 * @param entriesOrCards Array of ReviewLogEntry items or SRSCard items
 * @param weeks Number of weeks to include (e.g. 1 = 7 days, 4 = 28 days)
 * @param now Reference timestamp (ms), defaults to Date.now()
 * @param cutoffHour Cutoff hour for study day rollover (defaults to app dayStartHour)
 * @returns Ordered array of daily review counts from oldest to current day
 */
export function getReviewsPerDay(
  entriesOrCards: ReviewLogEntry[] | SRSCard[],
  weeks: number,
  now: number = Date.now(),
  cutoffHour: number = getDayStartHour()
): DailyReviewCount[] {
  const safeWeeks = Math.max(1, Math.round(weeks));
  const totalDays = safeWeeks * 7;
  const todayStr = srsToday(now, cutoffHour);
  const startDateStr = addDays(todayStr, -(totalDays - 1));

  const countMap = new Map<string, number>();

  // Initialize all days in the range with 0
  for (let i = 0; i < totalDays; i++) {
    const dayStr = addDays(startDateStr, i);
    countMap.set(dayStr, 0);
  }

  const entries = extractEntries(entriesOrCards);

  for (const entry of entries) {
    if (!entry || typeof entry.t !== 'number') continue;
    const reviewDay = srsToday(entry.t, cutoffHour);
    if (countMap.has(reviewDay)) {
      countMap.set(reviewDay, (countMap.get(reviewDay) ?? 0) + 1);
    }
  }

  const result: DailyReviewCount[] = [];
  for (let i = 0; i < totalDays; i++) {
    const date = addDays(startDateStr, i);
    result.push({
      date,
      count: countMap.get(date) ?? 0,
    });
  }

  return result;
}

/**
 * Calculates a weekly retention percentage series for the last N weeks.
 * Retention is defined as the share of reviews rated Good (3) or Easy (4).
 *
 * @param entriesOrCards Array of ReviewLogEntry items or SRSCard items
 * @param weeks Number of 7-day weeks to analyze
 * @param now Reference timestamp (ms), defaults to Date.now()
 * @param cutoffHour Cutoff hour for study day rollover
 * @returns Ordered array of weekly retention metrics from oldest to current week
 */
export function getWeeklyRetentionSeries(
  entriesOrCards: ReviewLogEntry[] | SRSCard[],
  weeks: number,
  now: number = Date.now(),
  cutoffHour: number = getDayStartHour()
): WeeklyRetentionItem[] {
  const safeWeeks = Math.max(1, Math.round(weeks));
  const todayStr = srsToday(now, cutoffHour);
  const entries = extractEntries(entriesOrCards);

  // Map each entry to its SRS study day string
  const entriesWithDays = entries
    .filter((e) => e && typeof e.t === 'number')
    .map((e) => ({
      entry: e,
      studyDay: srsToday(e.t, cutoffHour),
    }));

  const series: WeeklyRetentionItem[] = [];

  for (let w = 0; w < safeWeeks; w++) {
    // Week w: from oldest (0) to newest (safeWeeks - 1)
    const offsetFromNow = safeWeeks - w;
    const weekStartDate = addDays(todayStr, -(offsetFromNow * 7 - 1));
    const weekEndDate = addDays(weekStartDate, 6);

    const weekEntries = entriesWithDays.filter(
      (item) => item.studyDay >= weekStartDate && item.studyDay <= weekEndDate
    );

    const totalReviews = weekEntries.length;
    let successfulReviews = 0;
    let retentionPercentage: number | null = null;

    if (totalReviews > 0) {
      successfulReviews = weekEntries.filter(
        (item) => item.entry.r === 3 || item.entry.r === 4
      ).length;
      retentionPercentage = Math.round((successfulReviews / totalReviews) * 1000) / 10;
    }

    series.push({
      weekIndex: w,
      startDate: weekStartDate,
      endDate: weekEndDate,
      totalReviews,
      successfulReviews,
      retentionPercentage,
    });
  }

  return series;
}
