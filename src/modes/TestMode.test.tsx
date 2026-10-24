// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestMode } from './TestMode';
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

    // Submit test with 1 correct and 1 unanswered -> 50%
    act(() => {
      getByTestId('test-submit-button')!.click();
    });

    expect(getByTestId('test-diagnostic-report')).not.toBeNull();
    expect(getByTestId('test-score-percentage')?.textContent).toBe('50%');

    // Click "Override: Mark as Correct" on the missed question -> score dynamically recalculates to 100%!
    const overrideBtn = container.querySelector(
      '[data-testid^="test-override-"]',
    ) as HTMLElement | null;
    expect(overrideBtn).not.toBeNull();

    act(() => {
      overrideBtn!.click();
    });

    expect(getByTestId('test-score-percentage')?.textContent).toBe('100%');
  });

  it('configures time limit, pass threshold, awards partial credit on matching matrix, and displays pass/fail status', () => {
    const deck = makeDeck();

    act(() => {
      root.render(createElement(TestMode, { deck }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    // Verify time limit buttons and pass threshold buttons exist in config
    expect(getByTestId('test-timelimit-15')).not.toBeNull();
    expect(getByTestId('test-pass-threshold-80')).not.toBeNull();

    act(() => {
      getByTestId('test-timelimit-15')!.click();
      getByTestId('test-pass-threshold-80')!.click();
      // Keep only matching enabled
      getByTestId('test-toggle-mc')!.click();
      getByTestId('test-toggle-tf')!.click();
      getByTestId('test-toggle-written')!.click();
    });

    act(() => {
      getByTestId('test-start-button')!.click();
    });

    // In taking screen: timer should show remaining countdown time (e.g. "15:00 left")
    const timerEl = getByTestId('test-timer');
    expect(timerEl?.textContent).toContain('left');

    // 4 cards were merged into 1 matching question: check cards covered note
    const coversNote = getByTestId('test-cards-covered-note');
    expect(coversNote?.textContent).toContain('covers 4 cards');

    // Submit test without matching any pairs -> 0 marks out of 4 (0%) -> Failed
    act(() => {
      getByTestId('test-submit-button')!.click();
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

    // Now click override on the missed question -> should upgrade to Good (3)
    const overrideBtn = container.querySelector(
      '[data-testid^="test-override-"]',
    ) as HTMLElement | null;
    expect(overrideBtn).not.toBeNull();

    act(() => {
      overrideBtn!.click();
    });

    expect(onSyncSrs).toHaveBeenCalledTimes(3);
    expect(syncCalls[2]).toEqual({
      cardId: againSync!.cardId,
      rating: 3,
    });
  });

  it('renders a deterministic one-line Why explanation and Explain with Gemini button on each graded question in the report (Item 16)', () => {
    const deck = makeDeck();

    act(() => {
      root.render(createElement(TestMode, { deck }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    // Scope to Starred (2 cards), MC only
    act(() => {
      getByTestId('test-toggle-tf')!.click();
      getByTestId('test-toggle-matching')!.click();
      getByTestId('test-toggle-written')!.click();
      getByTestId('test-scope-starred')!.click();
    });

    act(() => {
      getByTestId('test-start-button')!.click();
    });

    act(() => {
      getByTestId('test-submit-button')!.click();
    });

    const whyNodes = container.querySelectorAll('[data-testid^="test-question-why-"]');
    expect(whyNodes.length).toBe(2);
    expect(whyNodes[0]?.textContent).toContain('Why:');
    expect(whyNodes[0]?.textContent).toMatch(/Assets = Liabilities \+ Equity|Do not overstate assets/);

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
});
