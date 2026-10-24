// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Deck, SRSCard } from '../types';
import { OddOneOutMode } from './OddOneOutMode';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { setRepository } from '../lib/repo';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeCard(id: string, front: string): SRSCard {
  return {
    id,
    front,
    back: `Definition of ${front}`,
    reps: 1,
    lapses: 0,
    interval: 1,
    easeFactor: 2.5,
    state: 'review',
    dueDate: '2026-10-24',
    createdAt: Date.now(),
  };
}

describe('OddOneOutMode Component', () => {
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

  it('renders 4 options, evaluates selection, and reveals discrimination explanation', () => {
    const deckA: Deck = {
      id: 'd1',
      name: 'Current Assets',
      title: 'Current Assets',
      cards: [
        makeCard('c1', 'Cash at Bank'),
        makeCard('c2', 'Trade Receivables'),
        makeCard('c3', 'Inventory'),
      ],
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: '2026-10-24', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    const deckB: Deck = {
      id: 'd2',
      name: 'Non-Current Liabilities',
      title: 'Non-Current Liabilities',
      cards: [
        makeCard('c4', 'Bank Loan 5-Year'),
      ],
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: '2026-10-24', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    act(() => {
      root.render(
        createElement(OddOneOutMode, {
          decks: [deckA, deckB],
          onExit: () => {},
        }),
      );
    });

    expect(container.textContent).toContain('Which concept doesn\'t belong?');
    expect(container.textContent).toContain('Round 1 of 10');

    // Click option 1
    const optionBtn = container.querySelector('[data-testid="oddoneout-option-0"]') as HTMLButtonElement;
    expect(optionBtn).not.toBeNull();

    act(() => {
      optionBtn.click();
    });

    // Explanation is revealed
    expect(container.textContent).toContain('Outlier:');
    expect(container.textContent).toContain('Bank Loan 5-Year');

    // Next round button appears
    const nextBtn = container.querySelector('[data-testid="oddoneout-next-btn"]') as HTMLButtonElement;
    expect(nextBtn).not.toBeNull();
  });
});
