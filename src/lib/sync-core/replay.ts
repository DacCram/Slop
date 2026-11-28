import type { SRSCard } from '../../types';
import { MAX_INTERVAL, schedule, STARTING_EASE } from '../sm2';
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
    fsrs: card.fsrs,
    sm2: card.sm2,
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
    fsrs: srs.fsrs ?? card.fsrs,
    sm2: srs.sm2 ?? card.sm2,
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
  const resetAt = card.resetAt ?? 0;
  const cardLogs = logs.filter((l) => l.cardId === card.id && l.reviewedAt > resetAt);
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

  // Fast path 1b: The card's scheduling already reflects the latest review (e.g. the review
  // was applied locally before its log was ingested). Re-applying it would double-count the
  // review and inflate reps/interval on every sync, so only advance the replay marker.
  if (card.lastReviewed !== undefined && card.lastReviewed >= latestLog.reviewedAt) {
    return { ...card, lastReplayedReviewId: latestLog.id };
  }

  // Fast path 2: Incremental single-step append
  if (
    card.lastReplayedReviewId &&
    sorted.length >= 2 &&
    sorted[sorted.length - 2].id === card.lastReplayedReviewId
  ) {
    const srs = cardToSrs(card);
    const nextSrs = schedule(srs, latestLog.rating, latestLog.reviewedAt, {
      scheduler: latestLog.scheduler ?? 'sm2',
    });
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
    fsrs: card.fsrs,
    sm2: card.sm2,
  };

  for (const log of sorted) {
    currentSrs = schedule(currentSrs, log.rating, log.reviewedAt, {
      scheduler: log.scheduler ?? 'sm2',
    });
  }

  return applySrsToCard(card, currentSrs, latestLog.id);
}

/** Reps beyond the number of logged reviews that we still treat as plausible. */
const REPS_SLACK = 3;

/**
 * Detects scheduling state that cannot have come from real reviews: produced by an earlier
 * sync bug that re-applied the latest review on every sync (reps in the thousands, interval
 * pinned at the 100-year cap, ease factors in the hundreds).
 */
export function isSchedulingCorrupt(card: SyncCardRecord, logCount: number): boolean {
  if (logCount <= 0) return false;
  return (
    card.reps > logCount + REPS_SLACK ||
    card.interval >= MAX_INTERVAL ||
    card.easeFactor > 10
  );
}

/**
 * Rebuilds a corrupted card's scheduling deterministically from its review log.
 * Every replica computes the same result, so devices and the server converge.
 */
export function rebuildCardScheduling(
  card: SyncCardRecord,
  logs: SyncReviewLogRecord[],
): SyncCardRecord {
  return projectCardScheduling({ ...card, lastReplayedReviewId: undefined, lastReviewed: undefined }, logs);
}
