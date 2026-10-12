/**
 * tests/lab/properties.test.ts
 *
 * Fast-check Property-Based Test Suite across:
 * 1. Date & Rollover (Cutoff boundary, DST days in London/New York, calendar arithmetic)
 * 2. Streak calculation invariants
 * 3. Import Core byte-for-byte round-trip fidelity
 * 4. Accounting Journal Entry parser resilience and conservative null guard
 * 5. Snapshot Retention GFS safety (never delete newest snapshot)
 * 6. Exam Planner non-negative, non-NaN mathematical invariants
 */

import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { srsToday, addDays, diffDays, toDateStr, dayStartTimestamp } from '../../src/lib/date';
import { calculateStreak } from '../../src/lib/stats';
import { exportToCsv, parseImport, verifyRoundTrip } from '../../src/lib/import';
import { parseJournalEntry } from '../../src/lib/features/journal';
import { evaluateRetention, type SnapshotMeta } from '../../src/lib/backup/retention';
import { calculateExamPlan } from '../../src/lib/features/exam';

describe('Adversarial Test Lab: Property-Based Verification (fast-check)', () => {
  // --------------------------------------------------------------------------
  // Domain 1: Date & Rollover Invariants
  // --------------------------------------------------------------------------
  describe('1. Date & Day-Rollover Invariants (date.ts)', () => {
    it('exact cutoff boundary: 03:59:59.999 is yesterday, 04:00:00.000 is today', () => {
      fc.assert(
        fc.property(
          fc.integer({ min: 2024, max: 2030 }),
          fc.integer({ min: 1, max: 12 }),
          fc.integer({ min: 1, max: 28 }),
          fc.integer({ min: 0, max: 23 }), // cutoffHour
          (year, month, day, cutoffHour) => {
            // Timestamp at cutoffHour - 1ms
            const justBefore = new Date(year, month - 1, day, cutoffHour, 0, 0, 0).getTime() - 1;
            // Timestamp at cutoffHour exactly
            const exactlyAt = new Date(year, month - 1, day, cutoffHour, 0, 0, 0).getTime();

            const beforeDateStr = srsToday(justBefore, cutoffHour);
            const atDateStr = srsToday(exactlyAt, cutoffHour);

            // exactlyAt must be the current calendar day
            expect(atDateStr).toBe(toDateStr(new Date(year, month - 1, day)));

            // justBefore must be exactly 1 calendar day before atDateStr
            expect(diffDays(beforeDateStr, atDateStr)).toBe(1);
          },
        ),
        { numRuns: 300 },
      );
    });

    it('DST transitions in Europe/London (23h Spring Forward and 25h Fall Back days)', () => {
      const origTz = process.env.TZ;
      try {
        process.env.TZ = 'Europe/London';

        // 2026 London DST: Spring Forward on March 29, Fall Back on October 25
        const springForwardDay = '2026-03-29';
        const fallBackDay = '2026-10-25';

        // Verify diffDays across DST is exactly 1 day
        expect(diffDays('2026-03-28', springForwardDay)).toBe(1);
        expect(diffDays(springForwardDay, '2026-03-30')).toBe(1);
        expect(diffDays('2026-10-24', fallBackDay)).toBe(1);
        expect(diffDays(fallBackDay, '2026-10-26')).toBe(1);

        // Verify srsToday at 03:59 and 04:00 on DST days
        const springBefore = new Date(2026, 2, 29, 3, 59, 59).getTime();
        const springAfter = new Date(2026, 2, 29, 4, 0, 0).getTime();
        expect(srsToday(springBefore, 4)).toBe('2026-03-28');
        expect(srsToday(springAfter, 4)).toBe('2026-03-29');

        const fallBefore = new Date(2026, 9, 25, 3, 59, 59).getTime();
        const fallAfter = new Date(2026, 9, 25, 4, 0, 0).getTime();
        expect(srsToday(fallBefore, 4)).toBe('2026-10-24');
        expect(srsToday(fallAfter, 4)).toBe('2026-10-25');
      } finally {
        process.env.TZ = origTz;
      }
    });

    it('calendar arithmetic: addDays(date, n) followed by diffDays returns exact n', () => {
      fc.assert(
        fc.property(
          fc.integer({ min: 2024, max: 2030 }),
          fc.integer({ min: 1, max: 12 }),
          fc.integer({ min: 1, max: 28 }),
          fc.integer({ min: -365, max: 365 }),
          (year, month, day, delta) => {
            const start = toDateStr(new Date(year, month - 1, day));
            const target = addDays(start, delta);
            expect(diffDays(start, target)).toBe(delta);
          },
        ),
        { numRuns: 500 },
      );
    });
  });

  // --------------------------------------------------------------------------
  // Domain 2: Habit Streak Invariants (stats.ts)
  // --------------------------------------------------------------------------
  describe('2. Habit Streak Invariants (stats.ts)', () => {
    it('streak is non-negative and increments strictly by 1 per consecutive study day', () => {
      fc.assert(
        fc.property(
          fc.integer({ min: 0, max: 30 }), // consecutive study days
          fc.boolean(), // whether studied today
          (streakLength, studiedToday) => {
            const days: Record<string, number> = {};
            const today = '2026-10-12';

            if (studiedToday) {
              days[today] = 5;
            }

            for (let i = 1; i <= streakLength; i++) {
              days[addDays(today, -i)] = 10;
            }

            const calculated = calculateStreak(days, today);
            const expected = studiedToday ? streakLength + 1 : streakLength;

            expect(calculated).toBe(expected);
            expect(calculated).toBeGreaterThanOrEqual(0);
          },
        ),
        { numRuns: 300 },
      );
    });

    it('streak resets to 0 if neither today nor yesterday had any reviews', () => {
      fc.assert(
        fc.property(
          fc.integer({ min: 2, max: 30 }), // gap of 2 or more days
          (gap) => {
            const days: Record<string, number> = {};
            const today = '2026-10-12';
            // Past reviews existed before the gap
            days[addDays(today, -gap)] = 50;

            const streak = calculateStreak(days, today);
            expect(streak).toBe(0);
          },
        ),
        { numRuns: 100 },
      );
    });
  });

  // --------------------------------------------------------------------------
  // Domain 3: Import / Export Round-Trip Invariants (import/)
  // --------------------------------------------------------------------------
  describe('3. Import Core Round-Trip Fidelity', () => {
    it('exportToCsv -> parseImport preserves card content byte-for-byte across arbitrary text', () => {
      const cardArbitrary = fc.record({
        id: fc.uuid(),
        front: fc.string({ minLength: 1, maxLength: 100 }),
        back: fc.string({ minLength: 1, maxLength: 100 }),
        state: fc.constant('new' as const),
        reps: fc.constant(0),
        interval: fc.constant(0),
        easeFactor: fc.constant(2.5),
        dueDate: fc.constant('2026-10-12'),
      });

      fc.assert(
        fc.property(fc.array(cardArbitrary, { minLength: 1, maxLength: 20 }), (cards) => {
          // Normalize card text (strip surrounding quotes and normalize newlines)
          const sanitizedCards = cards.map((c) => ({
            ...c,
            front: c.front.replace(/\r\n/g, '\n'),
            back: c.back.replace(/\r\n/g, '\n'),
          }));

          const csv = exportToCsv(sanitizedCards);
          const parsed = parseImport(csv, { hasHeader: true });

          const roundTrip = verifyRoundTrip(csv, parsed);
          expect(roundTrip.isLossless).toBe(true);
        }),
        { numRuns: 100 },
      );
    });
  });

  // --------------------------------------------------------------------------
  // Domain 4: Accounting Journal Entry Parser Invariants (journal.ts)
  // --------------------------------------------------------------------------
  describe('4. Journal Parser Resilience & Conservative Guard', () => {
    it('never throws on arbitrary fuzzed strings and returns null for non-journal text', () => {
      fc.assert(
        fc.property(fc.string({ maxLength: 200 }), (rawText) => {
          expect(() => {
            const result = parseJournalEntry(rawText);
            // Non-journal text guard: must contain '|' and start with Dr or Cr
            if (!rawText.includes('|') || !/^(?:dr|cr)\b/i.test(rawText.trim())) {
              expect(result).toBeNull();
            }
          }).not.toThrow();
        }),
        { numRuns: 500 },
      );
    });

    it('correctly parses and balances valid generated journal entries', () => {
      fc.assert(
        fc.property(
          fc.string({ minLength: 3, maxLength: 20 }).filter((s) => !/[|,\n]/.test(s) && s.trim().length > 0),
          fc.string({ minLength: 3, maxLength: 20 }).filter((s) => !/[|,\n]/.test(s) && s.trim().length > 0),
          fc.integer({ min: 10, max: 10000 }),
          (debitAccount, creditAccount, amount) => {
            const entryText = `Dr ${debitAccount} £${amount} | Cr ${creditAccount} £${amount}`;
            const entry = parseJournalEntry(entryText);

            expect(entry).not.toBeNull();
            expect(entry!.isBalanced).toBe(true);
            expect(entry!.totalDebit).toBe(amount);
            expect(entry!.totalCredit).toBe(amount);
            expect(entry!.debits).toHaveLength(1);
            expect(entry!.credits).toHaveLength(1);
          },
        ),
        { numRuns: 200 },
      );
    });
  });

  // --------------------------------------------------------------------------
  // Domain 5: Snapshot Retention Policy Invariants (retention.ts)
  // --------------------------------------------------------------------------
  describe('5. Snapshot Retention Safety (retention.ts)', () => {
    it('RULE 0: Never deletes the newest snapshot across arbitrary retention policies', () => {
      const snapArbitrary = fc.record({
        id: fc.uuid(),
        createdAt: fc.integer({ min: 1700000000000, max: 1800000000000 }),
      }) as fc.Arbitrary<SnapshotMeta>;

      fc.assert(
        fc.property(
          fc.array(snapArbitrary, { minLength: 1, maxLength: 50 }),
          fc.record({
            keepLastN: fc.integer({ min: 0, max: 10 }),
            keepDaysD: fc.integer({ min: 0, max: 10 }),
            keepWeeksW: fc.integer({ min: 0, max: 10 }),
          }),
          (snapshots, policy) => {
            const sortedByDesc = [...snapshots].sort((a, b) => {
              if (b.createdAt !== a.createdAt) return b.createdAt - a.createdAt;
              return a.id.localeCompare(b.id);
            });
            const newest = sortedByDesc[0];

            const plan = evaluateRetention(snapshots, policy);

            // Rule 0 invariant: newest snapshot is ALWAYS kept
            expect(plan.keepIds).toContain(newest.id);
            expect(plan.deleteIds).not.toContain(newest.id);

            // Sum of keep and delete matches input
            expect(plan.keep.length + plan.delete.length).toBe(snapshots.length);
          },
        ),
        { numRuns: 300 },
      );
    });
  });

  // --------------------------------------------------------------------------
  // Domain 6: Exam Planner Invariants (exam.ts)
  // --------------------------------------------------------------------------
  describe('6. Exam Planner Mathematical Invariants (exam.ts)', () => {
    it('readiness percentage, required pace, and days are never negative, NaN, or throwing', () => {
      fc.assert(
        fc.property(
          fc.integer({ min: 2026, max: 2028 }),
          fc.integer({ min: 1, max: 12 }),
          fc.integer({ min: 1, max: 28 }),
          fc.integer({ min: -30, max: 180 }), // days offset to exam
          fc.integer({ min: 0, max: 5000 }),  // totalCards
          fc.integer({ min: 0, max: 5000 }),  // cardsNotIntroduced
          fc.integer({ min: 0, max: 100 }),   // currentNewPerDayCap
          (year, month, day, offsetDays, totalCards, unintroducedRaw, cap) => {
            const todayStr = toDateStr(new Date(year, month - 1, day));
            const examDateStr = addDays(todayStr, offsetDays);
            const cardsNotIntroduced = Math.min(unintroducedRaw, totalCards);

            const plan = calculateExamPlan({
              today: todayStr,
              examDate: examDateStr,
              totalCards,
              cardsNotIntroduced,
              currentNewPerDayCap: cap,
            });

            expect(Number.isFinite(plan.daysUntilExam)).toBe(true);
            expect(Number.isFinite(plan.requiredNewPerDay)).toBe(true);
            expect(plan.requiredNewPerDay).toBeGreaterThanOrEqual(0);

            expect(Number.isFinite(plan.readinessPercentage)).toBe(true);
            expect(plan.readinessPercentage).toBeGreaterThanOrEqual(0);
            expect(plan.readinessPercentage).toBeLessThanOrEqual(100);

            if (cap === 0 && cardsNotIntroduced > 0) {
              expect(plan.projectedFinishDate).toBeNull();
            }
          },
        ),
        { numRuns: 500 },
      );
    });
  });
});
