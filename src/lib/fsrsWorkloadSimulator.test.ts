import { describe, expect, it } from 'vitest';
import {
  computeRetentionIntervalMultiplier,
  simulateFsrsWorkload,
} from './fsrsWorkloadSimulator';
import type { SRSCard } from '../types';

function makeSampleCards(count: number): SRSCard[] {
  return Array.from({ length: count }, (_, idx) => {
    const isNew = idx % 3 === 0;
    return {
      id: `card-${idx}`,
      front: `Term ${idx}`,
      back: `Definition ${idx}`,
      reps: isNew ? 0 : 3,
      interval: isNew ? 0 : (idx % 10) + 2,
      easeFactor: 2.5,
      dueDate: '2026-04-20',
      state: isNew ? 'new' : 'review',
      fsrs: isNew
        ? undefined
        : {
            stability: (idx % 9) + 2,
            difficulty: 5,
            state: 'Review',
            lapses: 0,
            reps: 3,
            due: 1713571200000,
            scheduledDays: (idx % 9) + 2,
          },
    };
  });
}

describe('FSRS 30-Day Workload Simulator', () => {
  it('computes monotonic interval scaling relative to the 90% baseline', () => {
    const mult85 = computeRetentionIntervalMultiplier(0.85);
    const mult90 = computeRetentionIntervalMultiplier(0.90);
    const mult95 = computeRetentionIntervalMultiplier(0.95);

    expect(mult90).toBe(1);
    expect(mult85).toBeGreaterThan(1.4);
    expect(mult95).toBeLessThan(0.6);
  });

  it('projects higher daily review load at 95% retention than at 90% and 85% retention', () => {
    const cards = makeSampleCards(90);
    const fixedNow = new Date('2026-04-20T12:00:00Z').getTime();

    const sim85 = simulateFsrsWorkload(cards, {
      desiredRetention: 0.85,
      newPerDay: 15,
      reviewsPerDay: 200,
      days: 30,
      now: fixedNow,
    });
    const sim90 = simulateFsrsWorkload(cards, {
      desiredRetention: 0.90,
      newPerDay: 15,
      reviewsPerDay: 200,
      days: 30,
      now: fixedNow,
    });
    const sim95 = simulateFsrsWorkload(cards, {
      desiredRetention: 0.95,
      newPerDay: 15,
      reviewsPerDay: 200,
      days: 30,
      now: fixedNow,
    });

    expect(sim85.dailyReviewsCurve).toHaveLength(30);
    expect(sim90.dailyReviewsCurve).toHaveLength(30);
    expect(sim95.dailyReviewsCurve).toHaveLength(30);

    expect(sim85.projectedDailyReviews).toBeLessThanOrEqual(sim90.projectedDailyReviews);
    expect(sim95.projectedDailyReviews).toBeGreaterThanOrEqual(sim90.projectedDailyReviews);
    expect(sim85.workloadDeltaPercent).toBeLessThan(0);
    expect(sim90.workloadDeltaPercent).toBe(0);
    expect(sim95.workloadDeltaPercent).toBeGreaterThan(0);
  });

  it('handles empty card pools cleanly without NaN', () => {
    const emptySim = simulateFsrsWorkload([], {
      desiredRetention: 0.90,
      newPerDay: 20,
      reviewsPerDay: 200,
    });

    expect(emptySim.activeCardCount).toBe(0);
    expect(emptySim.projectedDailyReviews).toBe(0);
    expect(emptySim.workloadDeltaPercent).toBe(0);
    expect(emptySim.dailyReviewsCurve).toHaveLength(30);
  });
});
