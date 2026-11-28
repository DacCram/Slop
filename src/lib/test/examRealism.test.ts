// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  calculateExamScores,
  computeAttemptTopicBreakdown,
  computeAttemptTypeBreakdown,
  computeTestGrade,
  getQuestionSections,
  loadTestHistory,
  MAX_TEST_HISTORY_ENTRIES,
  orderQuestionsBySection,
  resolveActiveSectionState,
  saveTestAttempt,
  TEST_HISTORY_STORAGE_KEY,
  type SavedTestAttempt,
} from './examRealism';
import { createMemoryRepository } from '../repo/memoryRepository';
import { readSetting, setRepository } from '../repo';

describe('examRealism pure logic (Item 17)', () => {
  beforeEach(() => {
    setRepository(createMemoryRepository());
  });

  it('calculates Raw Score and Net Exam Score with negative marking and 0 penalty for skipped questions', () => {
    const questions = [
      { id: 'q1', type: 'mc' as const, marks: 1 },
      { id: 'q2', type: 'mc' as const, marks: 1 },
      { id: 'q3', type: 'mc' as const, marks: 1 },
      { id: 'q4', type: 'written' as const, marks: 1 },
    ];
    const responses = {
      // Q1: correct (+1 raw, +1 net)
      q1: { answered: true, userAnswer: 'A', isCorrect: true, earnedMarks: 1 },
      // Q2: wrong (-0.25 penalty in net)
      q2: { answered: true, userAnswer: 'B', isCorrect: false, earnedMarks: 0 },
      // Q3: explicitly skipped (0 raw, 0 penalty in net)
      q3: { answered: false, skipped: true, userAnswer: '', isCorrect: false, earnedMarks: 0 },
      // Q4: wrong (-0.25 penalty in net)
      q4: { answered: true, userAnswer: 'C', isCorrect: false, earnedMarks: 0 },
    };

    const scores = calculateExamScores(questions, responses, 0.25);
    expect(scores.totalMarks).toBe(4);
    expect(scores.rawMarks).toBe(1);
    expect(scores.rawPct).toBe(25);
    expect(scores.penaltyDeducted).toBe(0.5);
    expect(scores.netMarks).toBe(0.5);
    expect(scores.netPct).toBe(13);
    expect(scores.skippedCount).toBe(1);
    expect(scores.wrongAnsweredCount).toBe(2);
  });

  it('does not count overridden questions as skipped even if originally blank/skipped', () => {
    const questions = [
      { id: 'q1', type: 'mc' as const, marks: 1 },
      { id: 'q2', type: 'mc' as const, marks: 1 },
    ];
    // Both originally skipped
    const responses = {
      q1: { answered: false, skipped: true, userAnswer: '', isCorrect: false, earnedMarks: 0 },
      q2: { answered: false, skipped: true, userAnswer: '', isCorrect: false, earnedMarks: 0 },
    };
    const beforeOverride = calculateExamScores(questions, responses, 0);
    expect(beforeOverride.skippedCount).toBe(2);

    // Override Q1 to correct
    const overriddenResponses = {
      ...responses,
      q1: { answered: true, skipped: false, overridden: true, userAnswer: '(Overridden)', isCorrect: true, earnedMarks: 1 },
    };
    const afterOverride = calculateExamScores(questions, overriddenResponses, 0);
    expect(afterOverride.skippedCount).toBe(1);
    expect(afterOverride.rawMarks).toBe(1);
  });

  it('groups questions by section and resolves section timer expiry and auto-advance', () => {
    const rawQuestions = [
      { id: 'q1', type: 'mc' as const },
      { id: 'q2', type: 'written' as const },
      { id: 'q3', type: 'mc' as const },
      { id: 'q4', type: 'tf' as const },
    ];
    const ordered = orderQuestionsBySection(rawQuestions);
    expect(ordered.map((q) => q.type)).toEqual(['mc', 'mc', 'tf', 'written']);

    const sections = getQuestionSections(ordered);
    expect(sections).toHaveLength(3);
    expect(sections[0]).toMatchObject({
      type: 'mc',
      label: 'Multiple Choice',
      startIndex: 0,
      endIndex: 1,
    });
    expect(sections[1]).toMatchObject({
      type: 'tf',
      label: 'True / False',
      startIndex: 2,
      endIndex: 2,
    });
    expect(sections[2]).toMatchObject({
      type: 'written',
      label: 'Written',
      startIndex: 3,
      endIndex: 3,
    });

    // At 30s into a 2-minute section limit on Q1 (mc): not expired, 90s remaining
    const activeState = resolveActiveSectionState(sections, 0, 30, 2, {});
    expect(activeState.activeSection?.type).toBe('mc');
    expect(activeState.remainingSec).toBe(90);
    expect(activeState.isExpired).toBe(false);
    expect(activeState.nextSectionStartIndex).toBe(2);

    // At 120s into a 2-minute section limit: expired, advances to index 2 (tf)
    const expiredState = resolveActiveSectionState(sections, 0, 120, 2, {});
    expect(expiredState.isExpired).toBe(true);
    expect(expiredState.nextSectionStartIndex).toBe(2);
  });

  it('persists test history in recall.test.history bounded to 50 attempts and filters by deck', () => {
    expect(loadTestHistory()).toEqual([]);

    for (let i = 1; i <= 55; i++) {
      const attempt: SavedTestAttempt = {
        id: `attempt-${i}`,
        deckId: i % 2 === 0 ? 'deck-even' : 'deck-odd',
        deckName: i % 2 === 0 ? 'Even Deck' : 'Odd Deck',
        completedAt: 1000 + i,
        elapsedSec: 45,
        questionCount: 10,
        correctCount: 8,
        skippedCount: 1,
        totalMarks: 10,
        rawMarks: 8,
        rawPct: 80,
        netMarks: 7.75,
        netPct: 78,
        negativeMarkingPenalty: 0.25,
        sectionTimeLimitMinutes: 5,
        passed: true,
        gradeLabel: 'Merit',
        questions: [
          {
            id: 'q1',
            type: 'mc',
            promptText: 'What is IFRS 15?',
            expectedAnswer: 'Revenue from Contracts with Customers',
            userAnswer: 'Revenue from Contracts with Customers',
            isCorrect: true,
            earnedMarks: 1,
            totalMarks: 1,
            whyExplanation: 'Confirmed: IFRS 15 governs Revenue from Contracts with Customers.',
          },
        ],
      };
      saveTestAttempt(attempt);
    }

    const allSaved = loadTestHistory();
    expect(allSaved).toHaveLength(MAX_TEST_HISTORY_ENTRIES);
    expect(allSaved[0].id).toBe('attempt-55');
    expect(readSetting(TEST_HISTORY_STORAGE_KEY)).toBeTruthy();

    const evenOnly = loadTestHistory('deck-even');
    expect(evenOnly.every((a) => a.deckId === 'deck-even')).toBe(true);
  });

  it('computes distinct non-overlapping grade bands (Section 4): Distinction >= 85%, Merit >= 70%, Pass >= 50%, Needs Review < 50%', () => {
    // Under 50%
    const grade0 = computeTestGrade(0, 50);
    expect(grade0).toEqual({ passed: false, gradeLabel: 'Needs Review' });

    const grade49 = computeTestGrade(49, 50);
    expect(grade49).toEqual({ passed: false, gradeLabel: 'Needs Review' });

    // 50% - 69%
    const grade50 = computeTestGrade(50, 50);
    expect(grade50).toEqual({ passed: true, gradeLabel: 'Pass' });

    const grade69 = computeTestGrade(69, 50);
    expect(grade69).toEqual({ passed: true, gradeLabel: 'Pass' });

    // 70% - 84%
    const grade70 = computeTestGrade(70, 50);
    expect(grade70).toEqual({ passed: true, gradeLabel: 'Merit' });

    const grade84 = computeTestGrade(84, 50);
    expect(grade84).toEqual({ passed: true, gradeLabel: 'Merit' });

    // 85%+
    const grade85 = computeTestGrade(85, 50);
    expect(grade85).toEqual({ passed: true, gradeLabel: 'Distinction' });

    const grade100 = computeTestGrade(100, 50);
    expect(grade100).toEqual({ passed: true, gradeLabel: 'Distinction' });

    // Exactly one verdict label is returned for every score
    const scores = [0, 49, 50, 69, 70, 84, 85, 100];
    for (const s of scores) {
      const res = computeTestGrade(s, 50);
      expect(['Distinction', 'Merit', 'Pass', 'Needs Review']).toContain(res.gradeLabel);
    }
  });

  it('computes separate question and marks breakdown by topic and type', () => {
    const questions = [
      {
        id: 'q1',
        type: 'mc' as const,
        promptText: 'P1',
        expectedAnswer: 'E1',
        userAnswer: 'E1',
        isCorrect: true,
        earnedMarks: 1,
        totalMarks: 1,
        whyExplanation: 'why',
        cardTags: ['Ethics', 'Framework'],
      },
      {
        id: 'q2',
        type: 'written' as const,
        promptText: 'P2',
        expectedAnswer: 'E2',
        userAnswer: 'W2',
        isCorrect: false,
        earnedMarks: 0,
        totalMarks: 2,
        whyExplanation: 'why',
        cardTags: ['Ethics'],
      },
    ];

    const topicBreakdown = computeAttemptTopicBreakdown(questions);
    expect(topicBreakdown['Ethics']).toEqual({
      total: 2,
      correct: 1,
      totalMarks: 3,
      earnedMarks: 1,
    });
    expect(topicBreakdown['Framework']).toEqual({
      total: 1,
      correct: 1,
      totalMarks: 1,
      earnedMarks: 1,
    });

    const typeBreakdown = computeAttemptTypeBreakdown(questions);
    expect(typeBreakdown.mc).toEqual({ total: 1, correct: 1, totalMarks: 1, earnedMarks: 1 });
    expect(typeBreakdown.written).toEqual({ total: 1, correct: 0, totalMarks: 2, earnedMarks: 0 });
    expect(typeBreakdown.tf).toEqual({ total: 0, correct: 0, totalMarks: 0, earnedMarks: 0 });
  });
});
