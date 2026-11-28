// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('framer-motion', async () => {
  const actual = await vi.importActual<typeof import('framer-motion')>('framer-motion');
  return {
    ...actual,
    AnimatePresence: ({ children }: { children: unknown }) => children,
  };
});
import { ReviewMode } from './ReviewMode';
import { StoreProvider } from '../store/StoreContext';
import { ToastProvider } from '../store/ToastContext';
import { setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { pickNextDeckCard } from '../lib/counts';
import { mulberry32, shuffle } from '../lib/util';
import type { AppData, Deck, SRSCard } from '../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeCard(id: string, front: string, state: SRSCard['state'], overrides: Partial<SRSCard> = {}): SRSCard {
  return {
    id,
    front,
    back: `Answer for ${front}`,
    reps: state === 'new' ? 0 : 2,
    interval: state === 'review' ? 5 : 0,
    easeFactor: 2.5,
    dueDate: '2026-11-17',
    state,
    lapses: 0,
    ...overrides,
  };
}

describe('ReviewMode true shuffle, unshuffle, and re-shuffle', () => {
  let container: HTMLDivElement;
  let root: Root;

  const cards: SRSCard[] = [
    makeCard('c1', 'Q1 Learning', 'learning', { dueAt: 100 }),
    makeCard('c2', 'Q2 Review', 'review', { dueDate: '2026-11-16' }),
    makeCard('c3', 'Q3 New', 'new'),
    makeCard('c4', 'Q4 New', 'new'),
    makeCard('c5', 'Q5 New', 'new'),
    makeCard('c6', 'Q6 New', 'new'),
    makeCard('c7', 'Q7 New', 'new'),
    makeCard('c8', 'Q8 New', 'new'),
  ];

  const deck: Deck = {
    id: 'deck-shuffle',
    name: 'Shuffle Test Deck',
    createdAt: 1000,
    updatedAt: 1000,
    cards,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-11-17', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
  };

  beforeEach(() => {
    const repo = createMemoryRepository();
    const data: AppData = { version: 1, decks: [deck], folders: [], stats: { days: {} } };
    repo.commit(data);
    setRepository(repo);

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

  it('pickNextDeckCard with shuffle=true mixes learning, review, and new cards in deck order without re-shuffling', () => {
    const shuffledCards = shuffle(cards, mulberry32(42));
    const shuffledDeck: Deck = { ...deck, cards: shuffledCards };

    const first = pickNextDeckCard(shuffledDeck, { now: 1000, shuffle: true });
    expect(first?.id).toBe(shuffledCards[0].id);

    // Calling again with same deck returns the exact same card (deterministic, no Math.random re-shuffle)
    const repeat = pickNextDeckCard(shuffledDeck, { now: 1000, shuffle: true });
    expect(repeat?.id).toBe(first?.id);

    // Skipping first advances to shuffledCards[1] regardless of state bucket
    const second = pickNextDeckCard(shuffledDeck, { now: 1000, shuffle: true, avoidCardId: first?.id });
    expect(second?.id).toBe(shuffledCards[1].id);
  });

  it('shuffles, unshuffles back to canonical order, and re-shuffles to a different order even when revealed', async () => {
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
              onSwitchMode: vi.fn(),
            }),
          ),
        ),
      );
    });

    // Initial unshuffled canonical first card is Q1 Learning
    expect(container.textContent).toContain('Q1 Learning');

    // Reveal the card first (previously broke shuffle toggle!)
    const showAnswerBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.toLowerCase().includes('show answer'),
    ) as HTMLButtonElement;
    expect(showAnswerBtn).toBeTruthy();
    act(() => {
      showAnswerBtn.click();
    });

    const shuffleBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.getAttribute('aria-label')?.includes('Shuffle'),
    ) as HTMLButtonElement;
    expect(shuffleBtn).toBeTruthy();

    // 1. Shuffle ON -> moves off Q1 Learning
    act(() => {
      shuffleBtn.click();
    });
    expect(container.textContent).not.toContain('Q1 Learning');

    // 2. Unshuffle -> returns to canonical Q1 Learning
    act(() => {
      shuffleBtn.click();
    });
    expect(container.textContent).toContain('Q1 Learning');

    // 3. Re-shuffle -> moves to a shuffled card again (different seed)
    act(() => {
      shuffleBtn.click();
    });
    expect(container.textContent).not.toContain('Q1 Learning');

    // 4. Unshuffle again -> still returns to canonical Q1 Learning
    act(() => {
      shuffleBtn.click();
    });
    expect(container.textContent).toContain('Q1 Learning');
  });
});
