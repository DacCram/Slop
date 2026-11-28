// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ReviewMode } from './ReviewMode';
import type { Deck } from '../types';
import { setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { StoreProvider } from '../store/StoreContext';
import { ToastProvider } from '../store/ToastContext';
import { setSrsReverseEnabled, setSrsTypeInEnabled } from '../lib/features/srsOptions';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('ReviewMode - SRS Card Options (Reverse Mode & Type-In Answer)', () => {
  let container: HTMLDivElement;
  let root: Root;

  const sampleDeck: Deck = {
    id: 'deck-accounting',
    name: 'Financial Accounting',
    createdAt: 1000,
    updatedAt: 1000,
    settings: {
      newPerDay: 20,
      reviewsPerDay: 50,
    },
    daily: { date: '2026-10-10', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      {
        id: 'c1',
        front: 'What is a Debit balance on a Bank account?',
        back: 'An asset representing cash in the bank',
        reps: 1,
        interval: 1,
        easeFactor: 2.5,
        dueDate: '2026-10-10',
        state: 'review',
      },
    ],
  };

  beforeEach(() => {
    const memoryRepo = createMemoryRepository();
    memoryRepo.commit({
      version: 1,
      decks: [sampleDeck],
      folders: [],
      stats: { days: {} },
    });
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

  const renderWithProviders = (deck: Deck) => {
    return createElement(
      ToastProvider,
      null,
      createElement(
        StoreProvider,
        null,
        createElement(ReviewMode, {
          deck,
          onSwitchMode: () => {},
        })
      )
    );
  };

  it('renders standard question on front when reverse mode is off', () => {
    setSrsReverseEnabled(false);
    act(() => {
      root.render(renderWithProviders(sampleDeck));
    });

    const text = container.textContent || '';
    expect(text).toContain('What is a Debit balance on a Bank account?');
  });

  it('swaps prompt to answer on front when reverse mode is enabled', () => {
    setSrsReverseEnabled(true);
    act(() => {
      root.render(renderWithProviders(sampleDeck));
    });

    const text = container.textContent || '';
    expect(text).toContain('An asset representing cash in the bank');
    expect(text).toContain('Reverse');
  });

  it('renders type-in answer input field when type-in mode is enabled', () => {
    setSrsReverseEnabled(false);
    setSrsTypeInEnabled(true);
    act(() => {
      root.render(renderWithProviders(sampleDeck));
    });

    const input = container.querySelector('input[placeholder="Type answer to check..."]') as HTMLInputElement;
    expect(input).not.toBeNull();
  });

  it('hides promptContext on the flipped side in reverse mode', () => {
    setSrsReverseEnabled(true);
    act(() => {
      root.render(renderWithProviders(sampleDeck));
    });

    // Flip the card
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space' }));
    });

    // Back face should NOT render the top promptContext in reverse mode
    const topPrompt = container.querySelector('p[data-selectable-text="true"]');
    expect(topPrompt).toBeNull();
  });

  it('displays filter description queue total = due + learning + new', () => {
    act(() => {
      root.render(renderWithProviders(sampleDeck));
    });
    const allFilterBtn = container.querySelector('[data-testid="review-filter-all"]') as HTMLButtonElement | null;
    expect(allFilterBtn).not.toBeNull();
    expect(allFilterBtn?.title).toBe('queue total = due + learning + new');
  });
});
