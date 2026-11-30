/**
 * src/lib/crossDeckReview.ts
 * Cross-Deck Mixed Review Engine:
 * Generates a unified, live study queue drawing from all decks,
 * weighted by due-ness and weakness, and interleaved across decks
 * to prevent context blocking (mirroring real mixed exams).
 */

import type { Deck, SRSCard } from '../types';
import { isReviewDue, LEARN_AHEAD_MS } from './sm2';
import { srsToday } from './date';

export interface MixedQueueItem {
  card: SRSCard;
  deck: Deck;
  priorityScore: number;
}

export function isCardReviewDue(card: SRSCard, now = Date.now()): boolean {
  if (card.state === 'learning') {
    return (card.dueAt ?? 0) <= now + LEARN_AHEAD_MS;
  }
  if (card.state === 'review' && card.dueDate) {
    return isReviewDue(card, srsToday(now), now);
  }
  return false;
}

/**
 * Interleaves items by deck ID so that adjacent cards belong to different
 * decks whenever possible, preventing context blocking.
 */
export function interleaveByDeck(items: MixedQueueItem[]): MixedQueueItem[] {
  if (items.length <= 2) return items;

  const result: MixedQueueItem[] = [];
  const remaining = [...items];
  let lastDeckId: string | null = null;

  while (remaining.length > 0) {
    const diffIdx = remaining.findIndex((it) => it.deck.id !== lastDeckId);

    if (diffIdx !== -1) {
      const [chosen] = remaining.splice(diffIdx, 1);
      result.push(chosen);
      lastDeckId = chosen.deck.id;
    } else {
      // All remaining items belong to the same deck
      result.push(...remaining);
      break;
    }
  }

  return result;
}

/**
 * Builds a single cross-deck mixed review queue from all provided decks,
 * weighted by overdue days, lapses, and low ease factors.
 */
export function buildCrossDeckMixedQueue(
  decks: Deck[],
  now = Date.now(),
): MixedQueueItem[] {
  const items: MixedQueueItem[] = [];
  const today = srsToday(now);

  for (const deck of decks) {
    if (deck.isTemporaryExamSet) continue;
    for (const card of deck.cards) {
      if (card.hidden) continue;

      const lapses = card.lapses ?? 0;
      const ease = card.easeFactor ?? 2.5;
      const isDue = isReviewDue(card, today, now);
      const isLearningDue = card.state === 'learning' && (card.dueAt ?? 0) <= now + LEARN_AHEAD_MS;

      // Only include cards that are actually due for review or within the learning learn-ahead window.
      // Lapsed cards scheduled for future days are prioritized when due, never forced into today's queue early.
      if (isDue || isLearningDue) {
        const dueTime = card.dueDate
          ? new Date(card.dueDate).getTime()
          : (card.dueAt ?? now);
        const overdueDays = Math.max(0, (now - dueTime) / 86400000);

        // Priority score formula: overdue time + lapses + ease demotion
        const score = overdueDays * 2.5 + lapses * 3.5 + (2.5 - Math.min(2.5, ease)) * 4;

        items.push({
          card,
          deck,
          priorityScore: score,
        });
      }
    }
  }

  // Rank by highest priority first
  items.sort((a, b) => b.priorityScore - a.priorityScore);

  // Interleave to avoid block study
  return interleaveByDeck(items);
}
