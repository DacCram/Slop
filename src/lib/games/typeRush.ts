/**
 * src/lib/games/typeRush.ts
 * Type Rush Game Engine:
 * Falling definitions where the player types the matching term against the clock.
 * Graded by the accounting-tolerant fuzzy grader.
 * Core verb: active typed recall.
 */

import type { SRSCard } from '../../types';
import { checkWrittenAnswer } from '../studyQuestions';
import { readSetting, writeSetting } from '../repo';

export interface FallingItem {
  id: string;
  cardId: string;
  definition: string;
  term: string;
  y: number; // 0 (top) to 100 (bottom)
  speed: number; // % per second
}

export interface TypeRushState {
  score: number;
  streak: number;
  multiplier: number;
  lives: number;
  wave: number;
  isGameOver: boolean;
  activeItems: FallingItem[];
}

export const BEST_SCORE_KEY = 'recall.typerush.bestScore';

export function getBestTypeRushScore(): number {
  const val = readSetting(BEST_SCORE_KEY);
  return val ? parseInt(val, 10) || 0 : 0;
}

export function saveBestTypeRushScore(score: number): void {
  const current = getBestTypeRushScore();
  if (score > current) {
    writeSetting(BEST_SCORE_KEY, String(score));
  }
}

/**
 * Creates a new falling item from an SRS card.
 * Definition falls, term must be typed.
 */
export function createFallingItem(card: SRSCard, wave = 1): FallingItem {
  // Base speed: 5% per second, scales up with waves
  const speed = 4.5 + Math.min(8, (wave - 1) * 0.8);
  return {
    id: `item-${card.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    cardId: card.id,
    definition: card.back.trim(),
    term: card.front.trim(),
    y: 0,
    speed,
  };
}

/**
 * Checks a typed query against visible falling items.
 * Returns the matching item if found.
 */
export function matchFallingItem(
  typed: string,
  items: FallingItem[],
): FallingItem | null {
  const clean = typed.trim();
  if (!clean) return null;

  for (const item of items) {
    // Exact or fuzzy match using studyQuestions written grader
    const res = checkWrittenAnswer(clean, item.term);
    if (res.correct) {
      return item;
    }
  }

  return null;
}

/**
 * Computes score earned for destroying an item.
 */
export function calculateItemScore(yPosition: number, multiplier: number): number {
  // Higher score for catching earlier before it hits bottom
  const proximityBonus = Math.max(10, Math.round((100 - yPosition) * 1.5));
  return (100 + proximityBonus) * multiplier;
}

/**
 * Computes next multiplier based on current streak.
 */
export function getStreakMultiplier(streak: number): number {
  if (streak >= 15) return 4;
  if (streak >= 8) return 3;
  if (streak >= 4) return 2;
  return 1;
}
