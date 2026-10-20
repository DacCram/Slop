// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MatchMode } from './MatchMode';
import { StoreProvider } from '../store/StoreContext';
import { writeSetting } from '../lib/repo';
import type { Deck, SRSCard } from '../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeCard(id: string, front: string, back: string): SRSCard {
  return {
    id,
    front,
    back,
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-10-16',
    state: 'new',
  };
}

function makeDeckWithCards(count = 12): Deck {
  const cards: SRSCard[] = [];
  for (let i = 1; i <= count; i++) {
    cards.push(makeCard(`c${i}`, `Term ${i}`, `Definition of term ${i}`));
  }
  return {
    id: 'deck-match-test',
    name: 'Accounting Match Deck',
    createdAt: 1000,
    updatedAt: 1000,
    cards,
    settings: { newPerDay: 20, reviewsPerDay: 100 },
    daily: { date: '2026-10-16', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
  };
}

describe('MatchMode Leaderboard Persistence & Level Progression (B1 & B2)', () => {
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
  });

  it('renders MatchMode with level selectors and target times', () => {
    const deck = makeDeckWithCards(16);

    act(() => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(MatchMode, { deck }),
        ),
      );
    });

    // Check level selectors are rendered
    expect(container.textContent).toContain('3 × 4 · 6 pairs');
    expect(container.textContent).toContain('4 × 4 · 8 pairs');
    expect(container.textContent).toContain('Leaderboard · 6 pairs');
    expect(container.textContent).toContain('No scores yet');
  });

  it('persists match scores to repository settings and leaderboard immediately', () => {
    const deck = makeDeckWithCards(12);

    // Seed a score directly in repo settings
    const testScore = { ms: 14200, at: Date.now(), pairs: 6 };
    writeSetting(`recall.match.scores.${deck.id}`, JSON.stringify([testScore]));

    act(() => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(MatchMode, { deck }),
        ),
      );
    });

    // Leaderboard must immediately display the persisted score
    expect(container.textContent).not.toContain('No scores yet');
    expect(container.textContent).toContain('14.2s');
    expect(container.textContent).toContain('1');
  });
});
