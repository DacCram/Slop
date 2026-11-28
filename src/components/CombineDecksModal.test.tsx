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

  it('buildCombinedDeckCards supports keeping hidden cards hidden or unhiding them across both fresh and preserved SRS modes', () => {
    const deckWithHidden: Deck = {
      id: 'deck-hidden',
      name: 'Hidden Test',
      createdAt: 1000,
      updatedAt: 1000,
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: '2026-10-15', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: [
        {
          id: 'h1',
          front: 'Question 1 (Hidden)',
          back: 'Answer 1',
          hidden: true,
          reps: 2,
          interval: 5,
          easeFactor: 2.5,
          dueDate: '2026-10-20',
          state: 'review',
        },
        {
          id: 'h2',
          front: 'Question 2 (Active)',
          back: 'Answer 2',
          hidden: false,
          reps: 0,
          interval: 0,
          easeFactor: 2.5,
          dueDate: '2026-10-15',
          state: 'new',
        },
      ],
    };

    // 1. keepHidden: true with fresh SRS -> keeps hidden card hidden
    const freshKeep = buildCombinedDeckCards([deckWithHidden], {
      deduplicate: false,
      preserveSrs: false,
      keepHidden: true,
    });
    expect(freshKeep.cards).toHaveLength(2);
    expect(freshKeep.hiddenCount).toBe(1);
    expect(freshKeep.cards[0].hidden).toBe(true);
    expect(freshKeep.cards[0].state).toBe('new');
    expect(freshKeep.cards[1].hidden).toBe(false);

    // 2. keepHidden: false with fresh SRS -> unhides all cards
    const freshUnhide = buildCombinedDeckCards([deckWithHidden], {
      deduplicate: false,
      preserveSrs: false,
      keepHidden: false,
    });
    expect(freshUnhide.cards).toHaveLength(2);
    expect(freshUnhide.hiddenCount).toBe(0);
    expect(freshUnhide.cards[0].hidden).toBe(false);
    expect(freshUnhide.cards[1].hidden).toBe(false);

    // 3. keepHidden: true with preserved SRS -> keeps hidden card hidden
    const preserveKeep = buildCombinedDeckCards([deckWithHidden], {
      deduplicate: false,
      preserveSrs: true,
      keepHidden: true,
    });
    expect(preserveKeep.hiddenCount).toBe(1);
    expect(preserveKeep.cards[0].hidden).toBe(true);
    expect(preserveKeep.cards[0].state).toBe('review');
    expect(preserveKeep.cards[1].hidden).toBe(false);

    // 4. keepHidden: false with preserved SRS -> unhides hidden cards while preserving SRS interval
    const preserveUnhide = buildCombinedDeckCards([deckWithHidden], {
      deduplicate: false,
      preserveSrs: true,
      keepHidden: false,
    });
    expect(preserveUnhide.hiddenCount).toBe(0);
    expect(preserveUnhide.cards[0].hidden).toBe(false);
    expect(preserveUnhide.cards[0].state).toBe('review');
    expect(preserveUnhide.cards[0].interval).toBe(5);
  });

  it('CombineDecksModal provides toggle to keep hidden cards hidden or unhide them on combine', () => {
    // Add a third deck with a hidden card to the repo
    const deckWithHidden: Deck = {
      id: 'deck-with-hidden',
      name: 'Chapter 3 (With Hidden)',
      folderId: 'folder-ac113',
      createdAt: 3000,
      updatedAt: 3000,
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: '2026-10-15', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: [
        {
          id: 'ch3-c1',
          front: 'What is Goodwill?',
          back: 'An intangible asset when purchase price exceeds fair market value.',
          hidden: true,
          reps: 5,
          interval: 20,
          easeFactor: 2.5,
          dueDate: '2026-11-01',
          state: 'review',
        },
        {
          id: 'ch3-c2',
          front: 'Define Amortisation',
          back: 'The systematic allocation of the depreciable amount of an intangible asset over its useful life.',
          hidden: false,
          reps: 0,
          interval: 0,
          easeFactor: 2.5,
          dueDate: '2026-10-15',
          state: 'new',
        },
      ],
    };

    const currentData = getRepository().getData();
    getRepository().commit({
      ...currentData,
      decks: [...currentData.decks, deckWithHidden],
    });

    const onCreated = vi.fn();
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
              onCreated,
            }),
          ),
        ),
      );
    });

    // Select deck-ch1 and deck-with-hidden
    const opt1 = document.querySelector('[data-testid="combine-deck-option-deck-ch1"]') as HTMLButtonElement;
    const optHidden = document.querySelector('[data-testid="combine-deck-option-deck-with-hidden"]') as HTMLButtonElement;
    expect(opt1).toBeTruthy();
    expect(optHidden).toBeTruthy();

    act(() => {
      opt1.click();
      optHidden.click();
    });

    // Check that "Keep hidden cards hidden" toggle exists and is enabled by default
    const hiddenToggle = document.querySelector('[data-testid="combine-toggle-keep-hidden"]') as HTMLButtonElement;
    expect(hiddenToggle).toBeTruthy();
    expect(hiddenToggle.getAttribute('aria-pressed')).toBe('true');
    expect(hiddenToggle.textContent).toContain('Keep hidden cards hidden');
    expect(hiddenToggle.textContent).toContain('1 in source');

    // Live counter should indicate 1 hidden card
    const hiddenCounter = document.querySelector('[data-testid="combine-live-hidden-counter"]');
    expect(hiddenCounter?.textContent).toContain('1 hidden');

    // Clicking the toggle turns it off (unhide cards)
    act(() => {
      hiddenToggle.click();
    });
    expect(hiddenToggle.getAttribute('aria-pressed')).toBe('false');

    // Live hidden counter should now disappear because 0 cards are hidden
    expect(document.querySelector('[data-testid="combine-live-hidden-counter"]')).toBeNull();

    // Toggle it back on
    act(() => {
      hiddenToggle.click();
    });
    expect(hiddenToggle.getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('[data-testid="combine-live-hidden-counter"]')).not.toBeNull();

    // Submit while keepHidden is true -> combined deck retains the hidden card
    const submitBtn = document.querySelector('[data-testid="combine-submit-btn"]') as HTMLButtonElement;
    act(() => {
      submitBtn.click();
    });

    const dataAfter = getRepository().getData();
    const combinedWithHidden = dataAfter.decks.find(
      (d) => d.id !== 'deck-ch1' && d.id !== 'deck-ch2' && d.id !== 'deck-with-hidden',
    )!;
    expect(combinedWithHidden).toBeDefined();

    const hiddenCardInCombined = combinedWithHidden.cards.find((c) => c.front.includes('Goodwill'));
    expect(hiddenCardInCombined).toBeDefined();
    expect(hiddenCardInCombined?.hidden).toBe(true);

    const activeCardInCombined = combinedWithHidden.cards.find((c) => c.front.includes('Amortisation'));
    expect(activeCardInCombined).toBeDefined();
    expect(activeCardInCombined?.hidden).toBe(false);
  });

  it('provides Maintain FSRS / SRS scheduling option and preserves FSRS memory states & settings', () => {
    const fsrsDeck: Deck = {
      id: 'deck-fsrs-source',
      name: 'FSRS Advanced Set',
      folderId: 'folder-ac113',
      createdAt: 4000,
      updatedAt: 4000,
      settings: {
        newPerDay: 25,
        reviewsPerDay: 60,
        scheduler: 'fsrs',
        desiredRetention: 0.92,
        overrideGlobal: true,
      },
      daily: { date: '2026-10-15', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: [
        {
          id: 'f1',
          front: 'What is Residual Income?',
          back: 'Net operating income above minimum required return.',
          reps: 8,
          interval: 24,
          easeFactor: 2.6,
          dueDate: '2026-11-08',
          state: 'review',
          fsrs: {
            stability: 24.5,
            difficulty: 3.8,
            state: 'Review',
            due: 1762560000000,
            scheduledDays: 24,
            lapses: 0,
            reps: 8,
            lastReview: 1760529600000,
          },
          sm2: {
            easeFactor: 2.6,
            interval: 24,
            reps: 8,
            lapses: 0,
            dueDate: '2026-11-08',
            state: 'review',
          },
        },
      ],
    };

    const currentData = getRepository().getData();
    getRepository().commit({
      ...currentData,
      decks: [...currentData.decks, fsrsDeck],
    });

    const onCreated = vi.fn();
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
              onCreated,
            }),
          ),
        ),
      );
    });

    // Select deck-ch1 and deck-fsrs-source
    const opt1 = document.querySelector('[data-testid="combine-deck-option-deck-ch1"]') as HTMLButtonElement;
    const optFsrs = document.querySelector('[data-testid="combine-deck-option-deck-fsrs-source"]') as HTMLButtonElement;
    expect(opt1).toBeTruthy();
    expect(optFsrs).toBeTruthy();

    act(() => {
      opt1.click();
      optFsrs.click();
    });

    // Check scheduling buttons exist and reflect correct labels
    const freshBtn = document.querySelector('[data-testid="combine-schedule-fresh"]') as HTMLButtonElement;
    const preserveBtn = document.querySelector('[data-testid="combine-schedule-preserve"]') as HTMLButtonElement;

    expect(freshBtn).toBeTruthy();
    expect(preserveBtn).toBeTruthy();
    expect(preserveBtn.textContent).toContain('Maintain FSRS / SRS scheduling');

    // Default is "Start fresh as New cards"
    expect(freshBtn.getAttribute('aria-pressed')).toBe('true');
    expect(preserveBtn.getAttribute('aria-pressed')).toBe('false');

    // Click "Maintain FSRS / SRS scheduling"
    act(() => {
      preserveBtn.click();
    });
    expect(preserveBtn.getAttribute('aria-pressed')).toBe('true');
    expect(freshBtn.getAttribute('aria-pressed')).toBe('false');

    // Submit combination
    const submitBtn = document.querySelector('[data-testid="combine-submit-btn"]') as HTMLButtonElement;
    act(() => {
      submitBtn.click();
    });

    // Verify created deck has preserved FSRS scheduler setting and deep-cloned FSRS card data
    const dataAfter = getRepository().getData();
    const combinedDeck = dataAfter.decks.find(
      (d) => d.id !== 'deck-ch1' && d.id !== 'deck-ch2' && d.id !== 'deck-fsrs-source',
    )!;
    expect(combinedDeck).toBeDefined();
    expect(combinedDeck.settings.scheduler).toBe('fsrs');
    expect(combinedDeck.settings.desiredRetention).toBe(0.92);

    const fsrsCard = combinedDeck.cards.find((c) => c.front.includes('Residual Income'));
    expect(fsrsCard).toBeDefined();
    expect(fsrsCard?.state).toBe('review');
    expect(fsrsCard?.interval).toBe(24);
    expect(fsrsCard?.fsrs).toBeDefined();
    expect(fsrsCard?.fsrs?.stability).toBe(24.5);
    expect(fsrsCard?.fsrs?.difficulty).toBe(3.8);
    expect(fsrsCard?.sm2?.interval).toBe(24);
  });
});
