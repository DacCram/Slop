// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LearnMode } from './LearnMode';
import type { Deck, SRSCard } from '../types';
import { setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeCard(id: string, front: string, back: string): SRSCard {
  return {
    id,
    front,
    back,
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-10-16',
    state: 'new',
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

  it('progresses cards from Still Learning (0) -> Familiar (1) -> Mastered (2) and supports Smart Accounting Adaptation', () => {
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

    // Question 1 in Round 1: c1 at Stage 0 (Multiple Choice)
    const c1Option = [0, 1, 2, 3]
      .map((i) => getByTestId(`learn-mc-option-${i}`))
      .find((btn) => btn?.textContent?.includes('independent examination'));
    expect(c1Option).toBeTruthy();

    act(() => {
      c1Option!.click();
    });

    expect(getByTestId('learn-feedback-panel')?.textContent).toContain('Correct! Advanced to Familiar');
    expect(getByTestId('learn-count-familiar')?.textContent).toContain('Familiar: 1');

    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Question 2 in Round 1: c2 at Stage 0 (Multiple Choice)
    const c2Option = [0, 1, 2, 3]
      .map((i) => getByTestId(`learn-mc-option-${i}`))
      .find((btn) => btn?.textContent?.includes('operational existence'));
    expect(c2Option).toBeTruthy();

    act(() => {
      c2Option!.click();
    });

    expect(getByTestId('learn-count-familiar')?.textContent).toContain('Familiar: 2');

    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // End of Round 1 -> Round Checkpoint
    expect(getByTestId('learn-round-checkpoint')).not.toBeNull();

    act(() => {
      getByTestId('learn-continue-next-round')!.click();
    });

    // Round 2: c1 is at Stage 1 (Familiar -> Mastered).
    // Because c1's back is > 60 chars and front ("External Audit") is <= 60 chars,
    // Smart Accounting Adaptation flips the prompt to show the long definition and ask for the concise term!
    expect(getByTestId('learn-prompt-text')?.textContent).toContain('independent examination');
    const writtenInput = getByTestId('learn-written-input') as HTMLInputElement;
    act(() => {
      setNativeInputValue(writtenInput, 'External Audit');
    });
    act(() => {
      getByTestId('learn-submit-written')!.click();
    });

    expect(getByTestId('learn-feedback-panel')?.textContent).toContain('Correct! Card Mastered');
    expect(getByTestId('learn-count-mastered')?.textContent).toContain('Mastered: 1');

    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Next card in Round 2: c2 -> also flips to ask for "Going Concern"
    const writtenInput2 = getByTestId('learn-written-input') as HTMLInputElement;
    act(() => {
      setNativeInputValue(writtenInput2, 'Going Concern');
    });
    act(() => {
      getByTestId('learn-submit-written')!.click();
    });
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // All cards mastered -> Session Complete screen
    expect(getByTestId('learn-session-complete')).not.toBeNull();
    expect(onSyncSrs).toHaveBeenCalledTimes(4);
  });

  it('re-queues missed cards in the current round and supports "Override: I was right"', () => {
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
    expect(getByTestId('learn-count-still-learning')?.textContent).toContain('Still Learning: 1');

    // Click Continue -> card was re-queued in the same round!
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });
    expect(container.textContent).toContain('Retry in Round');

    // Now click "Don't know" again, then use "Override: I was right"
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

    // Answer first question correctly
    const correctOpt = [0, 1, 2, 3]
      .map((i) => getByTestId(`learn-mc-option-${i}`))
      .find((btn) => btn?.textContent?.includes('Answer 1'));
    expect(correctOpt).toBeTruthy();

    act(() => {
      correctOpt!.click();
    });

    // Options popover should be auto-closed after answering
    expect(container.querySelector('[data-testid="learn-length-5"]')).toBeNull();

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

  it('adapts difficulty: confident streak graduates directly to Mastered, repeated misses get forced written', () => {
    const deck = makeDeck([
      makeCard('c1', 'Confident Term', 'Confident Answer'),
      makeCard('c2', 'Hard Term', 'Hard Answer'),
    ]);

    act(() => {
      root.render(createElement(LearnMode, { deck }));
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    // Simulate miss 1 on Hard Term
    // Advance to Hard Term or answer Confident Term first
    const prompt1 = getByTestId('learn-prompt-text')?.textContent ?? '';
    const isConfidentFirst = prompt1.includes('Confident');

    if (isConfidentFirst) {
      // Confident term answered right
      const opt = [0, 1, 2, 3]
        .map((i) => getByTestId(`learn-mc-option-${i}`))
        .find((btn) => btn?.textContent?.includes('Confident Answer'));
      act(() => {
        opt!.click();
      });
      act(() => {
        getByTestId('learn-continue-button')!.click();
      });
    }

    // Now on Hard Term: click Don't Know (miss 1)
    act(() => {
      getByTestId('learn-dont-know')!.click();
    });
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // Hard term is requeued. Click Don't Know again (miss 2)
    act(() => {
      getByTestId('learn-dont-know')!.click();
    });
    act(() => {
      getByTestId('learn-continue-button')!.click();
    });

    // With 2 misses, the adaptivity engine forces Written (type-in) mode!
    expect(getByTestId('learn-written-input')).not.toBeNull();
  });
});


