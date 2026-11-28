// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { act } from 'react';
import { TestMode, TEST_CONFIG_STORAGE_KEY } from './TestMode';
import type { Deck, SRSCard } from '../types';
import { clearActiveTestReportId, setActiveTestReportId } from '../lib/storage';
import { saveTestAttempt } from '../lib/test/examRealism';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeSampleDeck(): Deck {
  const cards: SRSCard[] = [
    {
      id: 'c1',
      front: 'Asset',
      back: 'Resource controlled by the entity',
      reps: 2,
      interval: 4,
      easeFactor: 2.5,
      dueDate: '2026-10-15', // Due
      state: 'review',
      createdAt: Date.now() - 100000,
      tags: ['Accounting', 'Balance Sheet'],
    },
    {
      id: 'c2',
      front: 'Liability',
      back: 'Present obligation arising from past events',
      reps: 0,
      interval: 0,
      easeFactor: 2.5,
      dueDate: '2026-10-20', // Not due
      state: 'new',
      createdAt: Date.now() - 50000,
      tags: ['Accounting'],
    },
    {
      id: 'c3',
      front: 'Equity',
      back: 'Residual interest in the assets',
      reps: 1,
      interval: 1,
      easeFactor: 2.5,
      dueDate: '2026-10-20',
      state: 'review',
      createdAt: Date.now() - 20000,
      tags: ['Finance'],
    },
  ];

  return {
    id: 'd1',
    name: 'Accounting Fundamentals',
    cards,
    settings: { newPerDay: 10, reviewsPerDay: 20 },
    daily: { date: '2026-10-15', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    createdAt: Date.now() - 200000,
    updatedAt: Date.now(),
  };
}

describe('TestMode Trust & Pedagogical Invariants (Section 3)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    localStorage.clear();
    clearActiveTestReportId();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    localStorage.clear();
    clearActiveTestReportId();
  });

  it('Item 1: Instant check locks options immediately after selection (one-shot judgment)', () => {
    localStorage.setItem(
      TEST_CONFIG_STORAGE_KEY,
      JSON.stringify({
        testFormat: 'instant',
        enableMc: true,
        enableTf: false,
        enableMatching: false,
        enableWritten: false,
        questionCount: 2,
      }),
    );

    const deck = makeSampleDeck();
    act(() => {
      root.render(createElement(TestMode, { deck, initialQuestionCount: 2 }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    act(() => {
      getByTestId('test-start-button')!.click();
    });

    // Option 0
    const opt0 = getByTestId('test-mc-option-0') as HTMLButtonElement | null;
    expect(opt0).not.toBeNull();
    expect(opt0?.disabled).toBe(false);

    // Select option 0
    act(() => {
      opt0!.click();
    });

    // Now all MC options must be disabled in instant check mode
    const opt1 = getByTestId('test-mc-option-1') as HTMLButtonElement | null;
    expect(opt0?.disabled).toBe(true);
    expect(opt1?.disabled).toBe(true);
    expect(getByTestId('test-instant-feedback')).not.toBeNull();
  });

  it('Item 2: Override discipline forbids override on blank questions, requires modal confirmation, and audits original answer', () => {
    localStorage.setItem(
      TEST_CONFIG_STORAGE_KEY,
      JSON.stringify({
        testFormat: 'exam',
        enableMc: true,
        enableTf: false,
        enableMatching: false,
        enableWritten: false,
        questionCount: 2,
      }),
    );

    const deck = makeSampleDeck();
    act(() => {
      root.render(createElement(TestMode, { deck, initialQuestionCount: 2 }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    act(() => {
      getByTestId('test-start-button')!.click();
    });

    // Answer Q1 with wrong option
    const prompt1 = getByTestId('test-question-prompt')?.textContent?.trim() ?? '';
    const targetQ = deck.cards.find((c) => c.front.trim() === prompt1 || c.back.trim() === prompt1);
    const correctText = targetQ ? (targetQ.front.trim() === prompt1 ? targetQ.back : targetQ.front) : 'Resource controlled';
    const correctOpt = [0, 1, 2, 3]
      .map((i) => getByTestId(`test-mc-option-${i}`))
      .find((b) => b?.textContent?.includes(correctText));
    const wrongOpt = [0, 1, 2, 3]
      .map((i) => getByTestId(`test-mc-option-${i}`))
      .find((b) => b && b !== correctOpt);

    act(() => {
      wrongOpt!.click();
    });

    // Leave Q2 blank and submit
    act(() => {
      getByTestId('test-submit-button')!.click();
    });

    // Item 9 verification: Unanswered modal appears
    expect(container.textContent).toContain('Unanswered Questions');
    expect(container.textContent).toContain('Q2');
    act(() => {
      getByTestId('test-confirm-submit-unanswered')!.click();
    });

    // In report: Q1 has override button (since user answered it wrong), Q2 does NOT have override button (blank)
    const overrideButtons = container.querySelectorAll('[data-testid^="test-override-"]');
    expect(overrideButtons.length).toBe(1); // Only Q1, NOT Q2!

    // Clicking override opens confirmation modal
    act(() => {
      (overrideButtons[0] as HTMLElement).click();
    });
    expect(container.textContent).toContain('Confirm Override');
    expect(container.textContent).toContain('+1 mark');

    // Confirm override
    act(() => {
      getByTestId('test-confirm-override')!.click();
    });

    // Overridden audit marker is present
    const auditMarker = getByTestId('test-override-audit-marker');
    expect(auditMarker).not.toBeNull();
    expect(auditMarker?.textContent).toContain('Overridden by learner · originally:');
  });

  it('Item 3: Persists report across page reload without mutating scores or answers', () => {
    const deck = makeSampleDeck();
    const attemptId = 'test-persist-123';
    saveTestAttempt({
      id: attemptId,
      deckId: deck.id,
      deckName: deck.name,
      completedAt: Date.now() - 10000,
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
          id: 'q-c1-0',
          type: 'mc',
          promptText: 'Asset',
          expectedAnswer: 'Resource controlled by the entity',
          userAnswer: 'Resource controlled by the entity',
          skipped: false,
          isCorrect: true,
          earnedMarks: 1,
          totalMarks: 1,
          whyExplanation: 'Target concept: Asset.',
          cardTags: ['Accounting'],
        },
      ],
    });
    setActiveTestReportId(attemptId);

    act(() => {
      root.render(createElement(TestMode, { deck }));
    });

    // Component mounts straight into 'report' phase and renders the persisted score
    const scorePct = container.querySelector('[data-testid="test-score-percentage"]');
    expect(scorePct?.textContent).toBe('100%');
    expect(container.textContent).toContain('Distinction');
    expect(container.textContent).toContain('Accounting');
  });

  it('Item 6 & 11: Scope pool counts disable 0-card scopes and Back button asks for abandon confirmation', () => {
    const deck = makeSampleDeck();
    // Starred has 0 cards in sample deck
    act(() => {
      root.render(createElement(TestMode, { deck }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    const starredScopeBtn = getByTestId('test-scope-starred') as HTMLButtonElement | null;
    expect(starredScopeBtn).not.toBeNull();
    expect(starredScopeBtn?.disabled).toBe(true);

    // Start practice test
    act(() => {
      getByTestId('test-start-button')!.click();
    });

    // Click back button -> Abandon confirmation modal appears
    const backBtn = container.querySelector('button[title="Back to Test Setup"]') as HTMLButtonElement | null;
    expect(backBtn).not.toBeNull();
    act(() => {
      backBtn!.click();
    });

    expect(container.textContent).toContain('Abandon Practice Test?');
    // Confirm abandon returns to config screen
    act(() => {
      getByTestId('test-confirm-abandon')!.click();
    });

    expect(getByTestId('test-config-screen')).not.toBeNull();
  });
});
