// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestMode, saveStoredTestConfig, TEST_CONFIG_STORAGE_KEY, computeTestGrade } from './TestMode';
import { writeSetting } from '../lib/repo';
import type { Deck, SRSCard } from '../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeCard(id: string, front: string, back: string, starred = false): SRSCard {
  return {
    id,
    front,
    back,
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-10-16',
    state: 'new',
    starred,
  };
}

function makeDeck(): Deck {
  return {
    id: 'deck-test-mode',
    name: 'AC113 Financial Accounting Exam',
    createdAt: 1000,
    updatedAt: 1000,
    cards: [
      makeCard('c1', 'Accounting Equation', 'Assets = Liabilities + Equity', true),
      makeCard('c2', 'Prudence Concept', 'Do not overstate assets or income, and do not understate liabilities or expenses.', true),
      makeCard('c3', 'Materiality', 'Information is material if omitting or misstating it could influence economic decisions.'),
      makeCard('c4', 'Business Entity Concept', 'Financial affairs of the business are kept separate from those of its owners.'),
    ],
    settings: { newPerDay: 20, reviewsPerDay: 100 },
    daily: { date: '2026-10-16', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
  };
}

describe('TestMode', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    writeSetting(TEST_CONFIG_STORAGE_KEY, '');
    sessionStorage.clear();
    window.scrollTo = vi.fn();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('configures question count & types, submits exam, renders diagnostic report, and dynamically recalculates score on Override', () => {
    const deck = makeDeck();
    const onPracticeMissedInLearn = vi.fn();

    act(() => {
      root.render(createElement(TestMode, { deck, onPracticeMissedInLearn }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    expect(getByTestId('test-config-screen')).not.toBeNull();

    // Disable Matching, TF, and Written so all questions are Multiple Choice, and scope to Starred Only (2 cards)
    act(() => {
      getByTestId('test-toggle-tf')!.click();
      getByTestId('test-toggle-matching')!.click();
      getByTestId('test-toggle-written')!.click();
      getByTestId('test-scope-starred')!.click();
    });

    act(() => {
      getByTestId('test-start-button')!.click();
    });

    // Question 1 of 2: leave unanswered or answer Q1 correctly and leave Q2 unanswered
    const prompt1 = getByTestId('test-question-prompt')?.textContent ?? '';
    const expectedSubstr = prompt1.includes('Accounting Equation')
      ? 'Assets = Liabilities + Equity'
      : 'Do not overstate assets';

    const correctOpt = [0, 1, 2, 3]
      .map((i) => getByTestId(`test-mc-option-${i}`))
      .find((btn) => btn?.textContent?.includes(expectedSubstr));
    expect(correctOpt).toBeTruthy();

    act(() => {
      correctOpt!.click();
    });

    // Navigate to Question 2 and answer incorrectly so it can be overridden (unanswered cannot be overridden)
    act(() => {
      getByTestId('test-next-question')!.click();
    });
    const prompt2 = getByTestId('test-question-prompt')?.textContent ?? '';
    const expectedSubstr2 = prompt2.includes('Accounting Equation')
      ? 'Assets = Liabilities + Equity'
      : 'Do not overstate assets';
    const wrongOpt = [0, 1, 2, 3]
      .map((i) => getByTestId(`test-mc-option-${i}`))
      .find((btn) => !btn?.textContent?.includes(expectedSubstr2));
    if (wrongOpt) {
      act(() => {
        wrongOpt.click();
      });
    }

    // Submit test with 1 correct and 1 incorrect -> 50%
    act(() => {
      getByTestId('test-submit-button')!.click();
    });

    expect(getByTestId('test-diagnostic-report')).not.toBeNull();
    expect(getByTestId('test-score-percentage')?.textContent).toBe('50%');

    // Click "Override: Mark as Correct" on the missed question -> confirmation modal opens
    const overrideBtn = container.querySelector(
      '[data-testid^="test-override-"]',
    ) as HTMLElement | null;
    expect(overrideBtn).not.toBeNull();

    act(() => {
      overrideBtn!.click();
    });

    const confirmOverrideBtn = getByTestId('test-confirm-override');
    expect(confirmOverrideBtn).not.toBeNull();
    act(() => {
      confirmOverrideBtn!.click();
    });

    expect(getByTestId('test-score-percentage')?.textContent).toBe('100%');
  });

  it('configures time limit, pass threshold, awards partial credit on matching matrix, and displays pass/fail status', () => {
    saveStoredTestConfig({
      timeLimitMinutes: 15,
      passThreshold: 80,
      enableMc: false,
      enableTf: false,
      enableWritten: false,
      enableMatching: true,
    });
    const deck = makeDeck();

    act(() => {
      root.render(createElement(TestMode, { deck }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    act(() => {
      getByTestId('test-start-button')!.click();
    });

    // In taking screen: timer should show remaining countdown time (e.g. "15:00 left")
    const timerEl = getByTestId('test-timer');
    expect(timerEl?.textContent).toContain('left');

    // 4 cards were merged into 1 matching question: check cards covered note
    const coversNote = getByTestId('test-cards-covered-note');
    expect(coversNote?.textContent).toContain('(4 cards tested)');

    // Submit test without matching any pairs -> warns of unanswered question, confirm submit anyway
    act(() => {
      getByTestId('test-submit-button')!.click();
    });

    const confirmSubmitBtn = getByTestId('test-confirm-submit-unanswered');
    expect(confirmSubmitBtn).not.toBeNull();
    act(() => {
      confirmSubmitBtn!.click();
    });

    expect(getByTestId('test-diagnostic-report')).not.toBeNull();
    const passStatus = getByTestId('test-pass-status');
    expect(passStatus?.textContent).toContain('Failed');
    expect(passStatus?.textContent).toContain('80% req');
  });

  it('syncs outcome-based ratings (Good 3 for correct, Again 1 for missed) and upgrades on override', () => {
    const deck = makeDeck();
    const syncCalls: Array<{ cardId: string; rating: number }> = [];
    const onSyncSrs = vi.fn((cardId: string, rating: number) => {
      syncCalls.push({ cardId, rating });
    });

    act(() => {
      root.render(createElement(TestMode, { deck, onSyncSrs }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    // Use Starred cards only (c1, c2) with only MC questions
    act(() => {
      getByTestId('test-toggle-tf')!.click();
      getByTestId('test-toggle-matching')!.click();
      getByTestId('test-toggle-written')!.click();
      getByTestId('test-scope-starred')!.click();
    });

    act(() => {
      getByTestId('test-start-button')!.click();
    });

    // Answer Q1 correctly
    const prompt1 = getByTestId('test-question-prompt')?.textContent ?? '';
    const isC1 = prompt1.includes('Accounting Equation');
    const expectedSubstr = isC1
      ? 'Assets = Liabilities + Equity'
      : 'Do not overstate assets';

    const correctOpt = [0, 1, 2, 3]
      .map((i) => getByTestId(`test-mc-option-${i}`))
      .find((btn) => btn?.textContent?.includes(expectedSubstr));
    expect(correctOpt).toBeTruthy();

    act(() => {
      correctOpt!.click();
    });

    // Next question: Q2
    act(() => {
      getByTestId('test-next-question')!.click();
    });

    // Answer Q2 incorrectly by picking an option that is not correct
    const prompt2 = getByTestId('test-question-prompt')?.textContent ?? '';
    const expectedSubstr2 = prompt2.includes('Accounting Equation')
      ? 'Assets = Liabilities + Equity'
      : 'Do not overstate assets';

    const incorrectOpt = [0, 1, 2, 3]
      .map((i) => getByTestId(`test-mc-option-${i}`))
      .find((btn) => !btn?.textContent?.includes(expectedSubstr2));
    expect(incorrectOpt).toBeTruthy();

    act(() => {
      incorrectOpt!.click();
    });

    // Submit test
    act(() => {
      getByTestId('test-submit-button')!.click();
    });

    // onSyncSrs should have been called twice: 1 Good (3) and 1 Again (1)
    expect(onSyncSrs).toHaveBeenCalledTimes(2);
    const goodSync = syncCalls.find((c) => c.rating === 3);
    const againSync = syncCalls.find((c) => c.rating === 1);
    expect(goodSync).toBeTruthy();
    expect(againSync).toBeTruthy();
    expect(goodSync!.cardId).not.toBe(againSync!.cardId);

    // Now click override on the missed question -> opens confirm modal, then upgrades to Good (3)
    const overrideBtn = container.querySelector(
      '[data-testid^="test-override-"]',
    ) as HTMLElement | null;
    expect(overrideBtn).not.toBeNull();

    act(() => {
      overrideBtn!.click();
    });

    const confirmOverrideBtn = getByTestId('test-confirm-override');
    expect(confirmOverrideBtn).not.toBeNull();
    act(() => {
      confirmOverrideBtn!.click();
    });

    expect(onSyncSrs).toHaveBeenCalledTimes(3);
    expect(syncCalls[2]).toEqual({
      cardId: againSync!.cardId,
      rating: 3,
    });
  });

  it('renders a deterministic one-line Why explanation and Explain with Gemini button on each graded question in the report (Item 16)', () => {
    saveStoredTestConfig({
      scope: 'starred',
      enableMc: true,
      enableTf: false,
      enableMatching: false,
      enableWritten: false,
    });
    const deck = makeDeck();

    act(() => {
      root.render(createElement(TestMode, { deck }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    act(() => {
      getByTestId('test-start-button')!.click();
    });

    // Question 1 answered, Question 2 left unanswered
    const correctOpt = [0, 1, 2, 3]
      .map((i) => getByTestId(`test-mc-option-${i}`))
      .find((btn) => btn?.textContent?.includes('Assets = Liabilities') || btn?.textContent?.includes('Do not overstate'));
    if (correctOpt) {
      act(() => {
        correctOpt.click();
      });
    }

    act(() => {
      getByTestId('test-submit-button')!.click();
    });

    const confirmSubmitBtn = getByTestId('test-confirm-submit-unanswered');
    expect(confirmSubmitBtn).not.toBeNull();
    act(() => {
      confirmSubmitBtn!.click();
    });

    const whyNodes = container.querySelectorAll('[data-testid^="test-question-why-"]');
    expect(whyNodes.length).toBe(2);
    expect(whyNodes[0]?.textContent).toContain('Why:');
    expect(whyNodes[0]?.textContent).toMatch(/Assets = Liabilities \+ Equity|Do not overstate assets/);
    expect(whyNodes[1]?.textContent).toContain('Unanswered');

    const geminiBtns = container.querySelectorAll('[data-testid^="test-explain-gemini-"]');
    expect(geminiBtns.length).toBe(2);

    // Clicking Explain with Gemini opens the GeminiExplainModal
    act(() => {
      (geminiBtns[0] as HTMLButtonElement).click();
    });

    expect(document.body.textContent).toContain('Explain with Gemini');
  });

  it('supports Exam-Realism Pack: negative marking with Skip (0 pts), per-section timing, and persistent Test History archive (Item 17)', () => {
    const deck = makeDeck();

    act(() => {
      root.render(createElement(TestMode, { deck }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    // Enable Negative Marking (-0.25) and Per-Section Timing (2m)
    const negBtn = getByTestId('test-negmark-0.25');
    const secTimeBtn = getByTestId('test-section-time-2');
    expect(negBtn).not.toBeNull();
    expect(secTimeBtn).not.toBeNull();

    act(() => {
      negBtn!.click();
      secTimeBtn!.click();
      getByTestId('test-toggle-tf')!.click();
      getByTestId('test-toggle-matching')!.click();
      getByTestId('test-toggle-written')!.click();
      getByTestId('test-scope-starred')!.click();
    });

    act(() => {
      getByTestId('test-start-button')!.click();
    });

    // Section timer is shown in header
    expect(getByTestId('test-section-timer')).not.toBeNull();

    // Skip (0 pts) button is available when negative marking is active
    const skipBtn = getByTestId('test-skip-question');
    expect(skipBtn).not.toBeNull();
    expect(skipBtn?.textContent).toContain('Skip (0 pts)');

    // Click Skip on Question 1 -> advances to Question 2 with 0 penalty
    act(() => {
      skipBtn!.click();
    });

    // Answer Question 2 wrongly -> -0.25 mark penalty
    const prompt2 = getByTestId('test-question-prompt')?.textContent ?? '';
    const expectedSubstr2 = prompt2.includes('Accounting Equation')
      ? 'Assets = Liabilities + Equity'
      : 'Do not overstate assets';
    const wrongOpt = [0, 1, 2, 3]
      .map((i) => getByTestId(`test-mc-option-${i}`))
      .find((btn) => !btn?.textContent?.includes(expectedSubstr2));
    act(() => {
      wrongOpt!.click();
    });

    // Submit test
    act(() => {
      getByTestId('test-submit-button')!.click();
    });

    // Report displays both Raw Score and Net Exam Score
    const rawScoreEl = getByTestId('test-raw-score');
    const netScoreEl = getByTestId('test-net-score');
    expect(rawScoreEl).not.toBeNull();
    expect(netScoreEl).not.toBeNull();
    expect(rawScoreEl?.textContent).toContain('0 / 2');
    expect(netScoreEl?.textContent).toContain('-0.25 / 2');

    // Open Test History archive from report screen and inspect the saved attempt
    const historyBtn = getByTestId('test-open-history');
    expect(historyBtn).not.toBeNull();
    act(() => {
      historyBtn!.click();
    });

    const historyDrawer = getByTestId('test-history-drawer');
    expect(historyDrawer).not.toBeNull();
    expect(historyDrawer?.textContent).toContain('AC113 Financial Accounting Exam');
  });

  it('Section 6 requirements: carries choices through, provides instant check feedback, labels report headline, and persists overrides to Test History', () => {
    saveStoredTestConfig({
      format: 'instant',
      enableMc: false,
      enableTf: false,
      enableMatching: false,
      enableWritten: true,
    });
    const deck = makeDeck();

    // Render with initialQuestionCount = 2
    act(() => {
      root.render(createElement(TestMode, { deck, initialQuestionCount: 2 }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    act(() => {
      getByTestId('test-start-button')!.click();
    });

    // Enter written answer and check instantly
    const writtenInput = getByTestId('test-written-input') as HTMLInputElement | null;
    expect(writtenInput).not.toBeNull();

    act(() => {
      // Type answer
      const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
      nativeSetter.call(writtenInput, 'Assets = Liabilities + Equity');
      writtenInput!.dispatchEvent(new Event('input', { bubbles: true }));
    });

    act(() => {
      // Click Check
      const checkBtn = getByTestId('test-check-answer-btn');
      if (checkBtn) checkBtn.click();
    });

    // Instant feedback banner is displayed
    const instantBanner = getByTestId('test-instant-feedback');
    expect(instantBanner).not.toBeNull();

    // Submit test
    act(() => {
      getByTestId('test-submit-button')!.click();
    });

    const confirmSubmitBtn = getByTestId('test-confirm-submit-unanswered');
    if (confirmSubmitBtn) {
      act(() => {
        confirmSubmitBtn.click();
      });
    }

    // Verify report headline has labelled lines:
    // "Marks: X/Y (Z%)" and "Questions correct: A/B"
    const headlineMarks = getByTestId('test-headline-marks');
    const headlineQuestions = getByTestId('test-headline-questions');
    expect(headlineMarks).not.toBeNull();
    expect(headlineQuestions).not.toBeNull();
    expect(headlineMarks?.textContent).toContain('Marks:');
    expect(headlineQuestions?.textContent).toContain('Questions correct:');

    // Override question if there's a missed question
    const overrideBtn = container.querySelector('[data-testid^="test-override-"]') as HTMLElement | null;
    if (overrideBtn) {
      act(() => {
        overrideBtn.click();
      });

      const confirmOverrideBtn = getByTestId('test-confirm-override');
      if (confirmOverrideBtn) {
        act(() => {
          confirmOverrideBtn.click();
        });
      }

      // Open history drawer and verify the overridden question is marked in history
      const historyBtn = getByTestId('test-open-history');
      act(() => {
        historyBtn!.click();
      });

      const historyDrawer = getByTestId('test-history-drawer');
      expect(historyDrawer?.textContent).toContain('Overridden');
    }
  });

  it('computes exactly ONE verdict: below threshold yields Needs Review / Failed only, never Pass', () => {
    // 54% with 70% threshold
    const below1 = computeTestGrade(54, 70);
    expect(below1.passed).toBe(false);
    expect(below1.gradeLabel).toBe('Needs Review');
    expect(below1.gradeLabel).not.toBe('Pass');

    // 62% with 70% threshold
    const below2 = computeTestGrade(62, 70);
    expect(below2.passed).toBe(false);
    expect(below2.gradeLabel).toBe('Needs Review');
    expect(below2.gradeLabel).not.toBe('Pass');

    // 70% with 70% threshold
    const passThreshold = computeTestGrade(70, 70);
    expect(passThreshold.passed).toBe(true);
    expect(passThreshold.gradeLabel).toBe('Merit');

    // 85% with 70% threshold
    const distinction = computeTestGrade(85, 70);
    expect(distinction.passed).toBe(true);
    expect(distinction.gradeLabel).toBe('Distinction');

    // Section 4 non-overlapping thresholds: Distinction >= 85%, Merit >= 70%, Pass >= 50%, Needs Review < 50%
    expect(computeTestGrade(49)).toEqual({ passed: false, gradeLabel: 'Needs Review' });
    expect(computeTestGrade(50)).toEqual({ passed: true, gradeLabel: 'Pass' });
    expect(computeTestGrade(69)).toEqual({ passed: true, gradeLabel: 'Pass' });
    expect(computeTestGrade(70)).toEqual({ passed: true, gradeLabel: 'Merit' });
    expect(computeTestGrade(84)).toEqual({ passed: true, gradeLabel: 'Merit' });
    expect(computeTestGrade(85)).toEqual({ passed: true, gradeLabel: 'Distinction' });
  });

  it('preserves active report on reload via sessionStorage and clears on return to config', () => {
    const deck = makeDeck();
    // Simulate saved attempt in sessionStorage
    const attemptId = 'test-attempt-session-1';
    sessionStorage.setItem('recall:active-test-report', attemptId);
    writeSetting(
      'recall.test.history',
      JSON.stringify([
        {
          id: attemptId,
          deckId: deck.id,
          deckName: deck.name,
          completedAt: Date.now(),
          elapsedSec: 45,
          questionCount: 1,
          correctCount: 1,
          skippedCount: 0,
          totalMarks: 1,
          rawMarks: 1,
          rawPct: 100,
          netMarks: 1,
          netPct: 100,
          negativeMarkingPenalty: 0,
          sectionTimeLimitMinutes: 0,
          passed: true,
          gradeLabel: 'Distinction',
          questions: [
            {
              id: 'c1',
              type: 'mc',
              promptText: 'Accounting Equation',
              expectedAnswer: 'Assets = Liabilities + Equity',
              userAnswer: 'Assets = Liabilities + Equity',
              skipped: false,
              isCorrect: true,
              earnedMarks: 1,
              totalMarks: 1,
              whyExplanation: 'Confirmed',
            },
          ],
        },
      ]),
    );

    // Mount TestMode: should restore to report phase
    act(() => {
      root.render(createElement(TestMode, { deck }));
    });

    const reportEl = container.querySelector('[data-testid="test-diagnostic-report"]');
    expect(reportEl).not.toBeNull();
    expect(container.textContent).toContain('Diagnostic Exam Report');

    // Clicking New Test should clear sessionStorage and return to config phase
    const newTestBtn = container.querySelector('[data-testid="test-new-test"]') as HTMLElement;
    expect(newTestBtn).not.toBeNull();
    act(() => {
      newTestBtn.click();
    });

    expect(sessionStorage.getItem('recall:active-test-report')).toBeNull();
    const configEl = container.querySelector('[data-testid="test-config-screen"]');
    expect(configEl).not.toBeNull();
  });

  it('Section 3 & 4: renders report ONLY from stored record, preserves fields on reload, matches Test History field-for-field, and updates synchronously on override', () => {
    saveStoredTestConfig({
      enableMc: true,
      enableTf: false,
      enableMatching: false,
      enableWritten: false,
      scope: 'all',
      shuffleQuestions: false,
    });
    const deck = makeDeck();

    act(() => {
      root.render(createElement(TestMode, { deck, initialQuestionCount: 3 }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    act(() => {
      getByTestId('test-start-button')!.click();
    });

    // Question 1: Flag it, and answer correctly
    act(() => {
      getByTestId('test-flag-button')!.click();
    });
    const prompt1 = getByTestId('test-question-prompt')?.textContent ?? '';
    const q1Expected = prompt1.includes('Accounting Equation')
      ? 'Assets = Liabilities + Equity'
      : prompt1.includes('Prudence')
        ? 'Do not overstate assets'
        : 'Information is material';
    const optCorrect = [0, 1, 2, 3]
      .map((i) => getByTestId(`test-mc-option-${i}`))
      .find((b) => b?.textContent?.includes(q1Expected));
    act(() => {
      optCorrect?.click();
    });

    // Advance to Question 2: Answer incorrectly
    act(() => {
      getByTestId('test-next-question')!.click();
    });
    const prompt2 = getByTestId('test-question-prompt')?.textContent ?? '';
    const q2Expected = prompt2.includes('Accounting Equation')
      ? 'Assets = Liabilities + Equity'
      : prompt2.includes('Prudence')
        ? 'Do not overstate assets'
        : 'Information is material';
    const optWrong = [0, 1, 2, 3]
      .map((i) => getByTestId(`test-mc-option-${i}`))
      .find((b) => !b?.textContent?.includes(q2Expected));
    act(() => {
      optWrong?.click();
    });

    // Advance to Question 3: Leave unanswered (click submit directly)
    act(() => {
      getByTestId('test-submit-button')!.click();
    });

    // Unanswered modal warning appears -> confirm submit anyway
    const confirmSubmit = getByTestId('test-confirm-submit-unanswered');
    expect(confirmSubmit).not.toBeNull();
    act(() => {
      confirmSubmit!.click();
    });

    // Report View is displayed
    expect(getByTestId('test-diagnostic-report')).not.toBeNull();

    // 1. Check Section 4 Grade Bands & Denominators:
    // 1 correct out of 3 = 33% -> Needs Review (< 50%)
    const pctBefore = getByTestId('test-score-percentage')?.textContent;
    expect(pctBefore).toBe('33%');

    const passStatusBefore = getByTestId('test-pass-status')?.textContent;
    expect(passStatusBefore).toContain('Failed');

    const headlineMarksBefore = getByTestId('test-headline-marks')?.textContent;
    expect(headlineMarksBefore).toBe('Marks: 1/3 (33%)');

    const headlineQuestionsBefore = getByTestId('test-headline-questions')?.textContent;
    expect(headlineQuestionsBefore).toBe('Questions correct: 1/3 · 1 incorrect · 1 unanswered');

    // Section 4 Topic breakdown: questions and marks in separate labelled columns
    const topicBreakdown = getByTestId('test-topic-breakdown')?.textContent ?? '';
    expect(topicBreakdown).toContain('1/3 questions · 1/3 marks (33%)');
    expect(topicBreakdown).not.toMatch(/\d+\/\d+\s*Qs\s*\(\d+%\)/);

    // Section 4 Blank question Why text: teaching explanation with rule and re-study
    const whyQ3Before = container.querySelector('[data-testid^="test-question-why-c3"], [data-testid^="test-question-why-q-c3"]')?.textContent ?? '';
    expect(whyQ3Before).toContain('Unanswered concept for');
    expect(whyQ3Before).toContain('the required rule is');
    expect(whyQ3Before).toContain('Re-study:');

    // Flagged badge on Q1 is visible
    const flagIndicatorBefore = container.querySelector('[data-testid^="test-flagged-indicator-"]');
    expect(flagIndicatorBefore).not.toBeNull();

    // 2. Section 3: Reload and verify that report view renders ONLY from stored record
    // Unmount and remount TestMode
    act(() => {
      root.unmount();
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => {
      root.render(createElement(TestMode, { deck }));
    });

    // Report view reloaded
    expect(getByTestId('test-diagnostic-report')).not.toBeNull();
    expect(getByTestId('test-score-percentage')?.textContent).toBe(pctBefore);
    expect(getByTestId('test-pass-status')?.textContent).toBe(passStatusBefore);
    expect(getByTestId('test-headline-marks')?.textContent).toBe(headlineMarksBefore);
    expect(getByTestId('test-headline-questions')?.textContent).toBe(headlineQuestionsBefore);
    expect(getByTestId('test-topic-breakdown')?.textContent).toContain('1/3 questions · 1/3 marks (33%)');

    const whyQ3Reloaded = container.querySelector('[data-testid^="test-question-why-c3"], [data-testid^="test-question-why-q-c3"]')?.textContent ?? '';
    expect(whyQ3Reloaded).toBe(whyQ3Before);

    const flagIndicatorReloaded = container.querySelector('[data-testid^="test-flagged-indicator-"]');
    expect(flagIndicatorReloaded).not.toBeNull();

    // 3. Test History Modal comparison: carries the same marks model, grade bands, per-topic breakdown, and flags
    act(() => {
      getByTestId('test-open-history')!.click();
    });

    const historyDrawer = getByTestId('test-history-drawer');
    expect(historyDrawer).not.toBeNull();
    expect(historyDrawer?.textContent).toContain('Distinction ≥ 85% · Merit ≥ 70% · Pass ≥ 50% · Needs Review < 50%');
    expect(historyDrawer?.textContent).toContain('Questions correct: 1/3 · 1 incorrect · 1 unanswered');

    const historyTopicBreakdown = getByTestId('test-history-topic-breakdown');
    expect(historyTopicBreakdown?.textContent).toContain('1/3 questions · 1/3 marks (33%)');

    const historyFlagged = container.querySelector('[data-testid^="test-history-flagged-"]');
    expect(historyFlagged).not.toBeNull();

    // Close history drawer
    act(() => {
      getByTestId('test-close-history')!.click();
    });

    // 4. Override: Mark Q2 as correct -> synchronous update of stored attempt, score, pill, history
    const overrideBtn = container.querySelector('[data-testid^="test-override-"]') as HTMLElement | null;
    expect(overrideBtn).not.toBeNull();

    act(() => {
      overrideBtn!.click();
    });

    const confirmOverrideBtn = getByTestId('test-confirm-override');
    expect(confirmOverrideBtn).not.toBeNull();
    act(() => {
      confirmOverrideBtn!.click();
    });

    // Now score is 2/3 (67%) -> Pass (>= 50%)
    expect(getByTestId('test-score-percentage')?.textContent).toBe('67%');
    expect(getByTestId('test-pass-status')?.textContent).toContain('Passed');
    expect(getByTestId('test-headline-marks')?.textContent).toBe('Marks: 2/3 (67%)');
    expect(getByTestId('test-headline-questions')?.textContent).toBe('Questions correct: 2/3 · 0 incorrect · 1 unanswered');
    expect(getByTestId('test-topic-breakdown')?.textContent).toContain('2/3 questions · 2/3 marks (67%)');

    // Audit marker is visible
    const auditMarker = getByTestId('test-override-audit-marker');
    expect(auditMarker).not.toBeNull();
    expect(auditMarker?.textContent).toContain('Overridden by learner · originally:');

    // Reopen history and verify the stored attempt was updated synchronously
    act(() => {
      getByTestId('test-open-history')!.click();
    });

    expect(container.textContent).toContain('Questions correct: 2/3 · 0 incorrect · 1 unanswered');
    expect(container.textContent).toContain('Marks: 2/3 (67%)');
  });
});
