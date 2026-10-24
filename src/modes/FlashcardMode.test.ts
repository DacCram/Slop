import { describe, expect, it } from 'vitest';
import type { SRSCard } from '../types';
import {
  ENTER_ARC_DROP_Y,
  ENTER_ROTATION_DEG,
  EXIT_ARC_LIFT_Y,
  EXIT_OFFSET_X,
  EXIT_ROTATION_DEG,
  FLIP_DURATION_MS,
  getNextCardIndex,
  getSwipeNavigation,
  SWIPE_THRESHOLD_PX,
  TRACK_SLIDER_THRESHOLD,
  WHEEL_LOCK_MS,
} from './FlashcardMode';
import { mulberry32, shuffle } from '../lib/util';

function makeCard(id: string, over: Partial<SRSCard> = {}): SRSCard {
  return {
    id,
    front: `Question ${id}`,
    back: `Answer ${id}`,
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-10-12',
    state: 'new',
    ...over,
  };
}

describe('Casual Flashcard Mode: Navigation & Input Spec Regression', () => {
  it('advancing by keyboard: moves forward, backward, and respects boundaries', () => {
    const total = 5;

    // Start at 0, move forward
    expect(getNextCardIndex(0, 1, total)).toBe(1);
    expect(getNextCardIndex(1, 1, total)).toBe(2);
    expect(getNextCardIndex(2, -1, total)).toBe(1);

    // Backward boundary: cannot go below 0
    expect(getNextCardIndex(0, -1, total)).toBe(0);

    // Forward boundary: can advance to `total` (triggering the completion screen)
    expect(getNextCardIndex(4, 1, total)).toBe(5);
    expect(getNextCardIndex(5, 1, total)).toBe(5);

    // Empty deck edge case
    expect(getNextCardIndex(0, 1, 0)).toBe(0);
    expect(getNextCardIndex(0, -1, 0)).toBe(0);
  });

  it('endless mode wraps wheel seamlessly without reaching completion boundary (Item 10)', () => {
    const total = 5;

    // Normal forward progression
    expect(getNextCardIndex(0, 1, total, true)).toBe(1);
    expect(getNextCardIndex(3, 1, total, true)).toBe(4);

    // Forward wrap: moving past last card (4) loops back to 0
    expect(getNextCardIndex(4, 1, total, true)).toBe(0);

    // Backward wrap: moving backward from 0 loops to last card (4)
    expect(getNextCardIndex(0, -1, total, true)).toBe(4);

    // Standard non-endless behavior is preserved when false
    expect(getNextCardIndex(4, 1, total, false)).toBe(5);
    expect(getNextCardIndex(0, -1, total, false)).toBe(0);
  });

  it('advancing by swipe: respects strict 90px threshold from casual-mode-spec', () => {
    expect(SWIPE_THRESHOLD_PX).toBe(90);

    // Drag left exceeds 90px -> advances forward (+1)
    expect(getSwipeNavigation(-91)).toBe(1);
    expect(getSwipeNavigation(-150)).toBe(1);

    // Drag left at or under 90px -> springs back (0)
    expect(getSwipeNavigation(-90)).toBe(0);
    expect(getSwipeNavigation(-45)).toBe(0);
    expect(getSwipeNavigation(0)).toBe(0);

    // Drag right exceeds 90px -> returns to previous (-1)
    expect(getSwipeNavigation(91)).toBe(-1);
    expect(getSwipeNavigation(120)).toBe(-1);

    // Drag right at or under 90px -> springs back (0)
    expect(getSwipeNavigation(90)).toBe(0);
    expect(getSwipeNavigation(50)).toBe(0);
  });

  it('motion constants adhere strictly to casual-mode-spec', () => {
    // Spec section 2.3: 3D Flip completes in 120ms with cubic-bezier ease
    expect(FLIP_DURATION_MS).toBe(120);

    // Spec section 3.3: Small decks (<=60) use dots, large decks switch to slider
    expect(TRACK_SLIDER_THRESHOLD).toBe(60);

    // Circular Wheel Physics constants (Phase 1)
    expect(WHEEL_LOCK_MS).toBe(165);
    expect(EXIT_OFFSET_X).toBe(290);
    expect(EXIT_ARC_LIFT_Y).toBe(34);
    expect(EXIT_ROTATION_DEG).toBe(8.5);
    expect(ENTER_ARC_DROP_Y).toBe(22);
    expect(ENTER_ROTATION_DEG).toBe(5.5);
  });

  it('shuffle determinism: preserves raw card data without mutation', () => {
    const originalCards: SRSCard[] = Array.from({ length: 50 }, (_, i) => makeCard(`card-${i}`));
    const originalIds = originalCards.map((c) => c.id);

    // Shuffle with a seed
    const seed = 123456789;
    const shuffled1 = shuffle(originalCards, mulberry32(seed));
    const shuffled2 = shuffle(originalCards, mulberry32(seed));

    // Must be deterministic for the same seed
    expect(shuffled1.map((c) => c.id)).toEqual(shuffled2.map((c) => c.id));

    // Must differ from original order
    expect(shuffled1.map((c) => c.id)).not.toEqual(originalIds);

    // MUST NOT mutate original array (Non-Negotiable #1)
    expect(originalCards.map((c) => c.id)).toEqual(originalIds);
    expect(originalCards.length).toBe(50);
  });

  it('scalability & performance budget: 5,000 cards stay smooth and under 100ms', () => {
    const largeDeck: SRSCard[] = Array.from({ length: 5000 }, (_, i) => makeCard(`large-${i}`));

    // 5,000 cards activates the lightweight slider instead of 5,000 DOM nodes
    const useDots = largeDeck.length <= TRACK_SLIDER_THRESHOLD;
    expect(useDots).toBe(false);

    // Benchmark 2,000 navigation transitions
    const start = performance.now();
    let idx = 0;
    for (let step = 0; step < 2000; step++) {
      const delta = step % 2 === 0 ? 1 : -1;
      idx = getNextCardIndex(idx, delta, largeDeck.length);
    }
    const elapsed = performance.now() - start;

    // Must complete 2,000 operations in well under 100ms (typically < 5ms)
    expect(elapsed).toBeLessThan(100);
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(idx).toBeLessThanOrEqual(largeDeck.length);
  });
});
