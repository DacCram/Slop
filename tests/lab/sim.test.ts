import { describe, expect, it } from 'vitest';
import {
  runMultiYearSimulation,
  STUDENT_PROFILES,
  SeededRNG,
} from './sim';

describe('Adversarial Test Lab: Multi-Year Spaced-Repetition Simulator', () => {
  // Increase test timeout for 730-day simulations
  const TEST_TIMEOUT_MS = 60_000;

  it(
    'Sim 1: Hardworking student over 730 days in Europe/London preserves all invariants',
    () => {
      const result = runMultiYearSimulation({
        seed: 42,
        days: 730,
        profile: STUDENT_PROFILES.hardworking,
        timezones: ['Europe/London'],
        deckSizes: [150, 100, 200],
      });

      expect(result.violations, `Invariant violations found:\n${JSON.stringify(result.violations, null, 2)}`).toHaveLength(0);
      expect(result.daysCompleted).toBe(730);
      expect(result.totalReviewsDone).toBeGreaterThan(1000);
      expect(result.finalStreak).toBeGreaterThanOrEqual(0);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'Sim 2: Struggling student with vacations, clock jump-backs, and multi-timezone migrations (London -> New York -> Auckland)',
    () => {
      const result = runMultiYearSimulation({
        seed: 12345,
        days: 730,
        profile: STUDENT_PROFILES.struggling,
        timezones: ['Europe/London', 'America/New_York', 'Pacific/Auckland'],
        deckSizes: [80, 60, 120],
        simulateClockJumpBack: true,
      });

      expect(result.violations, `Invariant violations found:\n${JSON.stringify(result.violations, null, 2)}`).toHaveLength(0);
      expect(result.daysCompleted).toBe(730);
      expect(result.totalReviewsDone).toBeGreaterThan(500);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'Sim 3: Erratic student across DST transitions in America/New_York studying past cutoff hour',
    () => {
      const result = runMultiYearSimulation({
        seed: 99999,
        days: 730,
        profile: STUDENT_PROFILES.erratic,
        timezones: ['America/New_York'],
        deckSizes: [100, 100, 150],
      });

      expect(result.violations, `Invariant violations found:\n${JSON.stringify(result.violations, null, 2)}`).toHaveLength(0);
      expect(result.daysCompleted).toBe(730);
      expect(result.totalReviewsDone).toBeGreaterThan(500);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'Sim 4: High-volume 5,000-card deck stress test runs cleanly without performance collapse or errors',
    () => {
      // Run 90 days on a massive 5,000 card deck
      const result = runMultiYearSimulation({
        seed: 777,
        days: 90,
        profile: STUDENT_PROFILES.hardworking,
        timezones: ['Europe/London'],
        deckSizes: [3000, 1000, 1000], // 5,000 cards total
      });

      expect(result.violations, `Invariant violations found:\n${JSON.stringify(result.violations, null, 2)}`).toHaveLength(0);
      expect(result.daysCompleted).toBe(90);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'Sim 5: Determinism Invariant - identical seeds yield 100% bitwise identical simulation states',
    () => {
      const runA = runMultiYearSimulation({
        seed: 8888,
        days: 180,
        profile: STUDENT_PROFILES.erratic,
        timezones: ['Pacific/Auckland'],
        deckSizes: [50, 50, 50],
      });

      const runB = runMultiYearSimulation({
        seed: 8888,
        days: 180,
        profile: STUDENT_PROFILES.erratic,
        timezones: ['Pacific/Auckland'],
        deckSizes: [50, 50, 50],
      });

      expect(runA.violations).toHaveLength(0);
      expect(runB.violations).toHaveLength(0);
      expect(runA.totalReviewsDone).toBe(runB.totalReviewsDone);
      expect(runA.totalNewCardsLearned).toBe(runB.totalNewCardsLearned);
      expect(runA.finalStreak).toBe(runB.finalStreak);
      expect(runA.finalStateHash).toBe(runB.finalStateHash);
    },
    TEST_TIMEOUT_MS,
  );
});
