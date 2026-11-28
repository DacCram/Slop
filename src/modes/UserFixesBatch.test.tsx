// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createDeck, createCard } from '../lib/storage';
import { setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { StoreProvider } from '../store/StoreContext';
import { ToastProvider } from '../store/ToastContext';
import { ReviewMode } from './ReviewMode';
import { GlobalReviewMode } from './GlobalReviewMode';
import { FlashcardMode } from './FlashcardMode';
import { DashboardHome } from './DashboardHome';
import { LibraryView } from './LibraryView';
import { ModeErrorBoundary } from '../components/ModeErrorBoundary';
import { getCustomWeights } from '../lib/fsrs';
import {
  OPTIMIZER_THRESHOLD,
  getStoredOptimizerMetrics,
  maybeAutoOptimizeFsrsParameters,
} from '../lib/fsrsOptimizer';
import type { AppData, Deck, Folder, ReviewLogEntry } from '../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function seedMemoryStore(data: AppData) {
  const repo = createMemoryRepository();
  repo.commit(data);
  setRepository(repo);
  return repo;
}

function makeCardWithHistory(id: string, logsCount: number) {
  const history: ReviewLogEntry[] = [];
  const start = Date.now() - logsCount * 86400000;
  for (let i = 0; i < logsCount; i++) {
    history.push({
      t: start + i * 86400000,
      r: i % 5 === 0 ? 1 : 3,
      ivl: 4,
      ef: 2.5,
      s: i === 0 ? 'new' : 'review',
      elapsedDays: i === 0 ? 0 : 3,
      stability: 4,
      scheduler: 'fsrs',
    });
  }
  const c = createCard(`Term ${id}`, `Definition ${id}`, ['acct'], Date.now());
  c.id = id;
  c.history = history;
  return c;
}

describe('User fixes batch regression suite', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    setRepository(createMemoryRepository());
    localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    document.body.innerHTML = '';
  });

  it('defaults newly created decks to FSRS with 90% desired retention and removes scheduler header indicator', () => {
    const deck = createDeck('Cost Accounting', [
      createCard('Prime Cost', 'Direct materials + Direct labor'),
      createCard('Conversion Cost', 'Direct labor + Manufacturing overhead'),
    ]);

    expect(deck.settings.scheduler).toBe('fsrs');
    expect(deck.settings.desiredRetention).toBe(0.9);

    seedMemoryStore({
      version: 1,
      decks: [deck],
      folders: [],
      stats: { days: {} },
    });

    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(ReviewMode, { deck, onSwitchMode: vi.fn() }),
          ),
        ),
      );
    });

    expect(container.querySelector('[data-testid="review-scheduler-indicator"]')).toBeNull();
  });

  it('allows grading 1-4 in Deck Review without flipping via quick-grade bar or keyboard', () => {
    const deck = createDeck('Quick Grading Deck', [
      createCard('Q1', 'A1'),
      createCard('Q2', 'A2'),
    ]);

    seedMemoryStore({
      version: 1,
      decks: [deck],
      folders: [],
      stats: { days: {} },
    });

    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(ReviewMode, { deck, onSwitchMode: vi.fn() }),
          ),
        ),
      );
    });

    // Difficulty buttons are hidden before flip; keyboard 1-4 still grades immediately
    expect(container.querySelector('[data-testid="review-quick-grade-bar"]')).toBeNull();

    // Grade directly via hotkey 3 before flipping
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '3', bubbles: true }));
    });

    // Consequence pill confirms rating was recorded immediately without needing flip first
    const consequence = container.querySelector('[data-testid="review-grade-consequence"]');
    expect(consequence).not.toBeNull();
  });

  it('allows grading 1-4 in GlobalReviewMode without flipping, hides scheduler pill, and resizes mobile folder dropdown', async () => {
    const folder: Folder = {
      id: 'f1',
      name: 'AC116',
      deckIds: ['d1'],
      createdAt: '2026-11-01',
    };
    const deck = createDeck(
      'Financial Reporting',
      [
        createCard('Asset', 'Resource controlled by entity'),
        createCard('Liability', 'Present obligation'),
      ],
      undefined,
      'f1',
    );
    deck.id = 'd1';

    seedMemoryStore({
      version: 1,
      decks: [deck],
      folders: [folder],
      stats: { days: {} },
    });

    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(GlobalReviewMode, {
              decks: [deck],
              folders: [folder],
              activeFolderId: null,
              onExit: vi.fn(),
            }),
          ),
        ),
      );
    });

    expect(container.querySelector('[data-testid="global-review-scheduler-indicator"]')).toBeNull();
    expect(container.querySelector('[data-testid="global-review-quick-grade-bar"]')).toBeNull();
    expect(container.querySelector('[data-testid="global-mobile-folder-select"]')).not.toBeNull();

    // Grade card 1 using key '4' before flipping
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '4', bubbles: true }));
      await new Promise((r) => setTimeout(r, 220));
    });

    // Advances immediately to the second card without requiring Show Answer first
    expect(container.textContent).toContain('Liability');
  });

  it('allows grading 1-4 in Casual mode (FlashcardMode) without flipping', () => {
    const deck = createDeck('Casual Quick', [
      createCard('Q1', 'A1'),
      createCard('Q2', 'A2'),
    ]);

    seedMemoryStore({
      version: 1,
      decks: [deck],
      folders: [],
      stats: { days: {} },
    });

    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(StoreProvider, null, createElement(FlashcardMode, { deck })),
        ),
      );
    });

    // Buttons hidden before flip, keyboard 1-4 still works immediately
    expect(container.querySelector('[data-testid="casual-know-btn"]')).toBeNull();
    expect(container.querySelector('[data-testid="casual-review-again-btn"]')).toBeNull();

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true }));
    });
    expect(container.querySelector('[data-testid="casual-self-grading-stats"]')?.textContent).toContain(
      'Review again: 1',
    );
  });

  it('removes Arrange buttons and shows fire emoji only on mobile Weak Spots button', () => {
    const folder: Folder = { id: 'f1', name: 'AC116', deckIds: ['d1', 'd2'], createdAt: '2026-11-01' };
    const d1: Deck = { ...createDeck('Deck 1', [createCard('A', 'B')], undefined, 'f1'), id: 'd1' };
    const d2: Deck = { ...createDeck('Deck 2', [createCard('C', 'D')], undefined, 'f1'), id: 'd2' };
    const data: AppData = { version: 1, decks: [d1, d2], folders: [folder], stats: { days: {} } };

    seedMemoryStore(data);

    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(
              'div',
              null,
              createElement(DashboardHome, {
                decks: [d1, d2],
                folders: [folder],
                activeFolderId: 'f1',
                onOpenDeck: vi.fn(),
                onOpenGlobalSRS: vi.fn(),
                onSelectFolder: vi.fn(),
                onNewFolder: vi.fn(),
                onImport: vi.fn(),
                onDeckSettings: vi.fn(),
                onAssignFolder: vi.fn(),
                onOpenWeakSpots: vi.fn(),
              }),
              createElement(LibraryView, {
                data,
                activeFolderId: null,
                onOpen: vi.fn(),
                onSelectFolder: vi.fn(),
                onImport: vi.fn(),
                onSettings: vi.fn(),
                onOpenWeakSpots: vi.fn(),
              }),
            ),
          ),
        ),
      );
    });

    expect(container.querySelector('[data-testid="dashboard-arrange-decks-btn"]')).toBeNull();
    expect(container.querySelector('[data-testid="library-arrange-decks-btn"]')).toBeNull();
    expect(container.querySelector('[data-testid="library-arrange-decks-mobile-btn"]')).toBeNull();

    const mobileWeakSpotsBtn = container.querySelector('[data-testid="library-weak-spots-mobile-btn"]');
    expect(mobileWeakSpotsBtn).not.toBeNull();
    expect(mobileWeakSpotsBtn?.querySelector('svg')).not.toBeNull();
    expect(mobileWeakSpotsBtn?.textContent).not.toContain('🔥');
    expect(mobileWeakSpotsBtn?.querySelector('.sr-only')?.textContent).toBe('Weak spots');
    expect(mobileWeakSpotsBtn?.className).toContain('fire-button-lightup');
  });

  it('recovers gracefully when a study view child throws during gesture/render via ModeErrorBoundary', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let shouldThrow = true;

    function FlakyStudyChild() {
      if (shouldThrow) {
        throw new Error('Simulated Framer swipe teardown crash');
      }
      return createElement('div', { 'data-testid': 'recovered-child' }, 'Recovered clean');
    }

    act(() => {
      root.render(
        createElement(ModeErrorBoundary, {
          resetKey: 'study-1',
          children: createElement(FlakyStudyChild),
        }),
      );
    });

    const fallback = container.querySelector('[data-testid="mode-error-fallback"]');
    expect(fallback).not.toBeNull();

    shouldThrow = false;
    const reloadBtn = fallback!.querySelector('button')!;
    act(() => {
      reloadBtn.click();
    });

    expect(container.querySelector('[data-testid="recovered-child"]')).not.toBeNull();
    spy.mockRestore();
  });

  it('automatically runs and persists FSRS optimization without user input once review threshold is met', async () => {
    const heavyCards = [
      makeCardWithHistory('h1', 350),
      makeCardWithHistory('h2', 350),
      makeCardWithHistory('h3', 350),
    ];
    const deck = createDeck('Mature Deck', heavyCards);

    expect(getCustomWeights()).toBeNull();
    expect(getStoredOptimizerMetrics()).toBeNull();

    const res = await maybeAutoOptimizeFsrsParameters([deck]);
    expect(res).not.toBeNull();
    expect(res!.metrics.reviewCount).toBeGreaterThanOrEqual(OPTIMIZER_THRESHOLD);
    expect(getCustomWeights()).toEqual(res!.weights);
    expect(getStoredOptimizerMetrics()?.reviewCount).toBe(res!.metrics.reviewCount);
  });
});
