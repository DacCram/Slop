// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { FlashcardMode } from '../../src/modes/FlashcardMode';
import { DeckSettingsModal } from '../../src/components/DeckSettingsModal';
import type { Deck, SRSCard } from '../../src/types';
import { StoreProvider } from '../../src/store/StoreContext';
import { ToastProvider } from '../../src/store/ToastContext';
import { createMemoryRepository } from '../../src/lib/repo/memoryRepository';
import { setRepository } from '../../src/lib/repo';
import { getCasualHiddenCardIds, saveCasualHiddenCardIds } from '../../src/lib/casualMode';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeSampleDeck(): Deck {
  const cards: SRSCard[] = [
    {
      id: 'c1',
      front: 'Front 1',
      back: 'Back 1',
      reps: 2,
      interval: 5,
      easeFactor: 2.5,
      dueDate: '2026-11-10',
      state: 'review',
      createdAt: Date.now() - 100000,
    },
    {
      id: 'c2',
      front: 'Front 2',
      back: 'Back 2',
      reps: 1,
      interval: 1,
      easeFactor: 2.5,
      dueDate: '2026-11-06',
      state: 'learning',
      createdAt: Date.now() - 50000,
    },
    {
      id: 'c3',
      front: 'Front 3',
      back: 'Back 3',
      reps: 0,
      interval: 0,
      easeFactor: 2.5,
      dueDate: '2026-11-05',
      state: 'new',
      createdAt: Date.now() - 10000,
    },
  ];

  return {
    id: 'deck-casual-test',
    name: 'Casual Test Deck',
    cards,
    settings: { newPerDay: 10, reviewsPerDay: 20 },
    daily: { date: '2026-11-05', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    createdAt: Date.now() - 200000,
    updatedAt: Date.now(),
  };
}

describe('Casual Mode Know Hide & Reset Guarantees', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    localStorage.clear();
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
    document.body.innerHTML = '';
  });

  it('marking a card as Know hides it from casual mode in perpetuity', async () => {
    const deck = makeSampleDeck();

    await act(async () => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(
            ToastProvider,
            null,
            createElement(FlashcardMode, { deck }),
          ),
        ),
      );
    });

    // Flip card via Space hotkey to reveal self-grading buttons
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    });

    const knowBtn = document.querySelector('[data-testid="casual-know-btn"]') as HTMLButtonElement;
    expect(knowBtn).not.toBeNull();

    // Mark card c1 as Know
    await act(async () => {
      knowBtn.click();
    });

    // Verify c1 is persisted as casual-hidden in perpetuity
    const hiddenIds = getCasualHiddenCardIds('deck-casual-test');
    expect(hiddenIds.has('c1')).toBe(true);

    // Verify c1 is hidden from the wheel (now on c2, 2 cards remaining in casual wheel)
    const seenCounter = document.querySelector('[data-testid="casual-seen-counter"]');
    expect(seenCounter?.textContent).toContain('of 2');
  });

  it('Unhide toggle chip reveals hidden cards and toggles back', async () => {
    // Pre-populate c1 as casual-hidden
    saveCasualHiddenCardIds('deck-casual-test', ['c1']);

    const deck = makeSampleDeck();

    await act(async () => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(
            ToastProvider,
            null,
            createElement(FlashcardMode, { deck }),
          ),
        ),
      );
    });

    // When hidden: 2 cards in wheel
    let seenCounter = document.querySelector('[data-testid="casual-seen-counter"]');
    expect(seenCounter?.textContent).toContain('of 2');

    // Find the Unhide toggle chip
    const unhideChip = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Unhide'),
    );
    expect(unhideChip).toBeDefined();

    // Toggle Unhide ON
    await act(async () => {
      unhideChip?.click();
    });

    // Wheel now shows all 3 cards
    seenCounter = document.querySelector('[data-testid="casual-seen-counter"]');
    expect(seenCounter?.textContent).toContain('of 3');

    // Toggle Unhide OFF
    await act(async () => {
      unhideChip?.click();
    });

    // Wheel reverts to hiding c1 (2 cards)
    seenCounter = document.querySelector('[data-testid="casual-seen-counter"]');
    expect(seenCounter?.textContent).toContain('of 2');
  });

  it('DeckSettingsModal provides a separate Reset Casual mode button that clears hidden cards', async () => {
    // Pre-populate c1 and c2 as casual-hidden
    saveCasualHiddenCardIds('deck-casual-test', ['c1', 'c2']);
    expect(getCasualHiddenCardIds('deck-casual-test').size).toBe(2);

    const deck = makeSampleDeck();

    await act(async () => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(
            ToastProvider,
            null,
            createElement(DeckSettingsModal, {
              open: true,
              deck,
              onClose: () => {},
            }),
          ),
        ),
      );
    });

    // Modal renders in portal into document.body
    const resetCasualBtn = document.querySelector('[data-testid="deck-reset-casual-btn"]') as HTMLButtonElement;
    expect(resetCasualBtn).not.toBeNull();

    await act(async () => {
      resetCasualBtn.click();
    });

    // Confirm button appears
    const confirmBtn = document.querySelector('[data-testid="deck-confirm-danger-btn"]') as HTMLButtonElement;
    expect(confirmBtn).not.toBeNull();
    expect(confirmBtn.textContent).toBe('Reset Casual mode');

    await act(async () => {
      confirmBtn.click();
    });

    // Verify casual hidden cards are cleared in storage
    expect(getCasualHiddenCardIds('deck-casual-test').size).toBe(0);

    // Verify SRS state was NOT wiped (cards still retain reps and interval)
    expect(deck.cards[0].reps).toBe(2);
    expect(deck.cards[0].interval).toBe(5);
  });
});
