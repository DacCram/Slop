// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  calculateExamScores,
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
});
