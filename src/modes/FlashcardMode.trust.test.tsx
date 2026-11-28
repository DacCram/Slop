// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { act } from 'react';
import { FlashcardMode } from './FlashcardMode';
import type { Deck, SRSCard } from '../types';
import { StoreProvider } from '../store/StoreContext';
import { ToastProvider } from '../store/ToastContext';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { setRepository, writeSetting } from '../lib/repo';
import { shouldYieldWheelToScrollableAncestor } from '../lib/util';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeSampleDeck(): Deck {
  const cards: SRSCard[] = [
    {
      id: 'c1',
      front: 'Front 1',
      back: 'Back 1',
      reps: 0,
      interval: 0,
      easeFactor: 2.5,
      dueDate: '2026-10-15',
      state: 'new',
      createdAt: Date.now() - 100000,
      starred: true,
    },
    {
      id: 'c2',
      front: 'Front 2',
      back: 'Back 2',
      reps: 0,
      interval: 0,
      easeFactor: 2.5,
      dueDate: '2026-10-15',
      state: 'new',
      createdAt: Date.now() - 50000,
    },
  ];

  return {
    id: 'd1',
    name: 'Sample Deck',
    cards,
    settings: { newPerDay: 10, reviewsPerDay: 20 },
    daily: { date: '2026-10-15', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    createdAt: Date.now() - 200000,
    updatedAt: Date.now(),
  };
}

describe('FlashcardMode Trust & Casual Study Guarantees (Section 4)', () => {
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
    localStorage.clear();
  });

  it('Item 1: Renders clean Casual Flashcard study view without banner clutter', () => {
    const deck = makeSampleDeck();

    act(() => {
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

    expect(container.textContent).not.toContain('Relaxed preview');
    expect(container.textContent).not.toContain('Want spaced repetition?');
  });

  it('Item 2 & 4: Shows seen/remaining counter and optional self-grading buttons on flipped card without touching SRS', () => {
    const deck = makeSampleDeck();

    act(() => {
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

    const seenCounter = container.querySelector('[data-testid="casual-seen-counter"]');
    expect(seenCounter?.textContent).toContain('Seen: 1 of 2 · 1 remaining');

    // Self grading stats show initial 0
    const stats = container.querySelector('[data-testid="casual-self-grading-stats"]');
    expect(stats?.textContent).toContain('Known: 0');
    expect(stats?.textContent).toContain('Review again: 0');

    // Before flip: self-grading buttons are hidden; keyboard 1-4 still work immediately
    expect(container.querySelector('[data-testid="casual-know-btn"]')).toBeNull();
    expect(container.querySelector('[data-testid="casual-review-again-btn"]')).toBeNull();

    // Flip card 1 using Space keydown
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    });

    const reviewAgainBtn = container.querySelector('[data-testid="casual-review-again-btn"]') as HTMLElement | null;
    const knowBtn = container.querySelector('[data-testid="casual-know-btn"]') as HTMLElement | null;
    expect(reviewAgainBtn).not.toBeNull();
    expect(knowBtn).not.toBeNull();

    act(() => {
      reviewAgainBtn!.click();
    });

    // Now on card 2: Review again count is 1
    const updatedStats = container.querySelector('[data-testid="casual-self-grading-stats"]');
    expect(updatedStats?.textContent).toContain('Review again: 1');

    // Rate card 2 via hotkey 4 without flipping first
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '4' }));
    });

    // Reached finished screen: offers review missed cards button
    const reviewMissedBtn = container.querySelector('[data-testid="flashcard-review-missed"]');
    expect(reviewMissedBtn).not.toBeNull();
    expect(reviewMissedBtn?.textContent).toContain('Study 1 marked for review');
  });

  it('Item 5: Endless mode wrap-around allows Previous button at card 0 to wrap seamlessly to end', () => {
    writeSetting('recall.casual.endless', 'true');
    const deck = makeSampleDeck();

    act(() => {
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

    const prevBtn = container.querySelector('button[aria-label="Previous card"]') as HTMLButtonElement | null;
    expect(prevBtn).not.toBeNull();
    // With endless on, prev button is NOT disabled at index 0
    expect(prevBtn?.disabled).toBe(false);

    // Clicking prev button wraps to card 2 (index 1 of 2)
    act(() => {
      prevBtn!.click();
    });

    const sliderPos = container.querySelector('[data-testid="flashcard-slider-position"]');
    expect(sliderPos?.textContent).toBe('2 / 2');
  });

  it('Item 6: Active carousel card uses absolute inset-0 positioning so rapid AnimatePresence transitions never squish card width, and single scroll gestures advance strictly 1 card at a time', () => {
    const baseDeck = makeSampleDeck();
    const deck: Deck = {
      ...baseDeck,
      cards: Array.from({ length: 6 }, (_, idx) => ({
        ...baseDeck.cards[0],
        id: `c${idx + 1}`,
        front: `Front ${idx + 1}`,
        back: `Back ${idx + 1}`,
      })),
    };

    act(() => {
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

    const swipeableCard = container.querySelector('[data-swipeable-card="true"]') as HTMLElement | null;
    expect(swipeableCard).not.toBeNull();
    expect(swipeableCard?.className).toContain('absolute');
    expect(swipeableCard?.className).toContain('inset-0');

    const rootEl = container.firstElementChild as HTMLElement;
    const sliderPos = () => container.querySelector('[data-testid="flashcard-slider-position"]')?.textContent;
    expect(sliderPos()).toBe('1 / 6');

    // Burst of smooth-scroll wheel events from a single gesture (< WHEEL_LOCK_MS) advances strictly 1 card
    act(() => {
      rootEl.dispatchEvent(new WheelEvent('wheel', { deltaY: 160, bubbles: true }));
      rootEl.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true }));
      rootEl.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true }));
    });
    expect(sliderPos()).toBe('2 / 6');

    // Scrolling in the opposite direction immediately steps back 1 card
    act(() => {
      rootEl.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true }));
    });
    expect(sliderPos()).toBe('1 / 6');

    // Scrolling while hovering on top of the active flashcard flips it instead of changing cards
    const cardTarget = container.querySelector('[data-swipeable-card="true"]') as HTMLElement;
    expect(container.textContent).toContain('Front 1');
    act(() => {
      cardTarget.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true }));
    });
    expect(sliderPos()).toBe('1 / 6');
    expect(container.textContent).toContain('Back 1');
  });

  it('Item 7: Yields wheel scroll when target is inside a vertically scrollable card body so scrolling content never flips or skips cards', () => {
    const outer = document.createElement('div');
    const scrollableBody = document.createElement('div');
    scrollableBody.style.overflowY = 'auto';
    Object.defineProperty(scrollableBody, 'scrollHeight', { value: 600, configurable: true });
    Object.defineProperty(scrollableBody, 'clientHeight', { value: 240, configurable: true });
    const innerText = document.createElement('p');
    scrollableBody.appendChild(innerText);
    outer.appendChild(scrollableBody);
    document.body.appendChild(outer);

    try {
      // Vertical scroll inside overflowing card body yields to normal scrolling
      expect(shouldYieldWheelToScrollableAncestor(innerText, 0, 100, outer)).toBe(true);
      // Non-overflowing container does not yield
      Object.defineProperty(scrollableBody, 'scrollHeight', { value: 240, configurable: true });
      expect(shouldYieldWheelToScrollableAncestor(innerText, 0, 100, outer)).toBe(false);
    } finally {
      outer.remove();
    }
  });

  it('Item 8: Clicking Review again count opens only the cards marked for additional review, and clicking again restores full deck', () => {
    const baseDeck = makeSampleDeck();
    const deck: Deck = {
      ...baseDeck,
      cards: [
        ...baseDeck.cards,
        {
          ...baseDeck.cards[0],
          id: 'c3',
          front: 'Front 3',
          back: 'Back 3',
        },
      ],
    };

    act(() => {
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

    // Flip and mark Card 1 as Review again
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    });
    const reviewAgainBtn = container.querySelector('[data-testid="casual-review-again-btn"]') as HTMLButtonElement;
    act(() => {
      reviewAgainBtn.click();
    });

    // Now on Card 2 of 3; slider should show 2 / 3
    expect(container.querySelector('[data-testid="flashcard-slider-position"]')?.textContent).toBe('2 / 3');

    // Click the "Review again: 1" interactive counter pill
    const reviewAgainFilterBtn = container.querySelector('[data-testid="casual-review-again-filter-btn"]') as HTMLButtonElement;
    expect(reviewAgainFilterBtn.disabled).toBe(false);
    act(() => {
      reviewAgainFilterBtn.click();
    });

    // Now viewing only the 1 card marked for review (1 / 1)
    expect(container.querySelector('[data-testid="flashcard-slider-position"]')?.textContent).toBe('1 / 1');
    expect(container.textContent).toContain('Front 1');

    // Click again to restore all cards
    act(() => {
      reviewAgainFilterBtn.click();
    });
    expect(container.querySelector('[data-testid="flashcard-slider-position"]')?.textContent).toBe('1 / 3');
  });

  it('Item 9: Undo button restores the previous card and clears its Know / Review again state', () => {
    const deck = makeSampleDeck();

    act(() => {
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

    const undoBtn = container.querySelector('[data-testid="casual-undo-btn"]') as HTMLButtonElement;
    expect(undoBtn.disabled).toBe(true);

    // Flip and mark Card 1 as Know (which hides it and leaves 1 / 1)
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    });
    const knowBtn = container.querySelector('[data-testid="casual-know-btn"]') as HTMLButtonElement;
    act(() => {
      knowBtn.click();
    });

    expect(container.querySelector('[data-testid="flashcard-slider-position"]')?.textContent).toBe('1 / 1');
    expect(container.textContent).toContain('Front 2');
    expect(undoBtn.disabled).toBe(false);

    // Click Undo: restores Card 1, un-hides it, and resets Known count to 0
    act(() => {
      undoBtn.click();
    });

    expect(container.querySelector('[data-testid="flashcard-slider-position"]')?.textContent).toBe('1 / 2');
    expect(container.textContent).toContain('Front 1');
    expect(container.querySelector('[data-testid="casual-known-filter-btn"]')?.textContent).toContain('0');
    expect(undoBtn.disabled).toBe(true);

    // Pressing '3' should NOT mark as Know / hide the card
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '3' }));
    });
    expect(container.querySelector('[data-testid="flashcard-slider-position"]')?.textContent).toBe('1 / 2');
    expect(container.querySelector('[data-testid="casual-known-filter-btn"]')?.textContent).toContain('0');

    // Flip and mark Card 1 as Know again: shrinks total from 2 to 1; Seen counter must reflect active view (1 of 1, 0 remaining), never exceeding total
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    });
    const knowBtn2 = container.querySelector('[data-testid="casual-know-btn"]') as HTMLButtonElement;
    act(() => {
      knowBtn2.click();
    });
    const seenCounter = container.querySelector('[data-testid="casual-seen-counter"]')?.textContent;
    expect(seenCounter).toContain('Seen: 1 of 1 · 0 remaining');
  });
});
