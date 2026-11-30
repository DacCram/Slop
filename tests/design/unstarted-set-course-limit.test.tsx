// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReviewMode } from '../../src/modes/ReviewMode';
import { setRepository } from '../../src/lib/repo';
import { createMemoryRepository } from '../../src/lib/repo/memoryRepository';
import { StoreProvider } from '../../src/store/StoreContext';
import { ToastProvider } from '../../src/store/ToastContext';
import { srsToday } from '../../src/lib/date';
import type { Deck, Folder, SRSCard } from '../../src/types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Unstarted deck in a course where other sets used new cards today', () => {
  let container: HTMLDivElement;
  let root: Root;
  const TODAY = srsToday();

  beforeEach(() => {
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

  it('opens straight onto its first card (no shared course cap)', async () => {
    const folder: Folder = {
      id: 'f-ac116',
      name: 'AC116',
      createdAt: '2026-10-01',
      deckIds: ['d-week1', 'd-week5'],
      settings: { newPerDay: 20 },
    };

    // Deck 1 has 20 new cards already completed today (exhausting course daily limit)
    const deck1: Deck = {
      id: 'd-week1',
      name: 'Week 1',
      folderId: 'f-ac116',
      createdAt: 1000,
      updatedAt: 1000,
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: TODAY, newDone: 20, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: [],
    };

    // Deck 2 has 25 new cards, completely unstarted
    const newCards: SRSCard[] = Array.from({ length: 25 }, (_, i) => ({
      id: `c7-card-${i}`,
      front: `What is concept ${i + 1}?`,
      back: `Explanation ${i + 1}`,
      reps: 0,
      interval: 0,
      easeFactor: 2.5,
      dueDate: TODAY,
      state: 'new' as const,
    }));

    const deck2: Deck = {
      id: 'd-week5',
      name: 'Chapter 7 (Week 5)',
      folderId: 'f-ac116',
      createdAt: 2000,
      updatedAt: 2000,
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: TODAY, newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: newCards,
    };

    const repo = createMemoryRepository({
      decks: [deck1, deck2],
      folders: [folder],
      settings: {},
    });
    setRepository(repo);

    await act(async () => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(ReviewMode, {
              deck: deck2,
              // Daily-cap messaging applies to fixed-size sessions; Endless keeps practising instead
              endlessMode: false,
              onSwitchMode: vi.fn(),
            }),
          ),
        ),
      );
    });

    // The set is not held back by new cards studied in other sets of the same course:
    // it opens straight onto its first card, with its own 20 new cards available.
    expect(container.textContent).not.toContain('New set ready to study');
    expect(container.textContent).not.toContain('All caught up');
    expect(container.textContent).toContain('What is concept 1?');
  });
});
