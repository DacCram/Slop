/**
 * src/lib/features/weak.ts
 * Weak spots and leech identification for spaced repetition cards.
 *
 * Provides:
 * - isLeech: flags cards that repeatedly lapse (default >= 4 lapses).
 * - rankHardestCards / getHardestCards: ranks cards by lapses (descending),
 *   then lowest easeFactor (ascending), then most recent failure timestamp (descending),
 *   with guaranteed stable tie-breaking.
 */

import type { SRSCard } from '../../types';

/**
 * Determines whether a card is a "leech" (a card with persistent memory lapses).
 * Default threshold is 4 lapses, as standard in Anki/SM-2 ecosystems.
 */
export function isLeech(card: Pick<SRSCard, 'lapses'>, threshold: number = 4): boolean {
  const lapses = card.lapses ?? 0;
  return lapses >= threshold;
}

/**
 * Extracts the timestamp of the most recent failure (rating 1, "Again") from card review history.
 * Returns 0 if the card has never failed or history is empty.
 */
function getMostRecentFailureTime(card: SRSCard): number {
  if (!card.history || card.history.length === 0) return 0;
  let maxTime = 0;
  for (const entry of card.history) {
    if (entry.r === 1 && entry.t > maxTime) {
      maxTime = entry.t;
    }
  }
  return maxTime;
}

/**
 * Ranks flashcards in order of difficulty:
 *   1. Lapses (descending: more lapses = harder)
 *   2. Ease factor (ascending: lower ease = harder)
 *   3. Most recent failure timestamp (descending: recent failure = fresher difficulty)
 *   4. Stable ordering for ties (preserves original input position)
 *
 * @param cards Array of SRSCard items to rank (never mutated)
 * @param limit Optional maximum number of cards to return
 * @returns Ranked array of cards
 */
export function rankHardestCards(cards: SRSCard[], limit?: number): SRSCard[] {
  if (!Array.isArray(cards) || cards.length === 0) {
    return [];
  }

  // Tag items with originalIndex for guaranteed cross-engine stability
  const indexed = cards.map((card, index) => ({
    card,
    index,
    lapses: card.lapses ?? 0,
    ease: card.easeFactor ?? 2.5,
    recentFailure: getMostRecentFailureTime(card),
  }));

  indexed.sort((a, b) => {
    // 1. Lapses descending (more lapses first)
    if (b.lapses !== a.lapses) {
      return b.lapses - a.lapses;
    }

    // 2. Lowest ease factor ascending (lower ease first)
    if (Math.abs(a.ease - b.ease) > 0.0001) {
      return a.ease - b.ease;
    }

    // 3. Most recent failure timestamp descending (newer failures first)
    if (b.recentFailure !== a.recentFailure) {
      return b.recentFailure - a.recentFailure;
    }

    // 4. Stable tie-break by original array position
    return a.index - b.index;
  });

  const sortedCards = indexed.map((item) => item.card);

  if (typeof limit === 'number' && limit >= 0) {
    return sortedCards.slice(0, limit);
  }

  return sortedCards;
}

/** Alias for rankHardestCards */
export const getHardestCards = rankHardestCards;
