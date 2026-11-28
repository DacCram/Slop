/**
 * src/lib/features/history.ts
 * Study history metrics, heatmap aggregations, and weekly retention tracking.
 *
 * Uses the shared day-rollover helper in src/lib/date.ts so that late-night
 * study sessions (e.g. 1am, before the 4am cutoff) are credited to the prior study day,
 * guaranteeing consistent metrics with streak and queue counters across DST boundaries.
 */

import { addDays, srsToday, getDayStartHour } from '../date';
import type { ReviewLogEntry, SRSCard, Deck } from '../../types';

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

export const MIN_MEANINGFUL_ACTIVE_DAYS = 5;
export const MIN_MEANINGFUL_TOTAL_REVIEWS = 25;

/**
 * Determines whether the user has accumulated meaningful study activity in the 12-week window
 * (>= 5 active study days OR >= 25 total reviews) to justify expanding the 84-cell activity grid
 * by default instead of showing a demotivating wall of zeros.
 *
 * Accepts:
 * - `DailyReviewCount[]` (or any array of `{ count: number }`)
 * - `Record<string, number>` (e.g. `stats.days` map)
 * - `number[]` (array of daily counts)
 */
export function hasMeaningfulActivityData(
  days:
    | ReadonlyArray<{ count: number; [key: string]: unknown } | number>
    | Record<string, number>
    | null
    | undefined,
  options?: { minActiveDays?: number; minTotalReviews?: number },
): boolean {
  if (!days) return false;
  const minActiveDays = options?.minActiveDays ?? MIN_MEANINGFUL_ACTIVE_DAYS;
  const minTotalReviews = options?.minTotalReviews ?? MIN_MEANINGFUL_TOTAL_REVIEWS;

  let counts: number[] = [];
  if (Array.isArray(days)) {
    counts = days.map((item) => {
      if (typeof item === 'number') return item;
      if (item && typeof item === 'object' && 'count' in item && typeof item.count === 'number') {
        return item.count;
      }
      return 0;
    });
  } else if (typeof days === 'object') {
    counts = Object.values(days as Record<string, number>).filter(
      (v): v is number => typeof v === 'number',
    );
  }

  let activeDays = 0;
  let totalReviews = 0;
  for (const c of counts) {
    if (c > 0) {
      activeDays++;
      totalReviews += c;
    }
  }

  return activeDays >= minActiveDays || totalReviews >= minTotalReviews;
}

export interface DeckRetentionMetric {
  deckId: string;
  deckName: string;
  totalReviews: number;
  successfulReviews: number;
  retentionPercentage: number | null;
}

export function calculatePerDeckRetention(
  decks: ReadonlyArray<Deck>,
  windowDays: number = 30,
  nowMs: number = Date.now(),
): DeckRetentionMetric[] {
  const cutoff = nowMs - windowDays * 86_400_000;
  return decks.map((deck) => {
    let total = 0;
    let successful = 0;
    for (const card of deck.cards) {
      if (!card.history) continue;
      for (const entry of card.history) {
        if (entry.t >= cutoff) {
          total++;
          if (entry.r >= 3) {
            successful++;
          }
        }
      }
    }
    return {
      deckId: deck.id,
      deckName: deck.name || deck.title || 'Untitled Deck',
      totalReviews: total,
      successfulReviews: successful,
      retentionPercentage: total > 0 ? Math.round((successful / total) * 100) : null,
    };
  });
}

export interface ForecastAccuracyBucket {
  range: string;
  predictedMean: number;
  actualRate: number;
  count: number;
}

export interface ForecastAccuracyResult {
  totalAnalyzed: number;
  overallPredicted: number;
  overallActual: number;
  calibrationGap: number;
  period: string;
  buckets: ForecastAccuracyBucket[];
}

export function calculateForecastAccuracy(
  decks: ReadonlyArray<Deck>,
  windowDays: number = 30,
  nowMs: number = Date.now(),
): ForecastAccuracyResult {
  let totalReviews = 0;
  let sumPredicted = 0;
  let sumActual = 0;

  interface DataPoint {
    predicted: number;
    actual: number;
  }
  const points: DataPoint[] = [];
  const cutoff = windowDays > 0 ? nowMs - windowDays * 86_400_000 : 0;

  for (const deck of decks) {
    const targetRetention = deck.settings?.desiredRetention ?? 0.90;

    for (const card of deck.cards) {
      if (!card.history || card.history.length < 2) continue;

      for (let i = 1; i < card.history.length; i++) {
        const prev = card.history[i - 1];
        const curr = card.history[i];
        if (curr.t < cutoff) continue;

        // Only count trials where card was due for recall after an interval
        const isReviewTrial = (curr.lastIvl ?? 0) > 0 || curr.s === 'review' || prev.ivl > 0;
        if (!isReviewTrial) continue;

        let predicted: number;
        if (typeof curr.stability === 'number' && typeof curr.elapsedDays === 'number' && curr.stability > 0) {
          // FSRS power-law forgetting curve at review time
          const factor = 19 / 81;
          predicted = Math.pow(1 + factor * (curr.elapsedDays / curr.stability), -0.5);
        } else {
          const daysElapsed = Math.max(0.1, (curr.t - prev.t) / 86_400_000);
          const scheduledIvl = Math.max(1, prev.ivl);
          predicted = Math.pow(targetRetention, daysElapsed / scheduledIvl);
        }
        predicted = Math.min(0.99, Math.max(0.01, predicted));

        const actual = curr.r >= 3 ? 1 : 0;
        points.push({ predicted, actual });
        totalReviews++;
        sumPredicted += predicted;
        sumActual += actual;
      }
    }
  }

  if (points.length === 0) {
    return {
      totalAnalyzed: 0,
      overallPredicted: 90,
      overallActual: 90,
      calibrationGap: 0,
      period: windowDays > 0 ? `Last ${windowDays} Days` : 'All Time',
      buckets: [],
    };
  }

  const overallPredicted = Math.round((sumPredicted / totalReviews) * 100);
  const overallActual = Math.round((sumActual / totalReviews) * 100);

  const bLow = points.filter((p) => p.predicted < 0.8);
  const bMid = points.filter((p) => p.predicted >= 0.8 && p.predicted < 0.9);
  const bHigh = points.filter((p) => p.predicted >= 0.9);

  const makeBucket = (range: string, pts: DataPoint[]): ForecastAccuracyBucket => {
    if (pts.length === 0) return { range, predictedMean: 0, actualRate: 0, count: 0 };
    const pMean = Math.round((pts.reduce((acc, p) => acc + p.predicted, 0) / pts.length) * 100);
    const aRate = Math.round((pts.reduce((acc, p) => acc + p.actual, 0) / pts.length) * 100);
    return { range, predictedMean: pMean, actualRate: aRate, count: pts.length };
  };

  const buckets = [
    makeBucket('<80%', bLow),
    makeBucket('80-90%', bMid),
    makeBucket('90-100%', bHigh),
  ];

  return {
    totalAnalyzed: totalReviews,
    overallPredicted,
    overallActual,
    calibrationGap: overallActual - overallPredicted,
    period: windowDays > 0 ? `Last ${windowDays} Days` : 'All Time',
    buckets,
  };
}

