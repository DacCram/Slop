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
});
