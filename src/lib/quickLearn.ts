/**
 * src/lib/quickLearn.ts
 * Pure business logic for Quick-Learn Mode:
 * A rapid first pass over unseen cards (~30s pacing, got it / not yet).
 * Cards marked "got it" graduate into Learn Mode as Familiar (stage 1)
 * or enter SRS as seen; "not yet" cards queue for Learn deep rounds.
 */

import type { SRSCard } from '../types';
import { readSetting, writeSetting } from './repo';

export const QUICK_LEARN_TARGET_SECONDS = 30;

export interface QuickLearnCardResult {
  cardId: string;
  deckId: string;
  gotIt: boolean;
  timeSpentSec: number;
}

export interface QuickLearnSessionStats {
  total: number;
  graduated: number;
  queuedForLearn: number;
  avgTimeSec: number;
}

/**
 * Filters a deck or collection of cards to only unseen (new) cards.
 */
export function getUnseenCards(cards: SRSCard[]): SRSCard[] {
  return cards.filter((card) => {
    if (card.hidden) return false;
    const reps = card.reps ?? 0;
    const lapses = card.lapses ?? 0;
    const interval = card.interval ?? 0;
    return reps === 0 && lapses === 0 && interval === 0 && card.state === 'new' && !card.lastReviewed;
  });
}

/**
 * Computes summary statistics for a completed Quick-Learn session.
 */
export function calculateQuickLearnStats(results: QuickLearnCardResult[]): QuickLearnSessionStats {
  const total = results.length;
  if (total === 0) {
    return { total: 0, graduated: 0, queuedForLearn: 0, avgTimeSec: 0 };
  }

  const graduated = results.filter((r) => r.gotIt).length;
  const queuedForLearn = total - graduated;
  const totalTime = results.reduce((sum, r) => sum + r.timeSpentSec, 0);
  const avgTimeSec = Math.round((totalTime / total) * 10) / 10;

  return {
    total,
    graduated,
    queuedForLearn,
    avgTimeSec,
  };
}

/**
 * Persists graduation into Learn session checkpoint (stage 1 Familiar)
 * and marks graduated cards as seen in SRS.
 */
export function recordQuickLearnGraduation(
  deckId: string,
  graduatedCardIds: string[],
  queuedCardIds: string[],
): void {
  const checkpointKey = `recall.learn.session.${deckId}`;
  let existingMastery: Record<string, number> = {};
  let existingPips: Record<string, number> = {};

  try {
    const raw = readSetting(checkpointKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.mastery) existingMastery = parsed.mastery;
      if (parsed?.stagePips) existingPips = parsed.stagePips;
    }
  } catch {
    /* ignore malformed checkpoint */
  }

  // Cards marked "got it" graduate directly into Familiar (stage 1)
  for (const id of graduatedCardIds) {
    existingMastery[id] = 1;
    existingPips[id] = 1;
  }

  // Cards marked "not yet" are primed at stage 0
  for (const id of queuedCardIds) {
    if (existingMastery[id] === undefined) {
      existingMastery[id] = 0;
      existingPips[id] = 0;
    }
  }

  writeSetting(
    checkpointKey,
    JSON.stringify({
      deckId,
      mastery: existingMastery,
      stagePips: existingPips,
      roundNumber: 1,
      roundQueue: [],
      timestamp: Date.now(),
    }),
  );

  // Store explicit quick-learn priority queue for Learn Mode
  writeSetting(`recall.learn.priority.${deckId}`, JSON.stringify(queuedCardIds));
}
