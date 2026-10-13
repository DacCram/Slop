// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { WeakSpotsModal } from './WeakSpotsModal';
import type { Deck, SRSCard } from '../types';
import { setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('WeakSpotsModal Component (Weak spots & leeches)', () => {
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

  const mockCards: SRSCard[] = [
    // Leech: 5 lapses, low ease
    { id: 'c-leech', front: 'Dr Depreciation | Cr Accumulated Dep', back: 'Answer 1', reps: 1, interval: 1, easeFactor: 1.5, dueDate: '2026-10-13', lapses: 5, state: 'review' },
    // Hard card: 3 lapses
    { id: 'c-hard', front: 'IAS 37 Provisions vs Contingent', back: 'Answer 2', reps: 2, interval: 3, easeFactor: 1.8, dueDate: '2026-10-13', lapses: 3, state: 'review' },
    // Normal mature card: 0 lapses
    { id: 'c-easy', front: 'Debit side represents what?', back: 'Assets and Expenses', reps: 5, interval: 20, easeFactor: 2.6, dueDate: '2026-10-25', lapses: 0, state: 'review' },
  ];

  const mockDeck: Deck = {
    id: 'deck-accounting',
    name: 'Financial Accounting',
    cards: mockCards,
    settings: { newPerDay: 20, reviewsPerDay: 200 },
    daily: { date: '2026-10-13', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    createdAt: 1000,
    updatedAt: 1000,
  };

  it('renders leeches and hardest cards correctly', () => {
    act(() => {
      root.render(
        createElement(WeakSpotsModal, {
          open: true,
          decks: [mockDeck],
          onClose: vi.fn(),
          onStudyWeakSpots: vi.fn(),
        })
      );
    });

    const text = document.body.textContent || '';
    expect(text).toContain('Weak Spots');
    expect(text).toContain('Dr Depreciation');
    expect(text).toContain('5 lapses');
    expect(text).toContain('IAS 37');
  });

  it('triggers onStudyWeakSpots callback when "Study Weak Spots" button is clicked', () => {
    const handleStudy = vi.fn();

    act(() => {
      root.render(
        createElement(WeakSpotsModal, {
          open: true,
          decks: [mockDeck],
          onClose: vi.fn(),
          onStudyWeakSpots: handleStudy,
        })
      );
    });

    const studyBtn = document.body.querySelector('button[data-testid="study-weak-spots-btn"]') as HTMLButtonElement;
    expect(studyBtn).not.toBeNull();

    act(() => {
      studyBtn.click();
    });

    expect(handleStudy).toHaveBeenCalled();
    const passedCards = handleStudy.mock.calls[0][0] as SRSCard[];
    expect(passedCards.length).toBeGreaterThanOrEqual(1);
    expect(passedCards[0].id).toBe('c-leech');
  });
});
