import { describe, it, expect } from 'vitest';
import {
  isLeech,
  rankHardestCards,
  getHardestCards,
  isWeakSpotCard,
  getWeakSpotCards,
  estimateWeakSpotFixMinutes,
  formatWeakSpotsNudgeCopy,
  getWeakSpotsNudgeSummary,
} from './weak';
import type { SRSCard } from '../../types';

function createCard(partial: Partial<SRSCard>): SRSCard {
  return {
    id: partial.id ?? 'test-card',
    front: partial.front ?? 'Question',
    back: partial.back ?? 'Answer',
    reps: partial.reps ?? 0,
    interval: partial.interval ?? 0,
    easeFactor: partial.easeFactor ?? 2.5,
    dueDate: partial.dueDate ?? '2026-10-12',
    state: partial.state ?? 'review',
    lapses: partial.lapses ?? 0,
    history: partial.history ?? [],
    ...partial,
  };
}

describe('Weak Spots & Leech Analysis (weak.ts)', () => {
  describe('isLeech(card, threshold = 4)', () => {
    it('returns true when lapses equal or exceed default threshold of 4', () => {
      const card4 = createCard({ lapses: 4 });
      const card5 = createCard({ lapses: 5 });

      expect(isLeech(card4)).toBe(true);
      expect(isLeech(card5)).toBe(true);
    });

    it('returns false when lapses are strictly below default threshold of 4', () => {
      const card3 = createCard({ lapses: 3 });
      const card0 = createCard({ lapses: 0 });
      const cardUndefined = createCard({ lapses: undefined });

      expect(isLeech(card3)).toBe(false);
      expect(isLeech(card0)).toBe(false);
      expect(isLeech(cardUndefined)).toBe(false);
    });

    it('respects a custom threshold', () => {
      const card2 = createCard({ lapses: 2 });
      expect(isLeech(card2, 2)).toBe(true);
      expect(isLeech(card2, 3)).toBe(false);
    });

    it('respects legitimate zero threshold without rejecting 0 as falsy', () => {
      const card0 = createCard({ lapses: 0 });
      expect(isLeech(card0, 0)).toBe(true);
    });
  });

  describe('rankHardestCards(cards) / getHardestCards(cards)', () => {
    it('ranks primarily by lapses descending', () => {
      const cardA = createCard({ id: 'a', lapses: 1, easeFactor: 2.5 });
      const cardB = createCard({ id: 'b', lapses: 5, easeFactor: 2.5 });
      const cardC = createCard({ id: 'c', lapses: 3, easeFactor: 2.5 });

      const ranked = rankHardestCards([cardA, cardB, cardC]);
      expect(ranked.map((c) => c.id)).toEqual(['b', 'c', 'a']);
    });

    it('breaks ties in lapses by lowest ease factor (ascending)', () => {
      const cardA = createCard({ id: 'a', lapses: 3, easeFactor: 2.5 });
      const cardB = createCard({ id: 'b', lapses: 3, easeFactor: 1.4 }); // harder
      const cardC = createCard({ id: 'c', lapses: 3, easeFactor: 1.8 });

      const ranked = rankHardestCards([cardA, cardB, cardC]);
      expect(ranked.map((c) => c.id)).toEqual(['b', 'c', 'a']);
    });

    it('breaks ties in lapses and ease by most recent failure timestamp (descending)', () => {
      // Both have 2 lapses and 2.0 ease
      // Card A failed at t = 1000
      // Card B failed at t = 2000 (more recent failure -> harder/fresher issue)
      const cardA = createCard({
        id: 'a',
        lapses: 2,
        easeFactor: 2.0,
        history: [{ t: 1000, r: 1, ivl: 0, ef: 2.0, s: 'review' }],
      });
      const cardB = createCard({
        id: 'b',
        lapses: 2,
        easeFactor: 2.0,
        history: [{ t: 2000, r: 1, ivl: 0, ef: 2.0, s: 'review' }],
      });

      const ranked = rankHardestCards([cardA, cardB]);
      expect(ranked.map((c) => c.id)).toEqual(['b', 'a']);
    });

    it('prioritizes card with failure over card without failure when lapses and ease tie', () => {
      const cardA = createCard({
        id: 'a',
        lapses: 1,
        easeFactor: 2.0,
        history: [], // no recorded failure timestamp
      });
      const cardB = createCard({
        id: 'b',
        lapses: 1,
        easeFactor: 2.0,
        history: [{ t: 500, r: 1, ivl: 0, ef: 2.0, s: 'review' }],
      });

      const ranked = rankHardestCards([cardA, cardB]);
      expect(ranked.map((c) => c.id)).toEqual(['b', 'a']);
    });

    it('guarantees stable ordering for complete ties', () => {
      const card1 = createCard({ id: 'card-1', lapses: 2, easeFactor: 2.0 });
      const card2 = createCard({ id: 'card-2', lapses: 2, easeFactor: 2.0 });
      const card3 = createCard({ id: 'card-3', lapses: 2, easeFactor: 2.0 });

      const ranked = rankHardestCards([card1, card2, card3]);
      expect(ranked.map((c) => c.id)).toEqual(['card-1', 'card-2', 'card-3']);
    });

    it('correctly identifies most recent failure even when followed by subsequent successful reviews', () => {
      // Card A failed at t = 2000, then passed at t = 3000
      // Card B failed at t = 1000, then passed at t = 3000
      // A's failure is more recent (2000 > 1000)
      const cardA = createCard({
        id: 'a',
        lapses: 2,
        easeFactor: 2.0,
        history: [
          { t: 2000, r: 1, ivl: 0, ef: 2.0, s: 'review' },
          { t: 3000, r: 3, ivl: 1, ef: 2.0, s: 'learning' },
        ],
      });
      const cardB = createCard({
        id: 'b',
        lapses: 2,
        easeFactor: 2.0,
        history: [
          { t: 1000, r: 1, ivl: 0, ef: 2.0, s: 'review' },
          { t: 3000, r: 3, ivl: 1, ef: 2.0, s: 'learning' },
        ],
      });

      const ranked = rankHardestCards([cardB, cardA]);
      expect(ranked.map((c) => c.id)).toEqual(['a', 'b']);
    });

    it('supports limiting the result size', () => {
      const cards = [
        createCard({ id: '1', lapses: 5 }),
        createCard({ id: '2', lapses: 4 }),
        createCard({ id: '3', lapses: 3 }),
        createCard({ id: '4', lapses: 2 }),
      ];

      const top2 = rankHardestCards(cards, 2);
      expect(top2.map((c) => c.id)).toEqual(['1', '2']);
    });

    it('does not mutate the input array', () => {
      const cards = [
        createCard({ id: '1', lapses: 1 }),
        createCard({ id: '2', lapses: 5 }),
      ];
      const originalCopy = [...cards];

      rankHardestCards(cards);
      expect(cards).toEqual(originalCopy);
    });

    it('aliases getHardestCards to rankHardestCards', () => {
      const cards = [
        createCard({ id: '1', lapses: 1 }),
        createCard({ id: '2', lapses: 5 }),
      ];

      expect(getHardestCards(cards)).toEqual(rankHardestCards(cards));
    });

    it('handles empty cards array without error', () => {
      expect(rankHardestCards([])).toEqual([]);
    });

    it('ranks cards by multi-signal failures: testMisses, gameMisses, and review lapses', () => {
      const cardTestFails = createCard({ id: 'test-fails', lapses: 0, testMisses: 4 });
      const cardGameFails = createCard({ id: 'game-fails', lapses: 0, gameMisses: 2 });
      const cardReviewLapses = createCard({ id: 'review-lapses', lapses: 3 });
      const cardFresh = createCard({ id: 'fresh', lapses: 0 });

      const ranked = rankHardestCards([cardFresh, cardGameFails, cardTestFails, cardReviewLapses]);
      expect(ranked.map((c) => c.id)).toEqual(['test-fails', 'review-lapses', 'game-fails', 'fresh']);
    });
  });

  describe('isLeech with multi-signal failure integration', () => {
    it('flags cards with high test misses as leeches even if card.lapses is 0', () => {
      const card = createCard({ lapses: 0, testMisses: 4 });
      expect(isLeech(card)).toBe(true);
    });

    it('flags cards with aggregated review failures in history as leeches', () => {
      const card = createCard({
        lapses: 0,
        history: [
          { t: 100, r: 1, ivl: 0, ef: 2.5, s: 'learning' },
          { t: 200, r: 1, ivl: 0, ef: 2.5, s: 'learning' },
          { t: 300, r: 1, ivl: 0, ef: 2.5, s: 'learning' },
          { t: 400, r: 1, ivl: 0, ef: 2.5, s: 'learning' },
        ],
      });
      expect(isLeech(card)).toBe(true);
    });
  });

  describe('isWeakSpotCard and getWeakSpotCards', () => {
    it('returns false for fresh cards with 0 lapses and default 2.5 ease', () => {
      const card = createCard({ lapses: 0, easeFactor: 2.5 });
      expect(isWeakSpotCard(card)).toBe(false);
    });

    it('returns true for cards with test misses or game misses or low ease', () => {
      expect(isWeakSpotCard(createCard({ testMisses: 1 }))).toBe(true);
      expect(isWeakSpotCard(createCard({ gameMisses: 1 }))).toBe(true);
      expect(isWeakSpotCard(createCard({ easeFactor: 2.1 }))).toBe(true);
    });

    it('getWeakSpotCards returns only genuine weak spots and excludes pristine cards', () => {
      const fresh1 = createCard({ id: 'fresh1', lapses: 0, easeFactor: 2.5 });
      const fresh2 = createCard({ id: 'fresh2', lapses: 0, easeFactor: 2.5 });
      const weak1 = createCard({ id: 'weak1', lapses: 2, easeFactor: 2.5 });
      const weak2 = createCard({ id: 'weak2', testMisses: 3, easeFactor: 2.5 });

      const result = getWeakSpotCards([fresh1, weak1, fresh2, weak2]);
      expect(result.map((c) => c.id)).toEqual(['weak2', 'weak1']);
    });

    it('getWeakSpotCards returns empty array when all cards are pristine', () => {
      const fresh1 = createCard({ id: 'fresh1', lapses: 0, easeFactor: 2.5 });
      const fresh2 = createCard({ id: 'fresh2', lapses: 0, easeFactor: 2.5 });

      expect(getWeakSpotCards([fresh1, fresh2])).toEqual([]);
    });
  });

  describe('Weak Spots Nudge Summary & Copy (Item 18)', () => {
    it('formats singular and plural nudge copy with a middot and zero em dashes', () => {
      expect(formatWeakSpotsNudgeCopy(3, 5)).toBe('3 cards need attention · 5 min fix');
      expect(formatWeakSpotsNudgeCopy(1, 2)).toBe('1 card needs attention · 2 min fix');
      expect(formatWeakSpotsNudgeCopy(3)).toBe('3 cards need attention · 5 min fix');
      expect(formatWeakSpotsNudgeCopy(3)).not.toContain('\u2014');
    });

    it('estimates fix duration in minutes from weak spot count', () => {
      expect(estimateWeakSpotFixMinutes(0)).toBe(0);
      expect(estimateWeakSpotFixMinutes(1)).toBe(2);
      expect(estimateWeakSpotFixMinutes(3)).toBe(5);
    });

    it('computes getWeakSpotsNudgeSummary from cards using rankHardestCards and isLeech', () => {
      const cards = [
        createCard({ id: 'fresh', lapses: 0, easeFactor: 2.5 }),
        createCard({ id: 'w1', lapses: 5, easeFactor: 1.8 }), // leech
        createCard({ id: 'w2', testMisses: 2, easeFactor: 2.2 }),
        createCard({ id: 'w3', gameMisses: 1, easeFactor: 2.4 }),
      ];

      const summary = getWeakSpotsNudgeSummary(cards);
      expect(summary.count).toBe(3);
      expect(summary.leechCount).toBe(1);
      expect(summary.minutes).toBe(5);
      expect(summary.copy).toBe('3 cards need attention · 5 min fix');
      expect(summary.cards.map((c) => c.id)).toEqual(['w1', 'w2', 'w3']);
    });
  });
});
