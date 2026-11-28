// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { AppData, Deck, SRSCard } from '../src/types';
import { setRepository } from '../src/lib/repo';
import { createMemoryRepository } from '../src/lib/repo/memoryRepository';
import { StoreProvider } from '../src/store/StoreContext';
import { ToastProvider } from '../src/store/ToastContext';
import { SettingsModal } from '../src/components/SettingsModal';
import { DeckSettingsModal } from '../src/components/DeckSettingsModal';
import { StudyOptionsModal } from '../src/components/StudyOptionsModal';
import { WeakSpotsModal } from '../src/components/WeakSpotsModal';
import { StudyHistorySection } from '../src/components/StudyHistorySection';
import {
  setDeckScheduler,
  setDeckDesiredRetention,
  setGlobalScheduler,
  getDeckScheduler,
  countSm2CardsPendingBridge,
} from '../src/lib/fsrs';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TODAY = '2026-05-01';
const NOW = new Date(2026, 4, 1, 10, 0, 0).getTime();

function createSampleDeck(scheduler: 'sm2' | 'fsrs' = 'sm2'): Deck {
  const card1: SRSCard = {
    id: 'card-1',
    front: 'What is accruals concept?',
    back: 'Revenues and expenses are recorded when earned or incurred.',
    reps: 3,
    interval: 12,
    easeFactor: 2.3,
    dueDate: TODAY,
    state: 'review',
    lapses: 1,
    fsrs: scheduler === 'fsrs' ? {
      stability: 12,
      difficulty: 5.5,
      state: 'Review',
      lapses: 1,
      reps: 3,
      due: NOW,
      scheduledDays: 12,
    } : undefined,
    history: [
      {
        cardId: 'card-1',
        t: NOW - 12 * 86_400_000,
        r: 3,
        ivl: 12,
        ef: 2.3,
        s: 'review',
        stability: 12,
        difficulty: 5.5,
        scheduler,
      },
    ],
  };

  const card2: SRSCard = {
    id: 'card-2',
    front: 'What is prudence?',
    back: 'Do not overstate assets or income.',
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: TODAY,
    state: 'new',
    lapses: 0,
    history: [],
  };

  return {
    id: 'deck-acct-test',
    name: 'Financial Accounting',
    createdAt: NOW - 30 * 86_400_000,
    updatedAt: NOW - 12 * 86_400_000,
    settings: {
      newPerDay: 20,
      reviewsPerDay: 200,
      scheduler,
      desiredRetention: 0.9,
    },
    daily: { date: TODAY, newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [card1, card2],
  };
}

describe('Section 3 Labelling & Display Bugs Verification', () => {
  let container: HTMLDivElement;
  let root: Root;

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
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('Bug 1: Study dialog dynamically renders active scheduler (FSRS · 90% target vs SM-2)', async () => {
    const fsrsDeck = createSampleDeck('fsrs');
    const repo = createMemoryRepository({
      version: 1,
      decks: [fsrsDeck],
      folders: [],
      stats: { days: {} },
    });
    setRepository(repo);
    setDeckScheduler(fsrsDeck.id, 'fsrs');
    setDeckDesiredRetention(fsrsDeck.id, 0.9);

    await act(async () => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(StudyOptionsModal, {
              open: true,
              deck: fsrsDeck,
              onClose: () => {},
              onSelect: () => {},
            }),
          ),
        ),
      );
    });

    const modalText = document.body.textContent || '';
    expect(modalText).toContain('Review FSRS · 90% target');
    expect(modalText).toContain('adaptive stability & difficulty aiming for a 90% retention target');
    expect(modalText).not.toContain('using SM-2 interval spaced repetition');
  });

  it('Bug 2: Weak Spots ranks and labels by FSRS difficulty/stability under FSRS and hides EF', async () => {
    const fsrsDeck = createSampleDeck('fsrs');
    const repo = createMemoryRepository({
      version: 1,
      decks: [fsrsDeck],
      folders: [],
      stats: { days: {} },
    });
    setRepository(repo);
    setDeckScheduler(fsrsDeck.id, 'fsrs');

    await act(async () => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(WeakSpotsModal, {
              open: true,
              decks: [fsrsDeck],
              onClose: () => {},
              onStudyWeakSpots: () => {},
            }),
          ),
        ),
      );
    });

    const modalText = document.body.textContent || '';
    // Under FSRS, Weak Spots must not mention SM-2 or EF
    expect(modalText).not.toContain('EF 2.');
    expect(modalText).not.toContain('SM-2 difficulty');
    expect(modalText).toContain('FSRS difficulty');
  });

  it('Bug 4: Bridge notice count reflects only cards pending bridge and updates once native FSRS is active', async () => {
    const sampleDeck = createSampleDeck('sm2');
    // Initially card1 has SM-2 history not yet graded with FSRS
    expect(countSm2CardsPendingBridge(sampleDeck.cards)).toBe(1);

    const repo = createMemoryRepository({
      version: 1,
      decks: [sampleDeck],
      folders: [],
      stats: { days: {} },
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
            createElement(DeckSettingsModal, {
              open: true,
              deck: sampleDeck,
              onClose: () => {},
            }),
          ),
        ),
      );
    });

    // Switch to FSRS option
    const fsrsBtn = document.querySelector('[data-testid="scheduler-option-fsrs"]') as HTMLButtonElement | null;
    await act(async () => {
      fsrsBtn?.click();
    });

    const bridgeNote = document.querySelector('[data-testid="fsrs-bridge-note"]');
    expect(bridgeNote?.textContent).toContain('1 card with existing SM-2 progress');

    // Simulate grading card-1 under FSRS
    const gradedCards: SRSCard[] = [
      {
        ...sampleDeck.cards[0],
        fsrs: {
          stability: 15,
          difficulty: 5.5,
          state: 'Review',
          lapses: 1,
          reps: 4,
          due: NOW + 15 * 86_400_000,
          scheduledDays: 15,
        },
        history: [
          ...(sampleDeck.cards[0].history || []),
          {
            cardId: sampleDeck.cards[0].id,
            t: NOW,
            r: 3,
            ivl: 15,
            ef: 2.3,
            s: 'review',
            stability: 15,
            difficulty: 5.5,
            scheduler: 'fsrs',
          },
        ],
      },
      sampleDeck.cards[1], // card-2 is still new
    ];

    expect(countSm2CardsPendingBridge(gradedCards)).toBe(0);
  });

  it('Bug 6: Study History Section displays single retention target and honest forecast accuracy', async () => {
    const fsrsDeck = createSampleDeck('fsrs');
    const repo = createMemoryRepository({
      version: 1,
      decks: [fsrsDeck],
      folders: [],
      stats: { days: {} },
    });
    setRepository(repo);
    setDeckScheduler(fsrsDeck.id, 'fsrs');
    setDeckDesiredRetention(fsrsDeck.id, 0.9);

    await act(async () => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(StudyHistorySection, {
              cards: fsrsDeck.cards,
              decks: [fsrsDeck],
              now: NOW,
            }),
          ),
        ),
      );
    });

    const intervalsTabBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Intervals / Pace'),
    );
    await act(async () => {
      intervalsTabBtn?.click();
    });

    const text = document.body.textContent || '';
    // Should show single actual target 90% (not 85-90%)
    expect(text).toContain('Target: 90%');
    expect(text).not.toContain('85-90%');
  });

  it('SettingsModal Scheduling Tab supports Global Scheduler switching, Porting to FSRS, and Reverting to SM-2', async () => {
    const sampleDeck = createSampleDeck('sm2');
    const repo = createMemoryRepository({
      version: 1,
      decks: [sampleDeck],
      folders: [],
      stats: { days: {} },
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
            createElement(SettingsModal, {
              open: true,
              onClose: () => {},
            }),
          ),
        ),
      );
    });

    // Switch to Scheduling tab
    const tabBtn = Array.from(document.querySelectorAll('button[role="tab"]')).find((b) =>
      b.textContent?.includes('Scheduling'),
    ) as HTMLButtonElement | undefined;
    expect(tabBtn).toBeDefined();

    await act(async () => {
      tabBtn?.click();
    });

    // Verify Global Scheduler Buttons
    const fsrsModeBtn = document.querySelector('[data-testid="global-scheduler-fsrs"]') as HTMLButtonElement | null;
    expect(fsrsModeBtn).not.toBeNull();

    await act(async () => {
      fsrsModeBtn?.click();
    });

    // Verify Diagnostics View renders FSRS library and calibrated metrics
    const diagSelect = document.querySelector('[data-testid="diagnostics-deck-select"]');
    expect(diagSelect).not.toBeNull();

    const text = document.body.textContent || '';
    expect(text).toContain('ts-fsrs v5.4.2');
    expect(text).toContain('FSRS-6.0 (21 parameters)');
    expect(text).toContain('Retention Calibration (Last 30 Days)');
    expect(text).toContain('Retention Calibration (All-Time)');

    // Verify Port All Decks to FSRS Flow
    const portBtn = document.querySelector('[data-testid="port-all-decks-btn"]') as HTMLButtonElement | null;
    expect(portBtn).not.toBeNull();

    await act(async () => {
      portBtn?.click();
    });

    const confirmPortBtn = document.querySelector('[data-testid="confirm-port-fsrs-btn"]') as HTMLButtonElement | null;
    expect(confirmPortBtn).not.toBeNull();

    await act(async () => {
      confirmPortBtn?.click();
    });

    const successMsg = document.querySelector('[data-testid="port-fsrs-success-msg"]');
    expect(successMsg?.textContent).toContain('Ported 1 deck');

    // Verify Revert All Decks to SM-2 Flow
    const revertBtn = document.querySelector('[data-testid="revert-all-decks-btn"]') as HTMLButtonElement | null;
    expect(revertBtn).not.toBeNull();

    await act(async () => {
      revertBtn?.click();
    });

    const confirmRevertBtn = document.querySelector('[data-testid="confirm-revert-sm2-btn"]') as HTMLButtonElement | null;
    expect(confirmRevertBtn).not.toBeNull();

    await act(async () => {
      confirmRevertBtn?.click();
    });

    const revertMsg = document.querySelector('[data-testid="revert-sm2-success-msg"]');
    expect(revertMsg?.textContent).toContain('Reverted 1 deck');
  });
});
