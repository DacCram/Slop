/**
 * src/lib/warmup.ts
 * Daily Warm-Up Retrieval Starter:
 * A 2-minute, ~8-card mixed retrieval session selecting the oldest-due
 * and weakest cards across all decks. Lowest-possible activation energy
 * on low-motivation days; counts toward the daily goal.
 */

import type { Deck, SRSCard } from '../types';
import { isReviewDue } from './sm2';
import { srsToday } from './date';
import { readSetting, writeSetting } from './repo';

export const WARM_UP_CARD_COUNT = 8;

export function isWarmUpCandidateDue(card: SRSCard, now = Date.now()): boolean {
  if (card.due) {
    const t = new Date(card.due).getTime();
    if (!isNaN(t)) return t <= now;
  }
  if (card.dueDate) {
    const t = new Date(card.dueDate).getTime();
    if (!isNaN(t)) return t <= now;
  }
  return false;
}

export interface WarmUpCardItem {
  card: SRSCard;
  deckId: string;
  deckTitle: string;
  reason: 'weakest' | 'oldest-due' | 'refresher';
  priorityScore: number;
}

/**
 * Selects ~8 cards prioritized by weakness (high lapses, low ease)
 * and oldest due dates. Falls back to available cards if few due cards exist.
 */
export function selectWarmUpCards(
  decks: Deck[],
  count = WARM_UP_CARD_COUNT,
  now = Date.now(),
): WarmUpCardItem[] {
  const allCandidates: WarmUpCardItem[] = [];

  for (const deck of decks) {
    for (const card of deck.cards) {
      if (card.hidden) continue;

      const lapses = card.lapses ?? 0;
      const ease = card.easeFactor ?? 2.5;
      const isDue = isWarmUpCandidateDue(card, now);
      const dueTime = card.due
        ? new Date(card.due).getTime()
        : card.dueDate
        ? new Date(card.dueDate).getTime()
        : now;
      const overdueHours = isDue ? Math.max(0, (now - dueTime) / (1000 * 60 * 60)) : 0;

      let reason: 'weakest' | 'oldest-due' | 'refresher' = 'refresher';
      if (lapses > 0 || ease < 2.3) {
        reason = 'weakest';
      } else if (isDue) {
        reason = 'oldest-due';
      }

      // Priority score: high weakness + long overdue
      const weaknessWeight = lapses * 4 + (2.5 - Math.min(2.5, ease)) * 5;
      const overdueWeight = isDue ? 10 + Math.min(30, overdueHours / 12) : 0;
      const priorityScore = weaknessWeight + overdueWeight;

      allCandidates.push({
        card,
        deckId: deck.id,
        deckTitle: deck.title,
        reason,
        priorityScore,
      });
    }
  }

  // Sort descending by priority score
  allCandidates.sort((a, b) => b.priorityScore - a.priorityScore);

  return allCandidates.slice(0, count);
}

/**
 * Records completed warm-up cards towards today's study count
 * so it immediately counts toward the daily habit goal and streak.
 */
export function recordWarmUpCompletion(cardsCompleted: number, now = Date.now()): number {
  if (cardsCompleted <= 0) return 0;

  const todayKey = srsToday(now);
  const countKey = `recall.study.count.${todayKey}`;
  const currentCount = parseInt(readSetting(countKey) || '0', 10);
  const newCount = currentCount + cardsCompleted;
  writeSetting(countKey, String(newCount));

  return newCount;
}
