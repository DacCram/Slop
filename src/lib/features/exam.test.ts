import { describe, it, expect } from 'vitest';
import { calculateExamPlan } from './exam';

describe('Exam Planner (exam.ts)', () => {
  describe('Standard Pacing & Projections', () => {
    it('calculates required new cards and projected finish date at current cap', () => {
      const plan = calculateExamPlan({
        today: '2026-10-12',
        examDate: '2026-10-27', // 15 days away
        totalCards: 100,
        cardsNotIntroduced: 30,
        currentNewPerDayCap: 10,
        cardProgress: [],
      });

      expect(plan.daysUntilExam).toBe(15);
      // 30 cards over 15 days = 2 cards/day
      expect(plan.requiredNewPerDay).toBe(2);
      // At current cap of 10, 30 cards take 3 days -> 2026-10-12 + 3 = 2026-10-15
      expect(plan.projectedFinishDate).toBe('2026-10-15');
      expect(plan.warningCodes).toEqual([]);
    });

    it('handles fractional pacing by rounding up to whole cards per day', () => {
      const plan = calculateExamPlan({
        today: '2026-10-12',
        examDate: '2026-10-22', // 10 days away
        totalCards: 100,
        cardsNotIntroduced: 25, // 25 / 10 = 2.5 -> 3 cards/day
        currentNewPerDayCap: 5,
        cardProgress: [],
      });

      expect(plan.requiredNewPerDay).toBe(3);
      // At cap 5: 25 / 5 = 5 days -> 2026-10-12 + 5 = 2026-10-17
      expect(plan.projectedFinishDate).toBe('2026-10-17');
    });
  });

  describe('Readiness Percentage Explicit Definition', () => {
    // Explicit definition: share of cards with at least 2 successful reviews (reps >= 2)
    // and an interval of at least 7 days (interval >= 7).
    it('calculates readiness accurately based on reps >= 2 and interval >= 7', () => {
      const cardProgress = [
        { reps: 2, interval: 7 },  // Ready (reps 2, ivl 7)
        { reps: 4, interval: 21 }, // Ready (reps 4, ivl 21)
        { reps: 1, interval: 7 },  // NOT ready (reps < 2)
        { reps: 3, interval: 6 },  // NOT ready (interval < 7)
        { reps: 0, interval: 0 },  // NOT ready
      ];

      const plan = calculateExamPlan({
        today: '2026-10-12',
        examDate: '2026-11-12',
        totalCards: 5,
        cardsNotIntroduced: 1,
        currentNewPerDayCap: 10,
        cardProgress,
      });

      // 2 ready out of 5 total cards = 40%
      expect(plan.readinessPercentage).toBe(40);
    });

    it('catches wrong implementation that uses introduced cards instead of total cards as denominator', () => {
      // 10 total cards, 4 not yet introduced (6 introduced)
      // Exactly 3 cards are ready
      // Correct readiness: 3 / 10 = 30%
      // Buggy implementation dividing by introduced cards: 3 / 6 = 50%
      const cardProgress = [
        { reps: 2, interval: 7 },
        { reps: 3, interval: 14 },
        { reps: 5, interval: 30 },
        { reps: 1, interval: 1 },
        { reps: 1, interval: 3 },
        { reps: 1, interval: 4 },
        { reps: 0, interval: 0 },
        { reps: 0, interval: 0 },
        { reps: 0, interval: 0 },
        { reps: 0, interval: 0 },
      ];

      const plan = calculateExamPlan({
        today: '2026-10-12',
        examDate: '2026-11-12',
        totalCards: 10,
        cardsNotIntroduced: 4,
        currentNewPerDayCap: 5,
        cardProgress,
      });

      expect(plan.readinessPercentage).toBe(30);
    });

    it('returns 0% readiness if total cards is 0 or cardProgress is empty', () => {
      const plan = calculateExamPlan({
        today: '2026-10-12',
        examDate: '2026-11-12',
        totalCards: 0,
        cardsNotIntroduced: 0,
        currentNewPerDayCap: 10,
        cardProgress: [],
      });

      expect(plan.readinessPercentage).toBe(0);
    });
  });

  describe('Warnings Detection', () => {
    it('warns when exam is today (zero-day horizon)', () => {
      const plan = calculateExamPlan({
        today: '2026-10-12',
        examDate: '2026-10-12',
        totalCards: 50,
        cardsNotIntroduced: 10,
        currentNewPerDayCap: 5,
      });

      expect(plan.daysUntilExam).toBe(0);
      expect(plan.warningCodes).toContain('EXAM_TODAY');
      expect(plan.warnings.some((w) => w.code === 'EXAM_TODAY')).toBe(true);
    });

    it('warns when exam is in the past', () => {
      const plan = calculateExamPlan({
        today: '2026-10-12',
        examDate: '2026-10-05', // 7 days ago
        totalCards: 50,
        cardsNotIntroduced: 10,
        currentNewPerDayCap: 5,
      });

      expect(plan.daysUntilExam).toBe(-7);
      expect(plan.warningCodes).toContain('EXAM_IN_PAST');
    });

    it('warns when nothing is left to introduce', () => {
      const plan = calculateExamPlan({
        today: '2026-10-12',
        examDate: '2026-10-30',
        totalCards: 50,
        cardsNotIntroduced: 0, // all cards introduced
        currentNewPerDayCap: 10,
      });

      expect(plan.requiredNewPerDay).toBe(0);
      expect(plan.projectedFinishDate).toBe('2026-10-12'); // finished today
      expect(plan.warningCodes).toContain('NOTHING_LEFT');
    });

    it('warns when required new cards per day is impossible at any reasonable cap', () => {
      const plan = calculateExamPlan({
        today: '2026-10-12',
        examDate: '2026-10-14', // 2 days away
        totalCards: 500,
        cardsNotIntroduced: 400, // 400 / 2 = 200/day! Exceeds reasonable cap
        currentNewPerDayCap: 20,
        reasonableCapThreshold: 100,
      });

      expect(plan.requiredNewPerDay).toBe(200);
      expect(plan.warningCodes).toContain('IMPOSSIBLE_CAP');
    });
  });

  describe('DST Transition & Calendar Horizon Edge Cases', () => {
    it('handles Autumn DST transition (BST to GMT) in late October without date off-by-one errors', () => {
      // Clocks change in the UK on Sunday 25 October 2026.
      // From 2026-10-20 to 2026-11-05 is exactly 16 calendar days.
      const plan = calculateExamPlan({
        today: '2026-10-20',
        examDate: '2026-11-05',
        totalCards: 160,
        cardsNotIntroduced: 32,
        currentNewPerDayCap: 4, // 32 / 4 = 8 days -> 2026-10-20 + 8 = 2026-10-28
      });

      expect(plan.daysUntilExam).toBe(16);
      expect(plan.requiredNewPerDay).toBe(2);
      expect(plan.projectedFinishDate).toBe('2026-10-28');
    });

    it('handles Spring DST transition (GMT to BST) in late March without date off-by-one errors', () => {
      // Clocks advance on Sunday 29 March 2026.
      // From 2026-03-25 to 2026-04-04 is exactly 10 calendar days.
      const plan = calculateExamPlan({
        today: '2026-03-25',
        examDate: '2026-04-04',
        totalCards: 100,
        cardsNotIntroduced: 20,
        currentNewPerDayCap: 5,
      });

      expect(plan.daysUntilExam).toBe(10);
      expect(plan.requiredNewPerDay).toBe(2);
      expect(plan.projectedFinishDate).toBe('2026-03-29');
    });
  });

  describe('Boundary & Zero Values', () => {
    it('does not crash or reject cap of 0', () => {
      const plan = calculateExamPlan({
        today: '2026-10-12',
        examDate: '2026-10-22',
        totalCards: 50,
        cardsNotIntroduced: 20,
        currentNewPerDayCap: 0, // Cap is 0
      });

      // At cap 0, projected finish date cannot be reached
      expect(plan.projectedFinishDate).toBeNull();
      expect(plan.requiredNewPerDay).toBe(2);
    });

    it('works with positional arguments overload for convenience', () => {
      const plan = calculateExamPlan('2026-10-12', '2026-10-22', 100, 20, 10);
      expect(plan.daysUntilExam).toBe(10);
      expect(plan.requiredNewPerDay).toBe(2);
    });
  });
});
