// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { FlashcardMode } from './FlashcardMode';
import type { Deck, SRSCard } from '../types';
import { setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { StoreProvider } from '../store/StoreContext';
import { ToastProvider } from '../store/ToastContext';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeMockDeck(cardCount = 50): Deck {
  const cards: SRSCard[] = Array.from({ length: cardCount }, (_, i) => ({
    id: `card-${i + 1}`,
    front: i === 24 ? 'What is the accruals concept?' : `Term ${i + 1}`,
    back: i === 24 ? 'Revenues and expenses matched in period' : `Definition ${i + 1}`,
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-10-30',
    state: 'new',
  }));

  return {
    id: 'deck-1',
    name: 'Accounting Fundamentals',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    settings: {
      newPerDay: 20,
      reviewsPerDay: 50,
    },
    daily: { date: '2026-10-30', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards,
  };
}

describe('FlashcardMode Search Navigation & Session Limit Invariants', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    setRepository(
      createMemoryRepository({
        version: 1,
        decks: [],
        folders: [],
        stats: { days: {} },
      }),
    );
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('displays card searched by id even when sessionLimit is 20 and card is at index 25', () => {
    const deck = makeMockDeck(50);
    const accrualsCardId = 'card-25'; // Card 25 is beyond a 20-card session limit

    act(() => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(
            ToastProvider,
            null,
            createElement(FlashcardMode, {
              deck,
              sessionLimit: 20,
              initialCardId: accrualsCardId,
              focusNonce: 1,
            }),
          ),
        ),
      );
    });

    // It MUST NOT show the completion screen ("Nice work! You went through all 20 cards.")
    expect(container.textContent).not.toContain('Nice work! You went through all 20 cards');

    // It MUST display the targeted card
    expect(container.textContent).toContain('What is the accruals concept?');
  });

  it('displays card even if hidden when targeted via initialCardId', () => {
    const deck = makeMockDeck(50);
    // Hide card 25
    deck.cards[24].hidden = true;

    act(() => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(
            ToastProvider,
            null,
            createElement(FlashcardMode, {
              deck,
              sessionLimit: 20,
              initialCardId: 'card-25',
              focusNonce: 1,
            }),
          ),
        ),
      );
    });

    expect(container.textContent).not.toContain('Nice work!');
    expect(container.textContent).toContain('What is the accruals concept?');
  });

  it('allows restarting without getting re-trapped on the completion screen', () => {
    const deck = makeMockDeck(5);

    act(() => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(
            ToastProvider,
            null,
            createElement(FlashcardMode, {
              deck,
            }),
          ),
        ),
      );
    });

    // Initially displays card 1
    expect(container.textContent).toContain('Term 1');

    act(() => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(
            ToastProvider,
            null,
            createElement(FlashcardMode, {
              deck,
              initialCardId: 'card-5',
              focusNonce: 1,
            }),
          ),
        ),
      );
    });

    expect(container.textContent).toContain('Term 5');
  });

  it('provides a "Study all X cards" button on completion screen when session was limited', () => {
    const deck = makeMockDeck(50);
    const onResetLimits = vi.fn();

    act(() => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(
            ToastProvider,
            null,
            createElement(FlashcardMode, {
              deck,
              sessionLimit: 2, // 2-card limit so completion screen shows immediately after 2 cards
              onResetLimits,
            }),
          ),
        ),
      );
    });

    // Advance 2 cards to finish
    // Card 1
    expect(container.textContent).toContain('Term 1');

    // Advance forward by keyboard ArrowRight
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    // Card 2
    expect(container.textContent).toContain('Term 2');

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });

    // Completion screen shows "Nice work! You went through all 2 cards."
    expect(container.textContent).toContain('Nice work! You went through all 2 cards.');

    // Button to study all 50 cards should be visible
    expect(container.textContent).toContain('Study all 50 cards');

    // Click "Study all 50 cards"
    const studyAllBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Study all 50 cards'),
    );
    expect(studyAllBtn).toBeDefined();

    act(() => {
      studyAllBtn?.click();
    });

    expect(onResetLimits).toHaveBeenCalled();
    // Exits completion screen and shows Term 1 with all 50 cards unlocked
    expect(container.textContent).toContain('Term 1');
  });
});
