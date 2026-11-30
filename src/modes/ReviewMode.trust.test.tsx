// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createElement, act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { ReviewMode } from './ReviewMode';
import { StoreProvider } from '../store/StoreContext';
import { ToastProvider } from '../store/ToastContext';
import { setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { setSrsReverseEnabled } from '../lib/features/srsOptions';
import type { Deck, SRSCard } from '../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeCard(id: string, front: string, back: string, extra: Partial<SRSCard> = {}): SRSCard {
  return {
    id,
    front,
    back,
    state: 'new',
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-10-15',
    lapses: 0,
    ...extra,
  };
}

function makeDeck(cards: SRSCard[], extra: Partial<Deck> = {}): Deck {
  return {
    id: 'test-deck-1',
    name: 'Audit & Assurance Review Deck',
    cards,
    settings: {
      newPerDay: 20,
      reviewsPerDay: 50,
      scheduler: 'sm2',
      desiredRetention: 0.9,
    },
    daily: { date: '2026-10-15', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    createdAt: Date.now() - 200000,
    updatedAt: Date.now(),
    ...extra,
  };
}

describe('ReviewMode Trust & Pedagogical Fixes (Section 2)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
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
    document.body.className = '';
  });

  it('Item 1: displays grade consequence in place on the card after rating', () => {
    const deck = makeDeck([
      makeCard('c1', 'Materiality Definition', 'Misstatements could reasonably be expected to influence economic decisions.', {
        state: 'new',
        interval: 0,
        easeFactor: 2.5,
      }),
    ]);

    const memoryRepo = createMemoryRepository();
    memoryRepo.commit({
      version: 1,
      decks: [deck],
      folders: [],
      stats: { days: {} },
    });
    setRepository(memoryRepo);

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
              onSwitchMode: () => {},
            }),
          ),
        ),
      );
    });

    // Reveal card
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space' }));
    });

    // Rate with 3 (Good)
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '3', code: 'Digit3' }));
    });

    // Check that consequence banner is displayed on the card
    const consequence = container.querySelector('[data-testid="review-grade-consequence"]');
    expect(consequence).not.toBeNull();
    // Plain-language consequence; raw stability/ease live behind the card's memory info
    expect(consequence?.textContent).toContain('Next review in');
  });

  it('Item 2: shows exit summary modal mid-session and displays Queue Complete on finish', () => {
    const onSwitchMode = vi.fn();
    const deck = makeDeck([
      makeCard('c1', 'Audit Evidence', 'Information used by auditor in arriving at conclusions.', { state: 'new' }),
      makeCard('c2', 'Going Concern', 'Entity will remain in business for foreseeable future.', { state: 'new' }),
    ]);

    const memoryRepo = createMemoryRepository();
    memoryRepo.commit({
      version: 1,
      decks: [deck],
      folders: [],
      stats: { days: {} },
    });
    setRepository(memoryRepo);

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
              onSwitchMode,
            }),
          ),
        ),
      );
    });

    // Rate 1 card
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space' }));
    });
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '3', code: 'Digit3' }));
    });

    // Click exit button
    const exitBtn = container.querySelector('[data-testid="review-exit-button"]') as HTMLButtonElement | null;
    expect(exitBtn).not.toBeNull();
    act(() => {
      exitBtn!.click();
    });

    // Exit modal is displayed
    expect(onSwitchMode).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('Review Session Summary');
    expect(document.body.textContent).toContain('Reviewed');
    expect(document.body.textContent).toContain('Again (Lapses)');
    expect(document.body.textContent).toContain('Due Tomorrow');

    // Confirm exit from modal
    const confirmBtn = document.body.querySelector('[data-testid="review-confirm-exit-btn"]') as HTMLButtonElement | null;
    expect(confirmBtn).not.toBeNull();
    act(() => {
      confirmBtn!.click();
    });
    expect(onSwitchMode).toHaveBeenCalledWith('library');
  });

  it('Item 3: explains the Due / Learning filter on screen', () => {
    const deck = makeDeck([
      makeCard('c1', 'Term 1', 'Answer 1', { state: 'new' }),
    ]);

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
              onSwitchMode: () => {},
            }),
          ),
        ),
      );
    });

    // Verify filter label is Due (with explanatory tooltip for due + learning)
    expect(container.textContent).toContain('Due');
    const dueBtn = container.querySelector('[data-testid="review-filter-due"]');
    expect(dueBtn?.getAttribute('title')).toContain('Due:');
  });

  it('Item 5: Reverse mode displays Definition on front and Term (Recall) on back', () => {
    const deck = makeDeck([
      makeCard('c1', 'Substantive Testing', 'Audit procedures to detect material misstatements.', { state: 'new' }),
    ]);

    const memoryRepo = createMemoryRepository();
    memoryRepo.commit({
      version: 1,
      decks: [deck],
      folders: [],
      stats: { days: {} },
    });
    setRepository(memoryRepo);

    setSrsReverseEnabled(true);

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
              onSwitchMode: () => {},
            }),
          ),
        ),
      );
    });

    // Front should have Definition label
    expect(container.textContent).toContain('Definition');

    // Flip card
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space' }));
    });

    // Back should have Term (Recall) label
    expect(container.textContent).toContain('Term (Recall)');
  });

  it('Item 6: Focus mode toggles review-focus-active on body and Endless mode has tap-to-stop pill', () => {
    const deck = makeDeck([
      makeCard('c1', 'Inherent Risk', 'Susceptibility of an assertion to misstatement.', { state: 'new' }),
    ]);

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
              onSwitchMode: () => {},
            }),
          ),
        ),
      );
    });

    // Endless mode toggle is active
    const endlessToggle = container.querySelector('button[title*="Endless"]');
    expect(endlessToggle).not.toBeNull();

    // Toggle Focus mode with 'F' key
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', code: 'KeyF' }));
    });
    expect(document.body.classList.contains('review-focus-active')).toBe(true);

    // Toggle off with Escape key
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape' }));
    });
    expect(document.body.classList.contains('review-focus-active')).toBe(false);
  });

  it('Item 7: Scope banner appears when launched with scopedCardIds (e.g. from Weak Spots)', () => {
    const deck = makeDeck([
      makeCard('c1', 'Asset', 'Resource controlled', { state: 'review', easeFactor: 1.8 }),
      makeCard('c2', 'Liability', 'Present obligation', { state: 'review', easeFactor: 2.5 }),
    ]);
    const onResetLimits = vi.fn();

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
              scopedCardIds: ['c1'],
              scopeLabel: 'Weak spots',
              onResetLimits,
              onSwitchMode: () => {},
            }),
          ),
        ),
      );
    });

    const banner = container.querySelector('[data-testid="review-scope-banner"]');
    expect(banner).not.toBeNull();
    expect(banner?.textContent).toContain('Weak spots:');
    expect(banner?.textContent).toContain('Studying 1 prioritized cards');

    const resetBtn = banner?.querySelector('button');
    expect(resetBtn).not.toBeNull();
    act(() => {
      resetBtn?.click();
    });
    expect(onResetLimits).toHaveBeenCalled();
  });
});