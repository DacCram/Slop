import { describe, expect, it } from 'vitest';
import type { Deck, SRSCard } from '../types';
import {
  buildCrossDeckMixedQueue,
  interleaveByDeck,
  type MixedQueueItem,
} from './crossDeckReview';

function makeCard(
  id: string,
  opts: { lapses?: number; ease?: number; due?: string; state?: SRSCard['state'] } = {},
): SRSCard {
  return {
    id,
    front: `Prompt ${id}`,
    back: `Answer ${id}`,
    reps: 1,
    lapses: opts.lapses ?? 0,
    interval: 1,
    easeFactor: opts.ease ?? 2.5,
    state: opts.state ?? 'review',
    due: opts.due ?? new Date(Date.now() - 86400000).toISOString(),
    createdAt: new Date().toISOString(),
  };
}

describe('Cross-Deck Mixed Review Engine (crossDeckReview.ts)', () => {
  it('interleaves cards by deck to prevent context blocking', () => {
    const deckA: Deck = { id: 'deck-a', title: 'Deck A', cards: [], createdAt: '' };
    const deckB: Deck = { id: 'deck-b', title: 'Deck B', cards: [], createdAt: '' };

    const items: MixedQueueItem[] = [
      { card: makeCard('a1'), deck: deckA, priorityScore: 10 },
      { card: makeCard('a2'), deck: deckA, priorityScore: 9 },
      { card: makeCard('b1'), deck: deckB, priorityScore: 8 },
      { card: makeCard('b2'), deck: deckB, priorityScore: 7 },
    ];

    const interleaved = interleaveByDeck(items);
    const deckIds = interleaved.map((it) => it.deck.id);

    expect(deckIds).toEqual(['deck-a', 'deck-b', 'deck-a', 'deck-b']);
  });

  it('builds a mixed queue prioritizing overdue and weak cards across all decks', () => {
    const deck1: Deck = {
      id: 'd1',
      title: 'Taxation',
      createdAt: '',
      cards: [
        makeCard('tax-due', { due: new Date(Date.now() - 3 * 86400000).toISOString() }),
        makeCard('tax-fresh', { due: new Date(Date.now() + 86400000).toISOString() }),
      ],
    };

    const deck2: Deck = {
      id: 'd2',
      title: 'Audit',
      createdAt: '',
      cards: [
        makeCard('audit-weak', { lapses: 4, ease: 1.7 }),
      ],
    };

    const queue = buildCrossDeckMixedQueue([deck1, deck2]);
    const cardIds = queue.map((q) => q.card.id);

    expect(cardIds).toContain('tax-due');
    expect(cardIds).toContain('audit-weak');
    expect(cardIds).not.toContain('tax-fresh');
  });
});
