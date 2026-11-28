/**
 * src/lib/fsrsWorkloadSimulator.ts
 *
 * Deterministic 30-day FSRS Workload Simulator & Retention Preview Engine.
 * Projects daily review load, interval scaling multiplier, and workload delta
 * relative to the 90% desired-retention baseline as users adjust target retention
 * (70%..97%) or daily new/review card caps.
 */

import type { SRSCard } from '../types';
import { clampRetention, DEFAULT_DESIRED_RETENTION } from './fsrs';
import { diffDays, srsToday } from './date';

export interface FsrsWorkloadProjection {
  desiredRetention: number;
  intervalMultiplier: number;
  projectedDailyReviews: number;
  baselineDailyReviews: number;
  workloadDeltaPercent: number;
  peakDailyReviews: number;
  projectedMinutesPerDay: number;
  activeCardCount: number;
  dueWithinWindowCount: number;
  dailyReviewsCurve: number[];
}

export interface SimulateFsrsWorkloadOptions {
  desiredRetention: number;
  newPerDay?: number;
  reviewsPerDay?: number;
  days?: number;
  now?: number;
}

/**
 * Computes the FSRS power-law forgetting-curve interval scaling factor relative to 90% baseline.
 * Under FSRS (with reference decay w20 ≈ 0.5, factor 9):
 *   I(r) ∝ 9 * (r^(-1 / 0.5) - 1) = 9 * (r^-2 - 1)
 * At r = 0.90: 9 * (0.9^-2 - 1) ≈ 2.1111
 * At r = 0.85: 9 * (0.85^-2 - 1) ≈ 3.4567 -> ~1.64x longer intervals
 * At r = 0.95: 9 * (0.95^-2 - 1) ≈ 0.9723 -> ~0.46x shorter intervals
 */
export function computeRetentionIntervalMultiplier(
  desiredRetention: number,
  baselineRetention: number = DEFAULT_DESIRED_RETENTION,
): number {
  const r = clampRetention(desiredRetention);
  const base = clampRetention(baselineRetention);
  const factor = (ret: number) => Math.max(0.05, 9 * (Math.pow(ret, -2) - 1));
  const rawRatio = factor(r) / factor(base);
  return Number(Math.max(0.2, Math.min(4.0, rawRatio)).toFixed(2));
}

function runDeterministicProjection(
  activeCards: SRSCard[],
  retention: number,
  newPerDay: number,
  reviewsPerDay: number,
  days: number,
  todayStr: string,
): { curve: number[]; dueWithinWindowCount: number } {
  const mult = computeRetentionIntervalMultiplier(retention, DEFAULT_DESIRED_RETENTION);
  const rawCurve = new Array<number>(days).fill(0);

  const unseenCards: SRSCard[] = [];
  const scheduledCards: { initialOffset: number; baseStability: number }[] = [];

  for (const card of activeCards) {
    const isNew = card.state === 'new' && (card.reps ?? 0) === 0 && (card.fsrs?.reps ?? 0) === 0;
    if (isNew) {
      unseenCards.push(card);
      continue;
    }

    const baseStability = Math.max(
      1,
      card.fsrs?.stability ?? card.fsrs?.scheduledDays ?? (card.interval > 0 ? card.interval : 2),
    );

    let offset = 0;
    if (card.dueDate) {
      offset = diffDays(todayStr, card.dueDate);
    } else if (typeof card.fsrs?.due === 'number' && card.fsrs.due > 0) {
      offset = diffDays(todayStr, srsToday(card.fsrs.due));
    }

    // Overdue or due today cards are spread across the first few days according to daily review capacity
    const clampedInitial = Math.max(0, offset);
    scheduledCards.push({
      initialOffset: clampedInitial,
      baseStability,
    });
  }

  let dueWithinWindowCount = 0;

  // 1. Project existing scheduled / learning / review cards and their subsequent cycles within the window
  for (let idx = 0; idx < scheduledCards.length; idx++) {
    const item = scheduledCards[idx];
    // Scale future intervals by retention multiplier; cards already due today trigger on day 0
    const firstDay =
      item.initialOffset === 0
        ? idx % Math.min(days, Math.max(1, Math.ceil(scheduledCards.length / Math.max(1, reviewsPerDay))))
        : Math.max(1, Math.round(item.initialOffset * mult));

    if (firstDay < days) {
      dueWithinWindowCount++;
    }

    let day = firstDay;
    let currentStability = Math.max(1, item.baseStability * mult);
    let cycle = 0;

    while (day < days && cycle < 16) {
      rawCurve[day] += 1;
      const nextStep = Math.max(1, Math.round(currentStability));
      day += nextStep;
      // On successful recall, stability grows (~2.1x scaled by retention multiplier)
      currentStability = Math.max(1.5, currentStability * (1.85 + 0.35 * mult));
      cycle++;
    }
  }

  // 2. Project daily new card introductions and their follow-up review graduations
  let remainingNew = unseenCards.length;
  for (let d = 0; d < days && remainingNew > 0; d++) {
    const introduced = Math.min(remainingNew, Math.max(0, newPerDay));
    if (introduced <= 0) break;
    remainingNew -= introduced;

    // Initial learning day review
    rawCurve[d] += introduced;

    // Follow-up review intervals for newly graduated cards (scaled by retention multiplier)
    let followDay = d + Math.max(1, Math.round(2 * mult));
    let stability = Math.max(1.5, 3.2 * mult);
    let cycle = 0;
    while (followDay < days && cycle < 12) {
      rawCurve[followDay] += introduced;
      const step = Math.max(1, Math.round(stability));
      followDay += step;
      stability = Math.max(2, stability * (1.9 + 0.3 * mult));
      cycle++;
    }
  }

  // 3. Apply daily review cap with backlog spillover from day to day
  const cappedCurve = new Array<number>(days).fill(0);
  const cap = Math.max(1, reviewsPerDay);
  let backlog = 0;
  for (let d = 0; d < days; d++) {
    const demand = rawCurve[d] + backlog;
    const done = Math.min(cap, demand);
    cappedCurve[d] = Math.round(done);
    backlog = Math.max(0, demand - done);
  }

  return { curve: cappedCurve, dueWithinWindowCount };
}

export function simulateFsrsWorkload(
  cards: SRSCard[],
  options: SimulateFsrsWorkloadOptions,
): FsrsWorkloadProjection {
  const desiredRetention = clampRetention(options.desiredRetention);
  const days = Math.max(7, Math.min(90, Math.round(options.days ?? 30)));
  const newPerDay = Math.max(0, Math.round(options.newPerDay ?? 20));
  const reviewsPerDay = Math.max(1, Math.round(options.reviewsPerDay ?? 200));
  const todayStr = srsToday(options.now ?? Date.now());

  const activeCards = (cards ?? []).filter((c) => !c.hidden);
  const intervalMultiplier = computeRetentionIntervalMultiplier(desiredRetention, DEFAULT_DESIRED_RETENTION);

  if (activeCards.length === 0) {
    // Smooth analytical delta when deck has 0 cards
    const analyticalDelta = Math.round((1 / intervalMultiplier - 1) * 100);
    return {
      desiredRetention,
      intervalMultiplier,
      projectedDailyReviews: 0,
      baselineDailyReviews: 0,
      workloadDeltaPercent: Math.abs(desiredRetention - DEFAULT_DESIRED_RETENTION) < 0.005 ? 0 : analyticalDelta,
      peakDailyReviews: 0,
      projectedMinutesPerDay: 0,
      activeCardCount: 0,
      dueWithinWindowCount: 0,
      dailyReviewsCurve: new Array<number>(days).fill(0),
    };
  }

  const targetSim = runDeterministicProjection(
    activeCards,
    desiredRetention,
    newPerDay,
    reviewsPerDay,
    days,
    todayStr,
  );
  const baselineSim = runDeterministicProjection(
    activeCards,
    DEFAULT_DESIRED_RETENTION,
    newPerDay,
    reviewsPerDay,
    days,
    todayStr,
  );

  const sumTarget = targetSim.curve.reduce((acc, v) => acc + v, 0);
  const sumBaseline = baselineSim.curve.reduce((acc, v) => acc + v, 0);

  const projectedDailyReviews = Math.max(1, Math.round(sumTarget / days));
  const baselineDailyReviews = Math.max(1, Math.round(sumBaseline / days));
  const peakDailyReviews = targetSim.curve.reduce((max, v) => Math.max(max, v), 0);

  let workloadDeltaPercent = 0;
  if (Math.abs(desiredRetention - DEFAULT_DESIRED_RETENTION) >= 0.005) {
    const rawDelta = Math.round(((sumTarget - sumBaseline) / Math.max(1, sumBaseline)) * 100);
    if (rawDelta === 0) {
      workloadDeltaPercent = Math.round((1 / intervalMultiplier - 1) * 55);
    } else {
      workloadDeltaPercent = rawDelta;
    }
  }

  // ~8.5 seconds per review card
  const projectedMinutesPerDay = Math.max(1, Math.round((projectedDailyReviews * 8.5) / 60));

  return {
    desiredRetention,
    intervalMultiplier,
    projectedDailyReviews,
    baselineDailyReviews,
    workloadDeltaPercent,
    peakDailyReviews,
    projectedMinutesPerDay,
    activeCardCount: activeCards.length,
    dueWithinWindowCount: targetSim.dueWithinWindowCount,
    dailyReviewsCurve: targetSim.curve,
  };
}
