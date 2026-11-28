import { readSetting, writeSetting } from '../repo';

export type NegativeMarkingPenalty = 0 | 0.25 | 0.5 | 1;
export type SectionTimingMinutes = 0 | 2 | 5 | 10 | 15;
export type ExamSectionType = 'matching' | 'mc' | 'tf' | 'written';

export const NEGATIVE_MARKING_OPTIONS: Array<{
  penalty: NegativeMarkingPenalty;
  label: string;
}> = [
  { penalty: 0, label: 'Off' },
  { penalty: 0.25, label: '-0.25' },
  { penalty: 0.5, label: '-0.5' },
  { penalty: 1, label: '-1.0' },
];

export const SECTION_TIMING_OPTIONS: Array<{
  minutes: SectionTimingMinutes;
  label: string;
}> = [
  { minutes: 0, label: 'Off' },
  { minutes: 2, label: '2m' },
  { minutes: 5, label: '5m' },
  { minutes: 10, label: '10m' },
  { minutes: 15, label: '15m' },
];

const SECTION_ORDER: ExamSectionType[] = ['matching', 'mc', 'tf', 'written'];

const SECTION_LABELS: Record<ExamSectionType, string> = {
  matching: 'Matching',
  mc: 'Multiple Choice',
  tf: 'True / False',
  written: 'Written',
};

export interface ExamScoreQuestionInput {
  id: string;
  type: ExamSectionType;
  marks?: number;
  matchingItems?: Array<{ cardId: string; promptText: string; correctAnswer: string }>;
}

export interface ExamScoreResponseInput {
  answered: boolean;
  skipped?: boolean;
  userAnswer: string;
  matchingAnswers?: Record<string, string>;
  isCorrect: boolean;
  earnedMarks?: number;
  overridden?: boolean;
}

export interface ExamScoreBreakdown {
  totalMarks: number;
  rawMarks: number;
  rawPct: number;
  penaltyDeducted: number;
  netMarks: number;
  netPct: number;
  skippedCount: number;
  wrongAnsweredCount: number;
}

function roundToQuarter(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Computes Raw Score and Net Exam Score with optional negative marking.
 * Explicitly skipped questions (`skipped: true` or `answered: false`) incur 0 penalty.
 */
export function calculateExamScores(
  questions: ExamScoreQuestionInput[],
  responses: Record<string, ExamScoreResponseInput | undefined>,
  penaltyPerWrong: NegativeMarkingPenalty = 0,
): ExamScoreBreakdown {
  let totalMarks = 0;
  let rawMarks = 0;
  let penaltyDeducted = 0;
  let skippedCount = 0;
  let wrongAnsweredCount = 0;

  for (const q of questions) {
    const qMarks = q.marks ?? (q.type === 'matching' ? (q.matchingItems?.length || 4) : 1);
    totalMarks += qMarks;
    const r = responses[q.id];

    let qEarned = 0;
    if (r?.overridden) {
      qEarned = qMarks;
    } else if (r?.earnedMarks !== undefined) {
      qEarned = r.earnedMarks;
    } else if (r?.isCorrect) {
      qEarned = qMarks;
    }
    rawMarks += qEarned;

    if (r?.overridden || r?.isCorrect) {
      continue;
    }

    if (!r || r.skipped || !r.answered) {
      skippedCount += 1;
      continue;
    }

    if (q.type === 'matching' && q.matchingItems && q.matchingItems.length > 0) {
      let wrongPairs = 0;
      for (const item of q.matchingItems) {
        const chosen = r.matchingAnswers?.[item.cardId];
        if (chosen && chosen !== item.correctAnswer) {
          wrongPairs += 1;
        }
      }
      if (wrongPairs > 0) {
        wrongAnsweredCount += 1;
        penaltyDeducted += wrongPairs * penaltyPerWrong;
      }
    } else {
      wrongAnsweredCount += 1;
      penaltyDeducted += penaltyPerWrong;
    }
  }

  rawMarks = roundToQuarter(rawMarks);
  penaltyDeducted = roundToQuarter(penaltyDeducted);
  const netMarks = roundToQuarter(rawMarks - penaltyDeducted);
  const rawPct = totalMarks > 0 ? Math.round((rawMarks / totalMarks) * 100) : 0;
  const netPct =
    totalMarks > 0 ? Math.max(0, Math.round((Math.max(0, netMarks) / totalMarks) * 100)) : 0;

  return {
    totalMarks,
    rawMarks,
    rawPct,
    penaltyDeducted,
    netMarks,
    netPct,
    skippedCount,
    wrongAnsweredCount,
  };
}

export interface QuestionSectionDescriptor {
  type: ExamSectionType;
  label: string;
  startIndex: number;
  endIndex: number;
  questionIds: string[];
}

/**
 * Orders questions into contiguous question-type sections (`matching`, `mc`, `tf`, `written`)
 * while preserving relative question order within each section.
 */
export function orderQuestionsBySection<T extends { id: string; type: ExamSectionType }>(
  questions: T[],
): T[] {
  const buckets: Record<ExamSectionType, T[]> = {
    matching: [],
    mc: [],
    tf: [],
    written: [],
  };
  for (const q of questions) {
    buckets[q.type].push(q);
  }
  return SECTION_ORDER.flatMap((sectionType) => buckets[sectionType]);
}

/**
 * Computes contiguous section descriptors for a list of questions.
 */
export function getQuestionSections<T extends { id: string; type: ExamSectionType }>(
  questions: T[],
): QuestionSectionDescriptor[] {
  const sections: QuestionSectionDescriptor[] = [];
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    const last = sections[sections.length - 1];
    if (last && last.type === q.type) {
      last.endIndex = i;
      last.questionIds.push(q.id);
    } else {
      sections.push({
        type: q.type,
        label: SECTION_LABELS[q.type],
        startIndex: i,
        endIndex: i,
        questionIds: [q.id],
      });
    }
  }
  return sections;
}

export interface ActiveSectionTimingState {
  activeSection: QuestionSectionDescriptor | null;
  sectionIndex: number;
  remainingSec: number;
  isExpired: boolean;
  isLocked: boolean;
  nextSectionStartIndex: number | null;
}

/**
 * Evaluates active section timer state and determines the next section start index when expired.
 */
export function resolveActiveSectionState(
  sections: QuestionSectionDescriptor[],
  currentQuestionIdx: number,
  sectionElapsedSec: number,
  sectionTimeLimitMinutes: number,
  lockedSections: Partial<Record<ExamSectionType, boolean>>,
): ActiveSectionTimingState {
  const sectionIndex = sections.findIndex(
    (s) => currentQuestionIdx >= s.startIndex && currentQuestionIdx <= s.endIndex,
  );
  if (sectionIndex === -1) {
    return {
      activeSection: null,
      sectionIndex: -1,
      remainingSec: 0,
      isExpired: false,
      isLocked: false,
      nextSectionStartIndex: null,
    };
  }

  const activeSection = sections[sectionIndex];
  const limitSec = Math.max(0, sectionTimeLimitMinutes * 60);
  const remainingSec = limitSec > 0 ? Math.max(0, limitSec - sectionElapsedSec) : 0;
  const isLocked = Boolean(lockedSections[activeSection.type]);
  const isExpired = limitSec > 0 && (remainingSec <= 0 || isLocked);
  const nextSection = sections[sectionIndex + 1] ?? null;

  return {
    activeSection,
    sectionIndex,
    remainingSec,
    isExpired,
    isLocked,
    nextSectionStartIndex: nextSection ? nextSection.startIndex : null,
  };
}

export const TEST_HISTORY_STORAGE_KEY = 'recall.test.history';
export const MAX_TEST_HISTORY_ENTRIES = 50;

/**
 * Computes non-overlapping grade bands:
 * Distinction >= 85%, Merit >= 70%, Pass >= 50% (or passThreshold), Needs Review < 50% (or passThreshold).
 * Exactly one verdict label, never two.
 */
export function computeTestGrade(
  pct: number,
  passThreshold: number = 50,
): { passed: boolean; gradeLabel: string } {
  const threshold = typeof passThreshold === 'number' ? passThreshold : 50;
  if (pct >= 85) {
    return { passed: true, gradeLabel: 'Distinction' };
  }
  if (pct >= 70) {
    return { passed: true, gradeLabel: 'Merit' };
  }
  if (pct >= threshold) {
    return { passed: true, gradeLabel: 'Pass' };
  }
  return { passed: false, gradeLabel: 'Needs Review' };
}

export interface SavedTopicBreakdownItem {
  total: number;
  correct: number;
  totalMarks: number;
  earnedMarks: number;
}

export interface SavedTestHistoryQuestion {
  id: string;
  cardId?: string;
  type: ExamSectionType;
  promptText: string;
  expectedAnswer: string;
  userAnswer: string;
  originalUserAnswer?: string;
  skipped?: boolean;
  isCorrect: boolean;
  earnedMarks: number;
  totalMarks: number;
  whyExplanation: string;
  overridden?: boolean;
  flagged?: boolean;
  mcOptions?: string[];
  tfDisplayedAnswer?: string;
  tfIsTrue?: boolean;
  matchingItems?: Array<{ cardId: string; promptText: string; correctAnswer: string }>;
  matchingAnswers?: Record<string, string>;
  cardTags?: string[];
}

export interface SavedTestAttempt {
  id: string;
  deckId: string;
  deckName: string;
  completedAt: number;
  elapsedSec: number;
  questionCount: number;
  correctCount: number;
  skippedCount: number;
  totalMarks: number;
  rawMarks: number;
  rawPct: number;
  netMarks: number;
  netPct: number;
  negativeMarkingPenalty: NegativeMarkingPenalty;
  sectionTimeLimitMinutes: number;
  passThreshold?: number;
  passed: boolean;
  gradeLabel: string;
  byType?: Record<
    ExamSectionType,
    { total: number; correct: number; totalMarks: number; earnedMarks: number }
  >;
  byTag?: Record<string, SavedTopicBreakdownItem>;
  missedCardIds?: string[];
  questions: SavedTestHistoryQuestion[];
}

export function computeAttemptTopicBreakdown(
  questions: SavedTestHistoryQuestion[],
): Record<string, SavedTopicBreakdownItem> {
  const byTag: Record<string, SavedTopicBreakdownItem> = {};
  for (const q of questions) {
    const tags = q.cardTags && q.cardTags.length > 0 ? q.cardTags : ['General'];
    for (const tag of tags) {
      if (!byTag[tag]) {
        byTag[tag] = { total: 0, correct: 0, totalMarks: 0, earnedMarks: 0 };
      }
      byTag[tag].total += 1;
      byTag[tag].totalMarks += q.totalMarks;
      if (q.isCorrect) byTag[tag].correct += 1;
      byTag[tag].earnedMarks += q.earnedMarks;
    }
  }
  return byTag;
}

export function computeAttemptTypeBreakdown(
  questions: SavedTestHistoryQuestion[],
): Record<ExamSectionType, { total: number; correct: number; totalMarks: number; earnedMarks: number }> {
  const byType: Record<
    ExamSectionType,
    { total: number; correct: number; totalMarks: number; earnedMarks: number }
  > = {
    mc: { total: 0, correct: 0, totalMarks: 0, earnedMarks: 0 },
    tf: { total: 0, correct: 0, totalMarks: 0, earnedMarks: 0 },
    matching: { total: 0, correct: 0, totalMarks: 0, earnedMarks: 0 },
    written: { total: 0, correct: 0, totalMarks: 0, earnedMarks: 0 },
  };
  for (const q of questions) {
    const t = q.type;
    if (byType[t]) {
      byType[t].total += 1;
      byType[t].totalMarks += q.totalMarks;
      if (q.isCorrect) byType[t].correct += 1;
      byType[t].earnedMarks += q.earnedMarks;
    }
  }
  return byType;
}

export function loadTestHistory(deckId?: string): SavedTestAttempt[] {
  const raw = readSetting(TEST_HISTORY_STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter(
      (item): item is SavedTestAttempt =>
        Boolean(item && typeof item.id === 'string' && typeof item.deckId === 'string'),
    );
    if (deckId) {
      return valid.filter((attempt) => attempt.deckId === deckId);
    }
    return valid;
  } catch {
    return [];
  }
}

export function saveTestAttempt(attempt: SavedTestAttempt): SavedTestAttempt[] {
  const existing = loadTestHistory();
  const deduped = existing.filter((item) => item.id !== attempt.id);
  const next = [attempt, ...deduped].slice(0, MAX_TEST_HISTORY_ENTRIES);
  writeSetting(TEST_HISTORY_STORAGE_KEY, JSON.stringify(next));
  return next;
}
