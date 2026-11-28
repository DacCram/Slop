import { describe, expect, it } from 'vitest';
import { resetCard } from '../../src/lib/sm2';
import { mergeCard } from '../../src/lib/sync-core/merge';
import { projectCardScheduling } from '../../src/lib/sync-core/replay';
import { appDataToSyncState, syncStateToAppData } from '../../src/lib/sync/syncAdapter';
import type { SyncCardRecord, SyncReviewLogRecord } from '../../src/lib/sync-core/types';
import type { AppData, SRSCard } from '../../src/types';

describe('Reset all progress persistence across sync and replay', () => {
  const tOld = 1_700_000_000_000;
  const tReset = 1_700_000_500_000;
  const tNew = 1_700_001_000_000;

  it('resetCard clears FSRS, SM-2, misses, history, and sets resetAt', () => {
    const reviewedCard: SRSCard = {
      id: 'c1',
      front: 'Q',
      back: 'A',
      reps: 5,
      interval: 12,
      easeFactor: 2.4,
      dueDate: '2026-12-01',
      state: 'review',
      lapses: 2,
      testMisses: 3,
      gameMisses: 1,
      lastReviewed: tOld,
      fsrs: {
        stability: 10,
        difficulty: 5,
        state: 'Review',
        lapses: 1,
        reps: 5,
        lastReview: tOld,
        due: tNew,
        scheduledDays: 12,
      },
      sm2: {
        reps: 5,
        interval: 12,
        easeFactor: 2.4,
        dueDate: '2026-12-01',
        state: 'review',
        lapses: 2,
        lastReviewed: tOld,
      },
      history: [{ t: tOld, r: 3, ivl: 12, ef: 2.4, s: 'review' }],
    };

    const reset = resetCard(reviewedCard, '2026-11-17', tReset);
    expect(reset.state).toBe('new');
    expect(reset.reps).toBe(0);
    expect(reset.interval).toBe(0);
    expect(reset.lapses).toBe(0);
    expect(reset.testMisses).toBe(0);
    expect(reset.gameMisses).toBe(0);
    expect(reset.lastReviewed).toBeUndefined();
    expect(reset.fsrs).toBeUndefined();
    expect(reset.sm2).toBeUndefined();
    expect(reset.history).toEqual([]);
    expect(reset.resetAt).toBe(tReset);
  });

  it('projectCardScheduling ignores logs at or before resetAt and replays only newer logs', () => {
    const card: SyncCardRecord = {
      id: 'c1',
      deckId: 'd1',
      front: 'Q',
      back: 'A',
      tags: [],
      contentUpdatedAt: '000000000001:0000:dev',
      starred: false,
      hidden: false,
      flagsUpdatedAt: '000000000001:0000:dev',
      reps: 0,
      interval: 0,
      easeFactor: 2.5,
      dueDate: '2026-11-17',
      state: 'new',
      lapses: 0,
      resetAt: tReset,
      updatedAt: '000000000002:0000:dev',
      deleted: false,
    };

    const oldLog: SyncReviewLogRecord = {
      id: 'log-old',
      cardId: 'c1',
      reviewedAt: tOld,
      rating: 3,
      interval: 6,
      easeFactor: 2.5,
      stateBefore: 'new',
      hlc: '000000000001:0000:dev',
    };

    const projectedNoNew = projectCardScheduling(card, [oldLog]);
    expect(projectedNoNew.reps).toBe(0);
    expect(projectedNoNew.state).toBe('new');

    const newLog: SyncReviewLogRecord = {
      id: 'log-new',
      cardId: 'c1',
      reviewedAt: tNew,
      rating: 3,
      interval: 1,
      easeFactor: 2.5,
      stateBefore: 'new',
      hlc: '000000000003:0000:dev',
    };

    const projectedWithNew = projectCardScheduling(card, [oldLog, newLog]);
    expect(projectedWithNew.reps).toBe(1);
    expect(projectedWithNew.lastReviewed).toBe(tNew);
  });

  it('mergeCard lets a newer reset override older remote scheduling and FSRS/SM-2 state', () => {
    const localReset: SyncCardRecord = {
      id: 'c1',
      deckId: 'd1',
      front: 'Q',
      back: 'A',
      tags: [],
      contentUpdatedAt: '000000000001:0000:dev-a',
      starred: false,
      hidden: false,
      flagsUpdatedAt: '000000000001:0000:dev-a',
      reps: 0,
      interval: 0,
      easeFactor: 2.5,
      dueDate: '2026-11-17',
      state: 'new',
      lapses: 0,
      resetAt: tReset,
      updatedAt: '000000000005:0000:dev-a',
      deleted: false,
    };

    const remoteOld: SyncCardRecord = {
      ...localReset,
      reps: 4,
      interval: 14,
      state: 'review',
      lastReviewed: tOld,
      resetAt: undefined,
      fsrs: {
        stability: 14,
        difficulty: 4,
        state: 'Review',
        lapses: 0,
        reps: 4,
        lastReview: tOld,
        due: tNew,
        scheduledDays: 14,
      },
      updatedAt: '000000000002:0000:dev-b',
    };

    const merged = mergeCard(localReset, remoteOld);
    expect(merged.state).toBe('new');
    expect(merged.reps).toBe(0);
    expect(merged.lastReviewed).toBeUndefined();
    expect(merged.fsrs).toBeUndefined();
    expect(merged.resetAt).toBe(tReset);
  });

  it('syncAdapter roundtrip does not resurrect old progress after resetCard', () => {
    const initialCard: SRSCard = {
      id: 'c1',
      front: 'Q',
      back: 'A',
      reps: 3,
      interval: 10,
      easeFactor: 2.5,
      dueDate: '2026-11-25',
      state: 'review',
      lapses: 0,
      lastReviewed: tOld,
      fsrs: {
        stability: 10,
        difficulty: 5,
        state: 'Review',
        lapses: 0,
        reps: 3,
        lastReview: tOld,
        due: tNew,
        scheduledDays: 10,
      },
      history: [{ t: tOld, r: 3, ivl: 10, ef: 2.5, s: 'review' }],
    };

    const initialData: AppData = {
      version: 1,
      decks: [
        {
          id: 'd1',
          name: 'Deck 1',
          createdAt: tOld,
          updatedAt: tOld,
          cards: [initialCard],
          settings: { newPerDay: 20, reviewsPerDay: 50 },
          daily: { date: '2026-11-17', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
          matchScores: [],
        },
      ],
      folders: [],
      stats: { days: {} },
    };

    const state1 = appDataToSyncState(initialData, null, 'dev-1', tOld);
    const resetData: AppData = {
      ...initialData,
      decks: [
        {
          ...initialData.decks[0],
          cards: [resetCard(initialCard, '2026-11-17', tReset)],
        },
      ],
    };

    const state2 = appDataToSyncState(resetData, state1, 'dev-1', tReset);
    const hydrated = syncStateToAppData(state2, resetData);
    const cardAfter = hydrated.decks[0].cards[0];

    expect(cardAfter.state).toBe('new');
    expect(cardAfter.reps).toBe(0);
    expect(cardAfter.fsrs).toBeUndefined();
    expect(cardAfter.history).toBeUndefined();
    expect(cardAfter.resetAt).toBe(tReset);
  });
});
