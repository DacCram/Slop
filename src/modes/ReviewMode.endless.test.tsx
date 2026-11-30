// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StudyOptionsModal } from '../components/StudyOptionsModal';
import { ReviewMode } from './ReviewMode';
import { GlobalReviewMode } from './GlobalReviewMode';
import type { Deck } from '../types';
import { setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { StoreProvider } from '../store/StoreContext';
import { ToastProvider } from '../store/ToastContext';
import { isEndlessReviewEnabled, setEndlessReviewEnabled } from '../lib/studySessions';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Endless Review Mode & Non-Blocking Checkpoint Banner (Item 10)', () => {
  let container: HTMLDivElement;
  let root: Root;

  const makeFutureDeck = (): Deck => ({
    id: 'deck-endless',
    name: 'Audit & Assurance',
    createdAt: 1000,
    updatedAt: 1000,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-10', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      {
        id: 'c1',
        front: 'What is Audit Risk?',
        back: 'Inherent Risk x Control Risk x Detection Risk',
        reps: 2,
        interval: 5,
        easeFactor: 2.5,
        dueDate: '2026-10-01',
        state: 'review',
      },
      {
        id: 'c2',
        front: 'What is Inherent Risk?',
        back: 'Susceptibility of an assertion to misstatement before controls',
        reps: 2,
        interval: 5,
        easeFactor: 2.4,
        dueDate: '2026-10-01',
        state: 'review',
      },
      {
        id: 'c3',
        front: 'What is Control Risk?',
        back: 'Risk that controls fail to prevent or detect a misstatement',
        reps: 2,
        interval: 5,
        easeFactor: 2.3,
        dueDate: '2026-10-01',
        state: 'review',
      },
    ],
  });

  beforeEach(() => {
    const memoryRepo = createMemoryRepository();
    const deck = makeFutureDeck();
    memoryRepo.commit({
      version: 1,
      decks: [deck],
      folders: [],
      stats: { days: {} },
    });
    setRepository(memoryRepo);
    setEndlessReviewEnabled(false);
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

  it('offers Endless preset alongside 10/20/All and 5m/15m sprints in StudyOptionsModal', () => {
    const deck = makeFutureDeck();
    const onStartSession = vi.fn();

    act(() => {
      root.render(
        createElement(StudyOptionsModal, {
          open: true,
          deck,
          onClose: vi.fn(),
          onStartSession,
          onOpenEditor: vi.fn(),
        }),
      );
    });

    const endlessBtn = container.querySelector('[data-testid="study-preset-endless"]') as HTMLButtonElement | null;
    const sprint5Btn = container.querySelector('[data-testid="study-preset-5m"]') as HTMLButtonElement | null;
    const sprint15Btn = container.querySelector('[data-testid="study-preset-15m"]') as HTMLButtonElement | null;

    expect(endlessBtn).not.toBeNull();
    expect(sprint5Btn).not.toBeNull();
    expect(sprint15Btn).not.toBeNull();
    expect(endlessBtn?.textContent).toContain('Endless');

    act(() => {
      endlessBtn!.click();
    });

    expect(container.textContent).toContain('No session cap');

    const startBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Start Session'),
    );
    expect(startBtn).toBeTruthy();

    act(() => {
      startBtn!.click();
    });

    expect(isEndlessReviewEnabled()).toBe(true);
    expect(onStartSession).toHaveBeenCalledWith('deck-endless', 'review', undefined, undefined);
  });

  it('surfaces a non-blocking checkpoint banner in Endless mode and keeps the next due card on stage', () => {
    const deck = makeFutureDeck();
    setEndlessReviewEnabled(true);
    vi.useFakeTimers();

    try {
      act(() => {
        root.render(
          createElement(
            ToastProvider,
            null,
            createElement(
              StoreProvider,
              null,
              createElement(ReviewMode, {
                deck,
                endlessMode: true,
                checkpointInterval: 2,
                onSwitchMode: () => {},
              }),
            ),
          ),
        );
      });

      // Review card 1 (flip with Space, rate Good with 3)
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space' }));
      });
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: '3', code: 'Digit3' }));
      });
      act(() => {
        vi.advanceTimersByTime(750);
      });

      // Review card 2
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space' }));
      });
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: '3', code: 'Digit3' }));
      });
      act(() => {
        vi.advanceTimersByTime(750);
      });

      // After 2 reviewed cards (checkpointInterval=2), the non-blocking checkpoint banner is surfaced
      const banner = container.querySelector('[data-testid="review-checkpoint-banner"]');
      expect(banner).not.toBeNull();
      expect(banner?.textContent).toContain('2 reviewed · 100% accuracy · pause and resume anytime');

      // The session did not auto-terminate: the third due card is still on stage
      expect(container.textContent).toContain('Control Risk');

      // Clicking "Keep Going" dismisses the banner while keeping the session active
      const keepGoingBtn = container.querySelector('[data-testid="review-checkpoint-keep-going"]') as HTMLButtonElement | null;
      expect(keepGoingBtn).not.toBeNull();
      act(() => {
        keepGoingBtn!.click();
      });
      expect(container.querySelector('[data-testid="review-checkpoint-banner"]')).toBeNull();
      expect(container.textContent).toContain('Control Risk');
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops once every due card is graded instead of practising ahead of schedule', () => {
    const deck = makeFutureDeck();
    setEndlessReviewEnabled(true);
    vi.useFakeTimers();

    try {
      act(() => {
        root.render(
          createElement(
            ToastProvider,
            null,
            createElement(
              StoreProvider,
              null,
              createElement(ReviewMode, { deck, endlessMode: true, checkpointInterval: 50, onSwitchMode: () => {} }),
            ),
          ),
        );
      });

      for (let i = 0; i < 3; i++) {
        act(() => {
          window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space' }));
        });
        act(() => {
          window.dispatchEvent(new KeyboardEvent('keydown', { key: '3', code: 'Digit3' }));
        });
        act(() => {
          vi.advanceTimersByTime(750);
        });
      }

      const text = container.textContent ?? '';
      expect(text).not.toContain('What is Audit Risk?');
      expect(text).not.toContain('What is Inherent Risk?');
      expect(text).not.toContain('What is Control Risk?');
    } finally {
      vi.useRealTimers();
    }
  });

  it('finishes endless session when Finish Session is clicked on the checkpoint banner in GlobalReviewMode', () => {
    const deck = makeFutureDeck();
    setEndlessReviewEnabled(true);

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
              folders: [],
              activeFolderId: null,
              onExit: () => {},
              endlessMode: true,
              checkpointInterval: 2,
            }),
          ),
        ),
      );
    });

    // Review 2 cards in GlobalReviewMode
    for (let i = 0; i < 2; i++) {
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space' }));
      });
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: '3', code: 'Digit3' }));
      });
    }

    const banner = container.querySelector('[data-testid="review-checkpoint-banner"]');
    expect(banner).not.toBeNull();
    expect(banner?.textContent).toContain('2 reviewed · 100% accuracy · pause and resume anytime');

    const finishBtn = container.querySelector('[data-testid="review-checkpoint-finish"]') as HTMLButtonElement | null;
    expect(finishBtn).not.toBeNull();
    act(() => {
      finishBtn!.click();
    });

    expect(container.textContent).toContain('Session complete');
  });
});
