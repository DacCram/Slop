/**
 * src/lib/features/exam.ts
 * Exam readiness and revision pacing planner.
 *
 * Computes:
 * - Days until target exam date (DST-safe)
 * - Required daily new-card rate to introduce all remaining material before the exam
 * - Projected completion date based on the user's current daily new-card cap
 * - Readiness percentage based on mastery retention criteria
 * - Contextual warnings (exam past, exam today, cap impossible, nothing left)
 */

import { addDays, diffDays } from '../date';
import type { SRSCard } from '../../types';

export type ExamWarningCode =
  | 'EXAM_IN_PAST'
  | 'EXAM_TODAY'
  | 'IMPOSSIBLE_CAP'
  | 'NOTHING_LEFT';

export interface ExamWarning {
  code: ExamWarningCode;
  message: string;
}

export type CardProgressItem = Pick<SRSCard, 'reps' | 'interval'>;

export interface ExamPlanParams {
  /** Current SRS day (YYYY-MM-DD) */
  today: string;
  /** Scheduled exam date (YYYY-MM-DD) */
  examDate: string;
  /** Total cards across the studied course/deck */
  totalCards: number;
  /** Count of unintroduced (new) cards waiting to enter review */
  cardsNotIntroduced: number;
  /** Active daily cap on new cards (e.g. folder.settings.newPerDay) */
  currentNewPerDayCap: number;
  /** Progress array containing reps and interval per card */
  cardProgress?: CardProgressItem[];
  /** Threshold above which daily rate is flagged as impossible (default: 100) */
  reasonableCapThreshold?: number;
}

export interface ExamPlanResult {
  /** Days remaining until exam (negative if exam has already passed) */
  daysUntilExam: number;
  /** New cards/day required to finish introducing all cards by exam date */
  requiredNewPerDay: number;
  /** Projected date (YYYY-MM-DD) when all cards will be introduced at current cap, or null if cap is 0 */
  projectedFinishDate: string | null;
  /**
   * Readiness percentage (0 - 100):
   * Defined explicitly as the share of total cards with at least 2 successful
   * reviews (reps >= 2) and an interval of at least 7 days (interval >= 7).
   */
  readinessPercentage: number;
  /** Array of active warnings */
  warnings: ExamWarning[];
  /** List of warning codes for straightforward programmatic checks */
  warningCodes: ExamWarningCode[];
}

export function calculateExamPlan(params: ExamPlanParams): ExamPlanResult;
export function calculateExamPlan(
  today: string,
  examDate: string,
  totalCards: number,
  cardsNotIntroduced: number,
  currentNewPerDayCap: number,
  cardProgress?: CardProgressItem[],
  reasonableCapThreshold?: number
): ExamPlanResult;
export function calculateExamPlan(
  paramsOrToday: ExamPlanParams | string,
  maybeExamDate?: string,
  maybeTotalCards?: number,
  maybeCardsNotIntroduced?: number,
  maybeCap?: number,
  maybeProgress?: CardProgressItem[],
  maybeThreshold?: number
): ExamPlanResult {
  let today: string;
  let examDate: string;
  let totalCards: number;
  let cardsNotIntroduced: number;
  let currentNewPerDayCap: number;
  let cardProgress: CardProgressItem[] | undefined;
  let reasonableCapThreshold: number;

  if (typeof paramsOrToday === 'object') {
    today = paramsOrToday.today;
    examDate = paramsOrToday.examDate;
    totalCards = Math.max(0, paramsOrToday.totalCards);
    cardsNotIntroduced = Math.max(0, paramsOrToday.cardsNotIntroduced);
    currentNewPerDayCap = Math.max(0, paramsOrToday.currentNewPerDayCap);
    cardProgress = paramsOrToday.cardProgress;
    reasonableCapThreshold = paramsOrToday.reasonableCapThreshold ?? 100;
  } else {
    today = paramsOrToday;
    examDate = maybeExamDate!;
    totalCards = Math.max(0, maybeTotalCards ?? 0);
    cardsNotIntroduced = Math.max(0, maybeCardsNotIntroduced ?? 0);
    currentNewPerDayCap = Math.max(0, maybeCap ?? 0);
    cardProgress = maybeProgress;
    reasonableCapThreshold = maybeThreshold ?? 100;
  }

  // Days remaining using DST-safe calendar difference
  const daysUntilExam = diffDays(today, examDate);

  const warnings: ExamWarning[] = [];
  const warningCodes: ExamWarningCode[] = [];

  const addWarning = (code: ExamWarningCode, message: string) => {
    warnings.push({ code, message });
    warningCodes.push(code);
  };

  if (daysUntilExam < 0) {
    addWarning('EXAM_IN_PAST', 'Exam date is in the past.');
  } else if (daysUntilExam === 0) {
    addWarning('EXAM_TODAY', 'Exam date is today.');
  }

  if (cardsNotIntroduced === 0) {
    addWarning('NOTHING_LEFT', 'All cards have already been introduced into review.');
  }

  // Calculate required new cards per day to finish introducing before the exam
  let requiredNewPerDay = 0;
  if (cardsNotIntroduced > 0) {
    if (daysUntilExam > 0) {
      requiredNewPerDay = Math.ceil(cardsNotIntroduced / daysUntilExam);
    } else {
      // Exam is today or in the past: all unintroduced cards would need to be introduced immediately
      requiredNewPerDay = cardsNotIntroduced;
    }
  }

  if (requiredNewPerDay > reasonableCapThreshold) {
    addWarning(
      'IMPOSSIBLE_CAP',
      `Required pace of ${requiredNewPerDay} new cards/day exceeds reasonable daily capacity (${reasonableCapThreshold}).`
    );
  }

  // Projected finish date at current cap
  let projectedFinishDate: string | null = null;
  if (cardsNotIntroduced === 0) {
    projectedFinishDate = today;
  } else if (currentNewPerDayCap > 0) {
    const daysNeeded = Math.ceil(cardsNotIntroduced / currentNewPerDayCap);
    projectedFinishDate = addDays(today, daysNeeded);
  }

  // Readiness percentage: share of cards with at least 2 successful reviews and interval >= 7 days
  let readinessPercentage = 0;
  if (totalCards > 0 && cardProgress && cardProgress.length > 0) {
    const readyCards = cardProgress.filter(
      (card) => (card.reps ?? 0) >= 2 && (card.interval ?? 0) >= 7
    ).length;
    readinessPercentage = Math.round((readyCards / totalCards) * 1000) / 10;
  }

  return {
    daysUntilExam,
    requiredNewPerDay,
    projectedFinishDate,
    readinessPercentage,
    warnings,
    warningCodes,
  };
}
