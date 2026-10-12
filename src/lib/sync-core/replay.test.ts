import { describe, expect, it } from 'vitest';
import type { SyncCardRecord, SyncReviewLogRecord } from './types';
import { projectCardScheduling, sortReviewLogs } from './replay';

function createMockCard(id: string = 'card-1'): SyncCardRecord {
  return {
    id,
    deckId: 'deck-1',
    updatedAt: '000000000001:0000:dev-1',
    deleted: false,
    front: 'What is GAAP?',
    back: 'Generally Accepted Accounting Principles',
    tags: ['accounting'],
    contentUpdatedAt: '000000000001:0000:dev-1',
    starred: false,
    hidden: false,
    flagsUpdatedAt: '000000000001:0000:dev-1',
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-10-12',
    state: 'new',
    lapses: 0,
  };
}

function createLog(
  id: string,
  reviewedAt: number,
  rating: 1 | 2 | 3 | 4,
  hlc: string,
): SyncReviewLogRecord {
  return {
    id,
    cardId: 'card-1',
    reviewedAt,
    rating,
    interval: 1,
    easeFactor: 2.5,
    stateBefore: 'new',
    hlc,
  };
}

describe('Review Log Scheduler Projection', () => {
  it('returns untouched card when review logs are empty', () => {
    const card = createMockCard();
    const result = projectCardScheduling(card, []);
    expect(result.reps).toBe(0);
    expect(result.interval).toBe(0);
    expect(result.state).toBe('new');
    expect(result.lastReplayedReviewId).toBeUndefined();
  });

  it('projects single Good review from new into graduated review card', () => {
    const card = createMockCard();
    // Monday 2026-10-12 10:00 UTC = 1791802800000
    const t1 = 1791802800000;
    const log = createLog('log-1', t1, 3, '018e:0000:dev-1');

    const projected = projectCardScheduling(card, [log]);
    expect(projected.reps).toBe(1);
    expect(projected.interval).toBe(1); // 1d graduating
    expect(projected.state).toBe('review');
    expect(projected.lastReviewed).toBe(t1);
    expect(projected.lastReplayedReviewId).toBe('log-1');
  });

  it('deduplicates identical review log IDs and ignores retried duplicates', () => {
    const card = createMockCard();
    const t1 = 1791802800000;
    const log = createLog('log-1', t1, 3, '018e:0000:dev-1');

    // Same log duplicated 3 times
    const projected = projectCardScheduling(card, [log, log, { ...log }]);
    expect(projected.reps).toBe(1);
    expect(projected.interval).toBe(1);
    expect(projected.lastReplayedReviewId).toBe('log-1');
  });

  it('re-orders out-of-order reviews and produces correct replayed state', () => {
    const card = createMockCard();
    const day = 24 * 3600 * 1000;
    const t1 = 1791802800000;
    const t2 = t1 + day;
    const t3 = t1 + 2 * day;

    // Device A did Good at t1, Good at t3.
    // Device B while offline did Again (lapse) at t2!
    // Incoming logs are delivered out of order: [t1, t3, t2]
    const log1 = createLog('log-1', t1, 3, '018e:0000:dev-a'); // Good -> reps 1, ivl 1
    const log2 = createLog('log-2', t2, 1, '018e:0000:dev-b'); // Again -> lapse! reps 0, relearn
    const log3 = createLog('log-3', t3, 3, '018e:0000:dev-a'); // Good -> graduate reps 1

    const projected = projectCardScheduling(card, [log1, log3, log2]);
    // Because log2 intervened, card suffered a lapse
    expect(projected.lapses).toBe(1);
    expect(projected.lastReplayedReviewId).toBe('log-3');
  });

  it('breaks ties deterministically when two reviews have identical reviewedAt timestamp', () => {
    const card = createMockCard();
    const t1 = 1791802800000;

    const logA = createLog('log-a', t1, 3, '018e:0001:dev-a');
    const logB = createLog('log-b', t1, 2, '018e:0001:dev-b');

    // Both orders of input must produce the exact same final card
    const proj1 = projectCardScheduling(card, [logA, logB]);
    const proj2 = projectCardScheduling(card, [logB, logA]);

    expect(proj1.reps).toBe(proj2.reps);
    expect(proj1.interval).toBe(proj2.interval);
    expect(proj1.easeFactor).toBe(proj2.easeFactor);
    expect(proj1.dueDate).toBe(proj2.dueDate);
    expect(proj1.lastReplayedReviewId).toBe(proj2.lastReplayedReviewId);
  });

  it('incremental fast-forward matches clean full replay identically', () => {
    const card = createMockCard();
    const day = 24 * 3600 * 1000;
    const t1 = 1791802800000;
    const t2 = t1 + day;
    const t3 = t1 + 2 * day;

    const log1 = createLog('log-1', t1, 3, '018e:0000:dev-1');
    const log2 = createLog('log-2', t2, 3, '018e:0001:dev-1');
    const log3 = createLog('log-3', t3, 3, '018e:0002:dev-1');

    // Step 1: full replay of log1 & log2
    const intermediate = projectCardScheduling(card, [log1, log2]);
    expect(intermediate.lastReplayedReviewId).toBe('log-2');

    // Step 2: incremental addition of log3 to intermediate
    const incremental = projectCardScheduling(intermediate, [log1, log2, log3]);

    // Step 3: full replay from initial card of all 3
    const fromScratch = projectCardScheduling(card, [log1, log2, log3]);

    expect(incremental).toEqual(fromScratch);
  });

  it('ignores review logs belonging to other cards', () => {
    const card = createMockCard('card-1');
    const t1 = 1791802800000;
    const log1 = createLog('log-1', t1, 3, '018e:0000:dev-1');
    const foreignLog: SyncReviewLogRecord = {
      ...createLog('foreign-log', t1, 1, '018e:0000:dev-1'),
      cardId: 'card-99',
    };

    const projected = projectCardScheduling(card, [log1, foreignLog]);
    expect(projected.reps).toBe(1);
    expect(projected.lastReplayedReviewId).toBe('log-1');
    expect(projected.lapses).toBe(0); // foreign lapse must not affect card-1!
  });

  it('sortReviewLogs sorts by reviewedAt, then hlc, then id', () => {
    const l1 = createLog('id-2', 1000, 3, '018e:0000:dev-a');
    const l2 = createLog('id-1', 1000, 3, '018e:0000:dev-a');
    const l3 = createLog('id-3', 1000, 3, '018e:0001:dev-a');
    const l4 = createLog('id-0', 999, 3, '018e:0000:dev-a');

    const sorted = sortReviewLogs([l1, l2, l3, l4]);
    expect(sorted.map((l) => l.id)).toEqual(['id-0', 'id-1', 'id-2', 'id-3']);
  });
});
