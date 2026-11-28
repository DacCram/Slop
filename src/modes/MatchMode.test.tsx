// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

  it('displays SRS notice and high-contrast medal thresholds on start screen', () => {
    const deck = makeDeckWithCards(12);

    act(() => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(MatchMode, { deck }),
        ),
      );
    });

    const srsNotice = container.querySelector('[data-testid="match-srs-notice"]');
    expect(srsNotice).not.toBeNull();
    expect(srsNotice?.textContent).toContain('Games do not write ratings into your spaced-repetition (SRS) schedule');

    // Target medal times are rendered
    expect(container.textContent).toContain('🥈 <26s');
    expect(container.textContent).toContain('🥇 <16s');
    expect(container.textContent).toContain('🥉 <42s');
  });

  it('extracts unique missed cardIds and triggers onPracticeMissedInLearn and onSwitchMode', async () => {
    vi.useFakeTimers();
    const onPracticeMissedInLearn = vi.fn();
    const onSwitchMode = vi.fn();
    const deck = makeDeckWithCards(4);

    act(() => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(MatchMode, {
            deck,
            onPracticeMissedInLearn,
            onSwitchMode,
          }),
        ),
      );
    });

    // Click start game
    const startBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Start game'),
    );
    expect(startBtn).toBeTruthy();
    act(() => {
      startBtn?.click();
    });

    // Find tiles on screen
    const tileButtons = Array.from(container.querySelectorAll('button')).filter((b) =>
      b.title?.startsWith('Term') || b.title?.startsWith('Definition'),
    );
    expect(tileButtons.length).toBeGreaterThanOrEqual(4);

    // Click term 1 and definition 2 (a mismatch!)
    const term1Btn = tileButtons.find((b) => b.title === 'Term 1');
    const def2Btn = tileButtons.find((b) => b.title === 'Definition of term 2');
    expect(term1Btn).toBeTruthy();
    expect(def2Btn).toBeTruthy();

    act(() => {
      term1Btn?.click();
    });
    act(() => {
      def2Btn?.click();
    });

    // Advance timer past flash
    act(() => {
      vi.advanceTimersByTime(500);
    });

    // Now match all pairs to complete game
    for (let i = 1; i <= 4; i++) {
      const t = Array.from(container.querySelectorAll('button')).find((b) => b.title === `Term ${i}`);
      const d = Array.from(container.querySelectorAll('button')).find((b) => b.title === `Definition of term ${i}`);
      if (t && d) {
        act(() => {
          t.click();
        });
        act(() => {
          d.click();
        });
        act(() => {
          vi.advanceTimersByTime(500);
        });
      }
    }

    // Done phase should display missed pairs
    const missedPairsContainer = container.querySelector('[data-testid="match-missed-pairs"]');
    expect(missedPairsContainer).toBeTruthy();

    const studyMissedBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="match-study-missed-pairs"]',
    );
    expect(studyMissedBtn).toBeTruthy();

    act(() => {
      studyMissedBtn?.click();
    });

    expect(onPracticeMissedInLearn).toHaveBeenCalledWith(['c1']);
    expect(onSwitchMode).toHaveBeenCalledWith('learn');
    vi.useRealTimers();
  });

  it('renders long tile definitions without line-clamp ellipsis and opens full selected-tile preview', () => {
    const longDef =
      'Systematic allocation of the depreciable amount of an intangible or tangible fixed asset over its estimated useful economic life ending in full recovery.';
    const cards: SRSCard[] = [
      makeCard('long1', 'Depreciation Expense', longDef),
      makeCard('c2', 'Current Ratio', 'Current assets divided by current liabilities'),
      makeCard('c3', 'Quick Ratio', 'Liquid assets divided by current liabilities'),
      makeCard('c4', 'Working Capital', 'Current assets minus current liabilities'),
      makeCard('c5', 'Gross Margin', 'Net sales minus cost of goods sold'),
      makeCard('c6', 'Net Income', 'Total revenues minus total expenses'),
    ];
    const deck = { ...makeDeckWithCards(6), cards };

    act(() => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(MatchMode, { deck }),
        ),
      );
    });

    const startBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Start'),
    );
    act(() => {
      startBtn?.click();
    });

    const longBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.title === longDef,
    );
    expect(longBtn).toBeTruthy();
    const span = longBtn!.querySelector('span');
    expect(span?.className).not.toContain('line-clamp');
    expect(span?.textContent).toBe(longDef);

    act(() => {
      longBtn!.click();
    });

    const preview = container.querySelector('[data-testid="match-selected-preview"]');
    expect(preview?.textContent).toContain(longDef);
  });
});

