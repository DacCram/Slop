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
import { sm2EaseToFsrsDifficulty } from '../fsrs';

/**
 * Extracts the timestamp of the most recent failure (rating 1, "Again") from card review history.
 * Returns 0 if the card has never failed or history is empty.
 */
export function getMostRecentFailureTime(card: SRSCard): number {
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
 * Computes total failure count combining:
 * 1. SM-2 review lapses (card.lapses)
 * 2. Practice Test misses (card.testMisses)
 * 3. Games / Learn mode misses (card.gameMisses)
 * 4. Ratings with r === 1 in card review history
 */
export function getCardTotalFailures(
  card: Pick<SRSCard, 'lapses' | 'history' | 'testMisses' | 'gameMisses'>,
): number {
  const lapses = card.lapses ?? 0;
  const testMisses = card.testMisses ?? 0;
  const gameMisses = card.gameMisses ?? 0;
  let historyAgains = 0;
  if (card.history && card.history.length > 0) {
    for (const entry of card.history) {
      if (entry.r === 1) historyAgains++;
    }
  }
  return Math.max(lapses, historyAgains) + testMisses + gameMisses;
}

/**
 * Determines whether a card is a "leech" (a card with persistent memory lapses or failures).
 * Default threshold is 4 total failures, with support for custom thresholds.
 */
export function isLeech(
  card: Pick<SRSCard, 'lapses' | 'history' | 'testMisses' | 'gameMisses'>,
  threshold: number = 4,
): boolean {
  const lapses = card.lapses ?? 0;
  if (lapses >= threshold) return true;
  const total = getCardTotalFailures(card);
  return total >= threshold;
}

/**
 * Determines whether a card qualifies as a genuine "Weak Spot".
 * Under SM-2: failures > 0 or ease < 2.30.
 * Under FSRS: failures > 0 or difficulty > 6.0.
 */
export function isWeakSpotCard(card: SRSCard, scheduler: 'sm2' | 'fsrs' = 'sm2'): boolean {
  if (getCardTotalFailures(card) > 0) return true;
  if (scheduler === 'fsrs') {
    const diff = card.fsrs?.difficulty ?? sm2EaseToFsrsDifficulty(card.easeFactor ?? 2.5);
    if (diff > 6.0) return true;
  } else {
    if ((card.easeFactor ?? 2.5) < 2.3) return true;
  }
  if (card.state === 'learning' && (card.step ?? 0) > 0) return true;
  return false;
}

/**
 * Ranks flashcards in order of difficulty:
 *   1. Total failures descending (lapses + testMisses + gameMisses + review failures)
 *   2. SM-2: Lowest ease factor ascending. FSRS: Highest difficulty descending / lowest stability.
 *   3. Most recent failure timestamp descending (recent failure = fresher difficulty)
 *   4. Stable ordering for ties (preserves original input position)
 */
export function rankHardestCards(cards: SRSCard[], limit?: number, scheduler: 'sm2' | 'fsrs' = 'sm2'): SRSCard[] {
  if (!Array.isArray(cards) || cards.length === 0) {
    return [];
  }

  // Tag items with originalIndex for guaranteed cross-engine stability
  const indexed = cards.map((card, index) => ({
    card,
    index,
    failures: getCardTotalFailures(card),
    ease: card.easeFactor ?? 2.5,
    difficulty: card.fsrs?.difficulty ?? sm2EaseToFsrsDifficulty(card.easeFactor ?? 2.5),
    stability: card.fsrs?.stability ?? card.interval,
    recentFailure: getMostRecentFailureTime(card),
  }));

  indexed.sort((a, b) => {
    // 1. Failures descending (more failures first)
    if (b.failures !== a.failures) {
      return b.failures - a.failures;
    }

    if (scheduler === 'fsrs') {
      // 2. FSRS difficulty descending (harder difficulty first)
      if (Math.abs(b.difficulty - a.difficulty) > 0.001) {
        return b.difficulty - a.difficulty;
      }
      // Stability ascending (lower stability first)
      if (Math.abs(a.stability - b.stability) > 0.001) {
        return a.stability - b.stability;
      }
    } else {
      // 2. Lowest ease factor ascending (lower ease first)
      if (Math.abs(a.ease - b.ease) > 0.0001) {
        return a.ease - b.ease;
      }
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

/**
 * Retrieves only genuinely struggling cards (isWeakSpotCard === true), ranked by difficulty.
 */
export function getWeakSpotCards(cards: SRSCard[], limit?: number, scheduler: 'sm2' | 'fsrs' = 'sm2'): SRSCard[] {
  const weak = cards.filter((c) => isWeakSpotCard(c, scheduler));
  return rankHardestCards(weak, limit, scheduler);
}

/** Alias for rankHardestCards */
export const getHardestCards = rankHardestCards;

export interface WeakSpotsNudgeSummary {
  count: number;
  leechCount: number;
  minutes: number;
  cards: SRSCard[];
  copy: string;
}

/**
 * Estimates the study minutes needed to drill and fix N weak-spot cards (~90s per card, min 1 min when count > 0).
 * For example, 3 cards -> Math.ceil(3 * 1.5) = 5 minutes ("3 cards need attention · 5 min fix").
 */
export function estimateWeakSpotFixMinutes(count: number): number {
  const safeCount = Math.max(0, Math.round(count));
  if (safeCount === 0) return 0;
  return Math.max(1, Math.ceil(safeCount * 1.5));
}

/**
 * Formats the Weak Spots Nudge copy using a middot and zero em dashes:
 * "${count} ${count === 1 ? 'card needs' : 'cards need'} attention · ${minutes} min fix"
 */
export function formatWeakSpotsNudgeCopy(
  count: number,
  minutes: number = estimateWeakSpotFixMinutes(count),
): string {
  const safeCount = Math.max(0, Math.round(count));
  const safeMinutes = Math.max(0, Math.round(minutes));
  return `${safeCount} ${safeCount === 1 ? 'card needs' : 'cards need'} attention · ${safeMinutes} min fix`;
}

/**
 * Computes the Weak Spots Nudge summary from a collection of cards.
 */
export function getWeakSpotsNudgeSummary(
  cards: SRSCard[],
  limit?: number,
): WeakSpotsNudgeSummary {
  const allWeakCards = getWeakSpotCards(cards);
  const count = allWeakCards.length;
  const weakCards = typeof limit === 'number' && limit > 0 ? allWeakCards.slice(0, limit) : allWeakCards;
  const leechCount = allWeakCards.filter((c) => isLeech(c)).length;
  const minutes = estimateWeakSpotFixMinutes(count);
  const copy = formatWeakSpotsNudgeCopy(count, minutes);
  return {
    count,
    leechCount,
    minutes,
    cards: weakCards,
    copy,
  };
}
