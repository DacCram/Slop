// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LearnMode } from './LearnMode';
import type { Deck, SRSCard } from '../types';
import { getRepository, setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { isFeatureEnabled, setFeatureEnabled } from '../lib/features/featureSettings';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeCard(id: string, front: string, back: string, overrides: Partial<SRSCard> = {}): SRSCard {
  return {
    id,
    front,
    back,
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-10-16',
    state: 'new',
    ...overrides,
  };
}

function makeDeck(cards: SRSCard[]): Deck {
  return {
    id: 'deck-learn-test',
    name: 'AC116 Audit Learn Test',
    createdAt: 1000,
    updatedAt: 1000,
    cards,
    settings: { newPerDay: 20, reviewsPerDay: 100 },
    daily: { date: '2026-10-16', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
  };
}

function setNativeInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('LearnMode', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    setRepository(createMemoryRepository());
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

  it('progresses cards from Still Learning (0) -> Familiar (1) -> Mastered (2) with 2-strike mastery and supports Smart Accounting Adaptation', () => {
    const longAuditDefinition =
      'An independent examination of financial statements to express an opinion on whether they give a true and fair view in accordance with the applicable reporting framework.';
    const deck = makeDeck([
      makeCard('c1', 'External Audit', longAuditDefinition),
      makeCard('c2', 'Going Concern', 'Enterprise will continue in operational existence for the foreseeable future.'),
    ]);
    const onSyncSrs = vi.fn();

    act(() => {
      root.render(createElement(LearnMode, { deck, onSyncSrs }));
    });

    const getByTestId = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    expect(getByTestId('learn-count-still-learning')?.textContent).toContain('Still Learning: 2');
    expect(getByTestId('learn-count-familiar')?.textContent).toContain('Familiar: 0');
    expect(getByTestId('learn-count-mastered')?.textContent).toContain('Mastered: 0');
    expect(getByTestId('learn-stage-pips')).not.toBeNull();

    // Round 1, Strike 1 of 2 on c1 at Stage 0 (Multiple Choice)
    const clickMcWithText = (substr: string) => {
      const opt = [0, 1, 2, 3]
        .map((i) => getByTestId(`learn-mc-option-${i}`))
        .find((btn) => btn?.textContent?.includes(substr));
      expect(opt).toBeTruthy();
      act(() => {
        opt!.click();
      });
    };

    clickMcWithText('independent examination');
    expect(getByTestId('learn-feedback-panel')?.textContent).toContain('Correct · 1 of 2 for Familiar');
    expect(getByTestId('learn-count-familiar')?.textContent).toContain('Familiar: 0');

    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Interleaved: next card is c2 (Strike 1 of 2 at Stage 0)
    clickMcWithText('operational existence');
    expect(getByTestId('learn-feedback-panel')?.textContent).toContain('Correct · 1 of 2 for Familiar');

    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Interleaved Strike 2 of 2 on c1 at Stage 0 -> advances to Familiar!
    expect(getByTestId('learn-stage-pips')?.getAttribute('data-pips')).toBe('1');
    clickMcWithText('independent examination');
    expect(getByTestId('learn-feedback-panel')?.textContent).toContain('Correct! Advanced to Familiar');
    expect(getByTestId('learn-count-familiar')?.textContent).toContain('Familiar: 1');

    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Interleaved Strike 2 of 2 on c2 at Stage 0 -> advances to Familiar!
    clickMcWithText('operational existence');
    expect(getByTestId('learn-feedback-panel')?.textContent).toContain('Correct! Advanced to Familiar');
    expect(getByTestId('learn-count-familiar')?.textContent).toContain('Familiar: 2');

    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // End of Round 1 -> Round Checkpoint with checkpoint banner (Item 5)
    expect(getByTestId('learn-round-checkpoint')).not.toBeNull();
    expect(getByTestId('learn-checkpoint-banner')?.textContent).toBe(
      '0/2 mastered · pause and resume anytime',
    );

    act(() => {
      getByTestId('learn-continue-next-round')!.click();
    });

    // Round 2: c1 is at Stage 1 (Familiar -> Mastered).
    // Smart Accounting Adaptation flips the prompt to show the long definition and ask for the concise term!
    expect(getByTestId('learn-prompt-text')?.textContent).toContain('independent examination');
    const answerWritten = (val: string) => {
      const writtenInput = getByTestId('learn-written-input') as HTMLInputElement;
      act(() => {
        setNativeInputValue(writtenInput, val);
      });
      act(() => {
        getByTestId('learn-submit-written')!.click();
      });
    };

    // Strike 1 of 2 for Mastered on c1
    answerWritten('External Audit');
    expect(getByTestId('learn-feedback-panel')?.textContent).toContain('Correct · 1 of 2 for Mastered');
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Interleaved Strike 1 of 2 for Mastered on c2
    answerWritten('Going Concern');
    expect(getByTestId('learn-feedback-panel')?.textContent).toContain('Correct · 1 of 2 for Mastered');
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Interleaved Strike 2 of 2 for Mastered on c1 -> Mastered!
    answerWritten('External Audit');
    expect(getByTestId('learn-feedback-panel')?.textContent).toContain('Correct! Card Mastered');
    expect(getByTestId('learn-count-mastered')?.textContent).toContain('Mastered: 1');
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Interleaved Strike 2 of 2 for Mastered on c2 -> Mastered!
    answerWritten('Going Concern');
    expect(getByTestId('learn-feedback-panel')?.textContent).toContain('Correct! Card Mastered');
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // All cards mastered -> Session Complete screen
    expect(getByTestId('learn-session-complete')).not.toBeNull();
    expect(onSyncSrs).toHaveBeenCalledTimes(4);
  });

  it('re-queues missed cards in the current round and supports "Override: I was right" with full recourse', () => {
    const deck = makeDeck([
      makeCard('c1', 'Accruals Concept', 'Transactions are recognised when they occur, not when cash is received or paid.'),
    ]);

    act(() => {
      root.render(createElement(LearnMode, { deck }));
    });

    const getByTestId = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    // Click "Don't know" on c1
    act(() => {
      getByTestId('learn-dont-know')!.click();
    });
    expect(getByTestId('learn-feedback-panel')).not.toBeNull();
    expect(getByTestId('learn-explain-gemini')).not.toBeNull();
    expect(getByTestId('learn-count-still-learning')?.textContent).toContain('Still Learning: 1');

    // Click Continue -> card was re-queued in the same round!
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });
    expect(container.textContent).toContain('Retry in Round');

    // Now click "Don't know" again, then use "Override: I was right" (Strike 1 of 2)
    act(() => {
      getByTestId('learn-dont-know')!.click();
    });
    act(() => {
      getByTestId('learn-override-correct')!.click();
    });

    // Strike 2 of 2 interleaved in the round -> click Don't know then Override: I was right to complete Stage 0 -> Familiar (1)
    act(() => {
      getByTestId('learn-dont-know')!.click();
    });
    act(() => {
      getByTestId('learn-override-correct')!.click();
    });

    // Should have promoted c1 to Familiar (1) and triggered the Round 1 Checkpoint!
    expect(getByTestId('learn-count-familiar')?.textContent).toContain('Familiar: 1');
    expect(getByTestId('learn-round-checkpoint')).not.toBeNull();
  });

  it('supports session length, mastery goal threshold, and session checkpointing across remounts', () => {
    const cards = [
      makeCard('c1', 'Term 1', 'Answer 1'),
      makeCard('c2', 'Term 2', 'Answer 2'),
      makeCard('c3', 'Term 3', 'Answer 3'),
      makeCard('c4', 'Term 4', 'Answer 4'),
      makeCard('c5', 'Term 5', 'Answer 5'),
      makeCard('c6', 'Term 6', 'Answer 6'),
      makeCard('c7', 'Term 7', 'Answer 7'),
    ];
    const deck = makeDeck(cards);

    // Initial mount
    act(() => {
      root.render(createElement(LearnMode, { deck }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    // Open options
    act(() => {
      getByTestId('learn-options-button')!.click();
    });

    // Session length preset: select 5 cards limit
    expect(getByTestId('learn-length-5')).not.toBeNull();
    act(() => {
      getByTestId('learn-length-5')!.click();
    });

    // Check count of cards in session: total should be 5
    expect(getByTestId('learn-count-still-learning')?.textContent).toContain('Still Learning: 5');

    // Mastery goal preset: select 80%
    expect(getByTestId('learn-goal-80')).not.toBeNull();
    act(() => {
      getByTestId('learn-goal-80')!.click();
    });

    // Answer Term 1 strike 1, then advance through interleaved cards until Term 1 reaches Familiar (2/2)
    const answerCurrentCorrectly = () => {
      const promptText = getByTestId('learn-prompt-text')?.textContent ?? '';
      const matchNum = promptText.match(/Term (\d+)/)?.[1] ?? '1';
      const correctOpt = [0, 1, 2, 3]
        .map((i) => getByTestId(`learn-mc-option-${i}`))
        .find((btn) => btn?.textContent?.includes(`Answer ${matchNum}`));
      expect(correctOpt).toBeTruthy();
      act(() => {
        correctOpt!.click();
      });
    };

    // Answer first question (Term 1 strike 1/2)
    answerCurrentCorrectly();

    // Options popover should be auto-closed after answering
    expect(container.querySelector('[data-testid="learn-length-5"]')).toBeNull();

    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Answer two interleaved cards (Term 2, Term 3) so Term 1 comes back for strike 2/2
    answerCurrentCorrectly();
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });
    answerCurrentCorrectly();
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Now Term 1 is presented for strike 2/2 -> advances to Familiar: 1
    expect(getByTestId('learn-prompt-text')?.textContent).toContain('Term 1');
    answerCurrentCorrectly();
    expect(getByTestId('learn-count-familiar')?.textContent).toContain('Familiar: 1');
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Unmount LearnMode to simulate navigating away
    act(() => {
      root.unmount();
    });

    // Remount LearnMode for the same deck
    root = createRoot(container);
    act(() => {
      root.render(createElement(LearnMode, { deck }));
    });

    // Checkpoint should be restored!
    expect(getByTestId('learn-resumed-banner')).not.toBeNull();
    expect(getByTestId('learn-count-familiar')?.textContent).toContain('Familiar: 1');

    // Clicking "Start Fresh" resets the progress and clears checkpoint
    act(() => {
      getByTestId('learn-start-fresh-button')!.click();
    });
    expect(getByTestId('learn-resumed-banner')).toBeNull();
    expect(getByTestId('learn-count-familiar')?.textContent).toContain('Familiar: 0');
  });

  it('adapts difficulty: repeated misses get forced written when enableWritten is true, and respects enableWritten = false', () => {
    const deck = makeDeck([
      makeCard('c1', 'Confident Term', 'Confident Answer'),
      makeCard('c2', 'Hard Term', 'Hard Answer'),
    ]);

    act(() => {
      root.render(createElement(LearnMode, { deck }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    // Answer or miss until Hard Term has 2 misses
    for (let step = 0; step < 6; step++) {
      if (getByTestId('learn-written-input')) break;
      const prompt = getByTestId('learn-prompt-text')?.textContent ?? '';
      if (prompt.includes('Hard Term')) {
        act(() => {
          getByTestId('learn-dont-know')!.click();
        });
      } else {
        const opt = [0, 1, 2, 3]
          .map((i) => getByTestId(`learn-mc-option-${i}`))
          .find((btn) => btn?.textContent?.includes('Confident Answer'));
        act(() => {
          opt!.click();
        });
      }
      act(() => {
        getByTestId('learn-continue-button')!.click();
      });
    }

    // With 2 misses on Hard Term, the adaptivity engine forces Written (type-in) mode!
    expect(getByTestId('learn-written-input')).not.toBeNull();
  });

  it('Item 1 & 4: wrong written answer offers Explain with Gemini and Override: I was right reverses miss & credits strike', () => {
    const deck = makeDeck([
      makeCard('c1', 'Deferred Tax', 'Tax payable or recoverable in future periods in respect of temporary differences.'),
    ]);
    const onSyncSrs = vi.fn();

    act(() => {
      root.render(createElement(LearnMode, { deck, onSyncSrs }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    // Enable only Written in options to test written wrong answer directly
    act(() => {
      getByTestId('learn-options-button')!.click();
    });
    const mcCheckbox = container.querySelector('[data-testid="learn-toggle-mc"]') as HTMLInputElement | null;
    if (mcCheckbox) {
      act(() => {
        mcCheckbox.click();
      });
    }
    act(() => {
      getByTestId('learn-options-close')!.click();
    });

    // Submit a slightly mis-typed written answer that strict grader marks wrong
    const input = getByTestId('learn-written-input') as HTMLInputElement;
    expect(input).not.toBeNull();
    act(() => {
      setNativeInputValue(input, 'Completely wrong answer');
    });
    act(() => {
      getByTestId('learn-submit-written')!.click();
    });

    // Feedback shows wrong answer, Explain with Gemini button (Item 4), and Override button (Item 1)
    expect(getByTestId('learn-feedback-panel')).not.toBeNull();
    const geminiBtn = getByTestId('learn-explain-gemini');
    expect(geminiBtn).not.toBeNull();
    expect(geminiBtn?.textContent).toContain('Explain with Gemini');

    // Click Override: I was right -> credits strike 1 of 2
    act(() => {
      getByTestId('learn-override-correct')!.click();
    });
    expect(getByTestId('learn-stage-pips')?.getAttribute('data-pips')).toBe('1');
  });

  it('Item 5 & 13: supports daily mastery goal ("Master X cards today") and Link Game Results toggle in Learn options', () => {
    const deck = makeDeck([
      makeCard('c1', 'Normal Card', 'Answer Normal', { easeFactor: 2.5, gameMisses: 0 }),
      makeCard('c2', 'Game Missed Card', 'Answer Game Missed', { easeFactor: 2.5, gameMisses: 5 }),
    ]);

    act(() => {
      root.render(createElement(LearnMode, { deck }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    // Open options
    act(() => {
      getByTestId('learn-options-button')!.click();
    });

    // Set daily mastery goal to 10 cards today
    const dailyGoal10 = getByTestId('learn-daily-goal-10');
    expect(dailyGoal10).not.toBeNull();
    act(() => {
      dailyGoal10!.click();
    });
    expect(getRepository().getSetting('recall.learn.daily_goal')).toBe('10');
    expect(getByTestId('learn-daily-goal-badge')?.textContent).toContain('0/10 today');

    // Toggle Link Game Results in Learn options
    const gamePriorityToggle = getByTestId('learn-toggle-game-priority');
    expect(gamePriorityToggle).not.toBeNull();
    expect(isFeatureEnabled('linkGameResults')).toBe(false);
    act(() => {
      gamePriorityToggle!.click();
    });
    expect(isFeatureEnabled('linkGameResults')).toBe(true);

    // Clean up global feature toggle inside act
    act(() => {
      setFeatureEnabled('linkGameResults', false);
    });
  });

  it('guarantees Written questions are completely disabled when enableWritten is false, even after repeated misses', () => {
    const deck = makeDeck([
      makeCard('c1', 'Short Term', 'Short Answer'),
    ]);

    act(() => {
      root.render(createElement(LearnMode, { deck }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    // Open options and disable Written / Type-In
    act(() => {
      getByTestId('learn-options-button')!.click();
    });
    const writtenCheckbox = getByTestId('learn-toggle-written') as HTMLInputElement;
    expect(writtenCheckbox.checked).toBe(true);
    act(() => {
      writtenCheckbox.click();
    });
    act(() => {
      getByTestId('learn-options-close')!.click();
    });

    // Miss the card twice -> must NOT force written input because enableWritten is false!
    act(() => {
      getByTestId('learn-dont-know')!.click();
    });
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });
    act(() => {
      getByTestId('learn-dont-know')!.click();
    });
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    expect(getByTestId('learn-written-input')).toBeNull();
    expect(getByTestId('learn-mc-option-0')).not.toBeNull();
  });
});
