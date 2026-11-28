import { describe, expect, it } from 'vitest';
import type { Deck, SRSCard } from '../types';
import {
  buildCrossDeckMixedQueue,
  interleaveByDeck,
  type MixedQueueItem,
} from './crossDeckReview';
import { addDays, srsToday } from './date';

function makeCard(
  id: string,
  opts: { lapses?: number; ease?: number; dueDate?: string; state?: SRSCard['state'] } = {},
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
    dueDate: opts.dueDate ?? new Date(Date.now() - 86400000).toISOString().slice(0, 10),
    createdAt: Date.now(),
  };
}

function makeDeck(id: string, name: string, cards: SRSCard[] = []): Deck {
  return {
    id,
    name,
    title: name,
    cards,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-24', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

describe('Cross-Deck Mixed Review Engine (crossDeckReview.ts)', () => {
  it('interleaves cards by deck to prevent context blocking', () => {
    const deckA = makeDeck('deck-a', 'Deck A');
    const deckB = makeDeck('deck-b', 'Deck B');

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
    const deck1 = makeDeck('d1', 'Taxation', [
      makeCard('tax-due', { dueDate: new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10) }),
      makeCard('tax-fresh', { dueDate: addDays(srsToday(), 2) }),
    ]);

    const deck2 = makeDeck('d2', 'Audit', [
      makeCard('audit-weak', { lapses: 4, ease: 1.7 }),
    ]);

    const queue = buildCrossDeckMixedQueue([deck1, deck2]);
    const cardIds = queue.map((q) => q.card.id);

    expect(cardIds).toContain('tax-due');
    expect(cardIds).toContain('audit-weak');
    expect(cardIds).not.toContain('tax-fresh');
  });

  it('does not re-queue lapsed cards that are already scheduled for a future day', () => {
    const futureDue = addDays(srsToday(), 3);
    const deck = makeDeck('d1', 'Audit', [
      makeCard('lapsed-but-scheduled', { lapses: 2, ease: 1.9, dueDate: futureDue, state: 'review' }),
    ]);

    const queue = buildCrossDeckMixedQueue([deck]);
    expect(queue).toHaveLength(0);
  });
});
