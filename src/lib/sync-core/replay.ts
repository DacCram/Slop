import type { SRSCard } from '../../types';
import { schedule, STARTING_EASE } from '../sm2';
import { srsToday } from '../date';
import { compareHLCString } from './hlc';
import type { SyncCardRecord, SyncReviewLogRecord } from './types';

/**
 * Deduplicates and deterministically sorts review logs.
 * Ordering:
 * 1. reviewedAt (ascending millisecond timestamp)
 * 2. hlc (ascending HLC string comparison)
 * 3. id (lexicographical string comparison)
 */
export function sortReviewLogs(logs: SyncReviewLogRecord[]): SyncReviewLogRecord[] {
  const deduped = new Map<string, SyncReviewLogRecord>();
  for (const log of logs) {
    if (!deduped.has(log.id)) {
      deduped.set(log.id, log);
    }
  }

  return Array.from(deduped.values()).sort((a, b) => {
    if (a.reviewedAt !== b.reviewedAt) {
      return a.reviewedAt - b.reviewedAt;
    }
    const hlcCmp = compareHLCString(a.hlc, b.hlc);
    if (hlcCmp !== 0) {
      return hlcCmp;
    }
    return a.id.localeCompare(b.id);
  });
}

function cardToSrs(card: SyncCardRecord): SRSCard {
  return {
    id: card.id,
    front: card.front,
    back: card.back,
    reps: card.reps,
    interval: card.interval,
    easeFactor: card.easeFactor,
    dueDate: card.dueDate,
    state: card.state,
    step: card.step,
    dueAt: card.dueAt,
    relearning: card.relearning,
    lapses: card.lapses,
    lastReviewed: card.lastReviewed,
    starred: card.starred,
    hidden: card.hidden,
    tags: card.tags,
  };
}

function applySrsToCard(card: SyncCardRecord, srs: SRSCard, lastLogId: string): SyncCardRecord {
  return {
    ...card,
    reps: srs.reps,
    interval: srs.interval,
    easeFactor: srs.easeFactor,
    dueDate: srs.dueDate,
    state: srs.state,
    step: srs.step,
    dueAt: srs.dueAt,
    relearning: srs.relearning,
    lapses: srs.lapses ?? 0,
    lastReviewed: srs.lastReviewed,
    lastReplayedReviewId: lastLogId,
  };
}

/**
 * Deterministically projects a card's SM-2 scheduling state by replaying its review log.
 * Guarantees zero review loss regardless of multi-device offline interleaving.
 */
export function projectCardScheduling(
  card: SyncCardRecord,
  logs: SyncReviewLogRecord[],
): SyncCardRecord {
  const cardLogs = logs.filter((l) => l.cardId === card.id);
  if (cardLogs.length === 0) {
    return card;
  }

  const sorted = sortReviewLogs(cardLogs);
  if (sorted.length === 0) {
    return card;
  }

  const latestLog = sorted[sorted.length - 1];

  // Fast path 1: Already up to date
  if (card.lastReplayedReviewId === latestLog.id) {
    return card;
  }

  // Fast path 2: Incremental single-step append
  if (
    card.lastReplayedReviewId &&
    sorted.length >= 2 &&
    sorted[sorted.length - 2].id === card.lastReplayedReviewId
  ) {
    const srs = cardToSrs(card);
    const nextSrs = schedule(srs, latestLog.rating, latestLog.reviewedAt);
    return applySrsToCard(card, nextSrs, latestLog.id);
  }

  // General path: Full deterministic replay from card genesis
  let currentSrs: SRSCard = {
    id: card.id,
    front: card.front,
    back: card.back,
    reps: 0,
    interval: 0,
    easeFactor: STARTING_EASE,
    dueDate: srsToday(sorted[0].reviewedAt),
    state: 'new',
    step: 0,
    dueAt: undefined,
    relearning: false,
    lapses: 0,
    history: [],
  };

  for (const log of sorted) {
    currentSrs = schedule(currentSrs, log.rating, log.reviewedAt);
  }

  return applySrsToCard(card, currentSrs, latestLog.id);
}
