/**
 * src/lib/cramMode.ts
 * Cram / Exam-Eve High-Intensity Drill Engine:
 * When an exam target is set, generates a high-urgency drill queue
 * over weak spots and practice test misses with an actionable countdown header.
 * Zero em dashes allowed in UI copy.
 */

import type { SRSCard } from '../types';
import { isCardReviewDue } from './crossDeckReview';

export const DEFAULT_CRAM_MAX_CARDS = 40;

export interface CramScoredCard {
  card: SRSCard;
  score: number;
  reason: 'test-miss' | 'lapse' | 'due' | 'weak';
}

/**
 * Builds the high-intensity cram queue prioritizing test misses, review lapses,
 * overdue cards, and lowest ease factors.
 */
export function buildExamCramQueue(
  cards: SRSCard[],
  maxCards = DEFAULT_CRAM_MAX_CARDS,
  now = Date.now(),
): CramScoredCard[] {
  const scored: CramScoredCard[] = [];

  for (const card of cards) {
    if (card.hidden) continue;

    const testMisses = card.testMisses ?? 0;
    const lapses = card.lapses ?? 0;
    const gameMisses = card.gameMisses ?? 0;
    const ease = card.easeFactor ?? 2.5;
    const isDue = isCardReviewDue(card, now);

    // Primary reason tag for badge rendering
    let reason: 'test-miss' | 'lapse' | 'due' | 'weak' = 'weak';
    if (testMisses > 0) {
      reason = 'test-miss';
    } else if (lapses > 0) {
      reason = 'lapse';
    } else if (isDue) {
      reason = 'due';
    }

    // Urgency score calculation
    const testMissWeight = testMisses * 15;
    const lapseWeight = lapses * 10;
    const easeWeight = (2.5 - Math.min(2.5, ease)) * 8;
    const gameWeight = gameMisses * 5;
    const dueWeight = isDue ? 20 : 0;

    const totalScore = testMissWeight + lapseWeight + easeWeight + gameWeight + dueWeight;

    // Only include cards with some urgency or review need
    if (totalScore > 0 || isDue || card.state === 'learning') {
      scored.push({
        card,
        score: totalScore,
        reason,
      });
    }
  }

  // Sort descending by urgency score
  scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, maxCards);
}

/**
 * Formats the actionable countdown header:
 * e.g. "Exam in 3 days: 40 priority cards"
 * No em dashes permitted.
 */
export function formatExamCramHeader(
  daysRemaining: number,
  cardCount: number,
  examName?: string,
): string {
  const prefix = examName ? `${examName} · ` : '';

  if (daysRemaining <= 0) {
    return `${prefix}Exam today: ${cardCount} priority cards`;
  }
  if (daysRemaining === 1) {
    return `${prefix}Exam tomorrow: ${cardCount} priority cards`;
  }
  return `${prefix}Exam in ${daysRemaining} days: ${cardCount} priority cards`;
}
