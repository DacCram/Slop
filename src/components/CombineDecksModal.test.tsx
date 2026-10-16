// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CombineDecksModal, buildCombinedDeckCards, suggestCombinedDeckTitle } from './CombineDecksModal';
import type { AppData, Deck, Folder } from '../types';
import { setRepository, getRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { StoreProvider } from '../store/StoreContext';
import { ToastProvider } from '../store/ToastContext';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('CombineDecksModal - Combine Flashcard Sets', () => {
  let container: HTMLDivElement;
  let root: Root;

  const folderAc113: Folder = {
    id: 'folder-ac113',
    name: 'AC113',
    color: 'indigo',
    deckIds: ['deck-ch1', 'deck-ch2'],
    createdAt: '2026-10-01',
  };

  const deckCh1: Deck = {
    id: 'deck-ch1',
    name: 'Chapter 1',
    folderId: 'folder-ac113',
    createdAt: 1000,
    updatedAt: 1000,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-15', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      {
        id: 'c1',
        front: 'What is the accounting equation?',
        back: 'Assets = Liabilities + Equity',
        reps: 4,
        interval: 12,
        easeFactor: 2.6,
        dueDate: '2026-10-25',
        state: 'review',
      },
      {
        id: 'c2',
        front: 'Define Accruals Concept',
        back: 'Revenues and costs are recognised as they are earned or incurred, not as money is received or paid.',
        reps: 2,
        interval: 6,
        easeFactor: 2.5,
        dueDate: '2026-10-20',
        state: 'review',
      },
    ],
  };

  const deckCh2: Deck = {
    id: 'deck-ch2',
    name: 'Chapter 2',
    folderId: 'folder-ac113',
    createdAt: 2000,
    updatedAt: 2000,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-15', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      {
        id: 'c3',
        front: 'What is the accounting equation?',
        back: 'Assets = Liabilities + Equity',
        reps: 1,
        interval: 1,
        easeFactor: 2.5,
        dueDate: '2026-10-16',
        state: 'learning',
      },
      {
        id: 'c4',
        front: 'What is a Trial Balance?',
        back: 'A list of all general ledger account balances at a specific date.',
        reps: 3,
        interval: 9,
        easeFactor: 2.5,
        dueDate: '2026-10-24',
        state: 'review',
      },
    ],
  };

  beforeEach(() => {
    const initialData: AppData = {
      version: 1,
      decks: [structuredClone(deckCh1), structuredClone(deckCh2)],
      folders: [structuredClone(folderAc113)],
      stats: { days: {} },
    };
    const memoryRepo = createMemoryRepository();
    memoryRepo.commit(initialData);
    setRepository(memoryRepo);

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

  it('builds deep-cloned combined cards with deduplication and supports fresh vs preserved SRS state', () => {
    const freshResult = buildCombinedDeckCards([deckCh1, deckCh2], {
      deduplicate: true,
      preserveSrs: false,
    });
    expect(freshResult.rawTotal).toBe(4);
    expect(freshResult.deduplicatedCount).toBe(1);
    expect(freshResult.cards).toHaveLength(3);
    // All card IDs must be brand new
    const sourceIds = new Set(['c1', 'c2', 'c3', 'c4']);
    freshResult.cards.forEach((c) => {
      expect(sourceIds.has(c.id)).toBe(false);
      expect(c.state).toBe('new');
      expect(c.reps).toBe(0);
    });

    const preservedResult = buildCombinedDeckCards([deckCh1, deckCh2], {
      deduplicate: true,
      preserveSrs: true,
    });
    expect(preservedResult.cards).toHaveLength(3);
    expect(preservedResult.cards[0].state).toBe('review');
    expect(preservedResult.cards[0].reps).toBe(4);
    expect(preservedResult.cards[0].interval).toBe(12);

    expect(suggestCombinedDeckTitle([deckCh1, deckCh2], [folderAc113])).toBe(
      'AC113 Combined: Chapter 1 + Chapter 2',
    );
  });

  it('combines 2+ decks via CombineDecksModal, deduplicates matching cards, and leaves source decks untouched', () => {
    const onCreated = vi.fn();
    const onClose = vi.fn();

    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(CombineDecksModal, {
              open: true,
              onClose,
              onCreated,
            }),
          ),
        ),
      );
    });

    const opt1 = document.querySelector('[data-testid="combine-deck-option-deck-ch1"]') as HTMLButtonElement;
    const opt2 = document.querySelector('[data-testid="combine-deck-option-deck-ch2"]') as HTMLButtonElement;
    expect(opt1).toBeTruthy();
    expect(opt2).toBeTruthy();

    act(() => {
      opt1.click();
      opt2.click();
    });

    const counter = document.querySelector('[data-testid="combine-live-counter"]');
    expect(counter?.textContent).toContain('2 sets selected · 3 total cards');

    const submitBtn = document.querySelector('[data-testid="combine-submit-btn"]') as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(false);

    act(() => {
      submitBtn.click();
    });

    const dataAfter = getRepository().getData();
    expect(dataAfter.decks).toHaveLength(3);

    // Original sets are 100% untouched
    const orig1 = dataAfter.decks.find((d) => d.id === 'deck-ch1')!;
    const orig2 = dataAfter.decks.find((d) => d.id === 'deck-ch2')!;
    expect(orig1.cards).toHaveLength(2);
    expect(orig1.cards[0].id).toBe('c1');
    expect(orig2.cards).toHaveLength(2);
    expect(orig2.cards[0].id).toBe('c3');

    // New combined set has 3 deduplicated cards and auto-suggested title
    const combined = dataAfter.decks.find((d) => d.id !== 'deck-ch1' && d.id !== 'deck-ch2')!;
    expect(combined).toBeDefined();
    expect(combined.name).toBe('AC113 Combined: Chapter 1 + Chapter 2');
    expect(combined.folderId).toBe('folder-ac113');
    expect(combined.cards).toHaveLength(3);
    expect(onCreated).toHaveBeenCalledWith(combined.id);
  });

  it('pre-selects initialDeckIds and filters to initialFolderId with scope toggle', () => {
    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(CombineDecksModal, {
              open: true,
              onClose: vi.fn(),
              initialFolderId: 'folder-ac113',
              initialDeckIds: ['deck-ch1'],
            }),
          ),
        ),
      );
    });

    // Check that deck-ch1 is pre-selected
    const opt1 = document.querySelector('[data-testid="combine-deck-option-deck-ch1"]') as HTMLButtonElement;
    expect(opt1).toBeTruthy();
    expect(opt1.getAttribute('aria-pressed')).toBe('true');

    // Check scope filter button is present
    const scopeBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('AC113 Sets'),
    );
    expect(scopeBtn).toBeTruthy();

    const allCoursesBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('All Courses / All Sets'),
    );
    expect(allCoursesBtn).toBeTruthy();
  });
});
