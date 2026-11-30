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

describe('Unstarted deck in course folder when daily cap reached', () => {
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

  it('renders clear status and unlocks card immediately when Study 10 new cards is clicked', async () => {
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

    // 1. Should NOT say "All caught up" or "No cards are currently scheduled"
    expect(container.textContent).not.toContain('All caught up');
    expect(container.textContent).not.toContain('No cards are currently scheduled.');

    // 2. Should state that the new set is ready to study and daily limit was reached
    expect(container.textContent).toContain('New set ready to study');
    expect(container.textContent).toContain('25 new cards waiting');

    // 3. Both Study 10 new cards and Study all 25 new cards buttons should be present
    const study10Btn = container.querySelector('[data-testid="study-more-new-cards-btn"]') as HTMLButtonElement | null;
    const studyAllBtn = container.querySelector('[data-testid="study-all-new-cards-btn"]') as HTMLButtonElement | null;
    expect(study10Btn).not.toBeNull();
    expect(studyAllBtn).not.toBeNull();

    // 4. Click "+ Study 10 new cards"
    await act(async () => {
      study10Btn!.click();
    });

    // 5. Card 1 must now be displayed! Not stuck on completion screen!
    expect(container.textContent).toContain('What is concept 1?');

    // 6. Limits in repo must be updated with newBonus = 10
    const repoDeck2 = repo.getData().decks.find((d) => d.id === 'd-week5');
    expect(repoDeck2?.daily.newBonus).toBe(10);
  });
});
