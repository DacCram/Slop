// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Deck, SRSCard } from '../types';
import { DailyWarmUpModal } from './DailyWarmUpModal';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { setRepository } from '../lib/repo';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeCard(id: string, front: string, back: string): SRSCard {
  return {
    id,
    front,
    back,
    reps: 1,
    lapses: 1,
    interval: 1,
    easeFactor: 2.1,
    state: 'review',
    dueDate: '2026-10-24',
    createdAt: Date.now(),
  };
}

describe('DailyWarmUpModal', () => {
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

  it('renders warm-up cards, allows flipping, advances, and records completion', () => {
    const cards = [
      makeCard('c1', 'Accruals Concept', 'Revenues and costs recognized when earned/incurred'),
      makeCard('c2', 'Matching Principle', 'Expenses matched with revenues they generate'),
    ];

    const deck: Deck = {
      id: 'd1',
      name: 'Conceptual Framework',
      title: 'Conceptual Framework',
      cards,
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: '2026-10-24', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    const handleSuccess = vi.fn();

    act(() => {
      root.render(
        createElement(DailyWarmUpModal, {
          decks: [deck],
          isOpen: true,
          onClose: () => {},
          onSuccess: handleSuccess,
        }),
      );
    });

    expect(container.textContent).toContain('Daily Warm-Up');
    expect(container.textContent).toContain('Accruals Concept');
    expect(container.textContent).toContain('1 of 2');

    // Flip card 1
    const flipBtn = container.querySelector('[data-testid="warmup-flip-btn"]') as HTMLButtonElement;
    act(() => {
      flipBtn.click();
    });

    expect(container.textContent).toContain('Revenues and costs recognized');

    // Click next
    const nextBtn = container.querySelector('[data-testid="warmup-next-btn"]') as HTMLButtonElement;
    act(() => {
      nextBtn.click();
    });

    // Card 2 is shown
    expect(container.textContent).toContain('Matching Principle');
    expect(container.textContent).toContain('2 of 2');

    // Flip card 2
    const flipBtn2 = container.querySelector('[data-testid="warmup-flip-btn"]') as HTMLButtonElement;
    act(() => {
      flipBtn2.click();
    });

    // Finish warm-up
    const finishBtn = container.querySelector('[data-testid="warmup-next-btn"]') as HTMLButtonElement;
    act(() => {
      finishBtn.click();
    });

    expect(container.textContent).toContain('Warm-Up Completed!');
    expect(handleSuccess).toHaveBeenCalledWith(2);
  });
});
