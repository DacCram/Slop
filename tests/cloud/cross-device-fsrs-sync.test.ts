// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { FakeD1Database } from '../../worker/fakeD1';
import { handleWorkerRequest } from '../../worker/index';
import type { WorkerEnv } from '../../worker/types';
import { CloudSyncAdapter } from '../../src/lib/sync/syncAdapter';
import { createMemoryRepository } from '../../src/lib/repo/memoryRepository';
import { setRepository } from '../../src/lib/repo';
import {
  getDeckScheduler,
  getGlobalScheduler,
  getGlobalDesiredRetention,
  setGlobalScheduler,
  setGlobalDesiredRetention,
  FSRS_CUSTOM_WEIGHTS_KEY,
} from '../../src/lib/fsrs';
import { portAllDecksToFsrs } from '../../src/lib/fsrsMigration';
import { schedule } from '../../src/lib/sm2';
import type { AppData, Deck, SRSCard } from '../../src/types';

function createTestEnv(): WorkerEnv {
  return {
    DB: new FakeD1Database(),
    STUDENT_EMAIL: 'student@example.com',
    APP_MASTER_KEY: 'test-master-key-64-character-token-for-personal-mobile-pwa',
    GOOGLE_CLIENT_ID: 'test-client-id',
    GOOGLE_CLIENT_SECRET: 'test-client-secret',
  };
}

async function obtainAuthToken(env: WorkerEnv): Promise<string> {
  const authReq = new Request('http://localhost:5173/api/auth/setup-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'student@example.com',
      setupToken: 'test-master-key-64-character-token-for-personal-mobile-pwa',
    }),
  });
  const authRes = await handleWorkerRequest(authReq, env);
  expect(authRes.status).toBe(200);
  const { token } = (await authRes.json()) as { token: string };
  return token;
}

describe('Cross-Device FSRS Synchronization', () => {
  let env: WorkerEnv;
  let token: string;

  beforeEach(async () => {
    env = createTestEnv();
    token = await obtainAuthToken(env);
  });

  it('synchronizes global FSRS mode, target retention, deck settings, and per-card FSRS states from PC to Mobile', async () => {
    // 1. Setup PC device with local data & FSRS active
    const pcRepo = createMemoryRepository({
      version: 1,
      folders: [],
      decks: [
        {
          id: 'deck-ac116',
          name: 'AC116 Accounting',
          createdAt: 1700000000000,
          updatedAt: 1700000000000,
          settings: { newPerDay: 20, reviewsPerDay: 50 },
          cards: [
            {
              id: 'card-1',
              front: 'Debit',
              back: 'Left side of ledger',
              reps: 2,
              interval: 6,
              easeFactor: 2.5,
              dueDate: '2026-11-10',
              state: 'review',
              lapses: 0,
            },
          ],
        },
      ],
      stats: { days: {} },
    });

    setRepository(pcRepo);
    setGlobalScheduler('fsrs');
    setGlobalDesiredRetention(0.95);

    // Port PC deck to FSRS
    const portRes = portAllDecksToFsrs(pcRepo.getDecks(), { desiredRetention: 0.95 });
    pcRepo.commit({
      version: 1,
      folders: [],
      decks: portRes.updatedDecks,
      stats: { days: {} },
    });

    // Verify PC is configured with FSRS
    expect(getGlobalScheduler()).toBe('fsrs');
    expect(getGlobalDesiredRetention()).toBe(0.95);
    const pcDeck = pcRepo.getDeck('deck-ac116')!;
    expect(pcDeck.settings.scheduler).toBe('fsrs');
    expect(pcDeck.settings.desiredRetention).toBe(0.95);
    const pcCard = pcDeck.cards[0];
    expect(pcCard.fsrs).toBeDefined();
    expect(pcCard.fsrs?.stability).toBeGreaterThan(0);
    expect(pcCard.sm2).toBeDefined();

    // 2. PC syncs with cloud worker
    const pcSync = new CloudSyncAdapter({
      repository: pcRepo,
      endpoint: 'http://localhost:5173/api/sync',
      authToken: token,
      deviceId: 'pc-device',
      fetchFn: (input, init) => handleWorkerRequest(new Request(input as RequestInfo, init), env),
    });

    const pcSyncResult = await pcSync.syncNow();
    expect(pcSyncResult).toBe(true);

    // 3. Setup Mobile device with initial empty/default state (not yet ported locally)
    const mobileRepo = createMemoryRepository({
      version: 1,
      folders: [],
      decks: [
        {
          id: 'deck-ac116',
          name: 'AC116 Accounting',
          createdAt: 1700000000000,
          updatedAt: 1700000000000,
          settings: { newPerDay: 20, reviewsPerDay: 50 },
          cards: [
            {
              id: 'card-1',
              front: 'Debit',
              back: 'Left side of ledger',
              reps: 2,
              interval: 6,
              easeFactor: 2.5,
              dueDate: '2026-11-10',
              state: 'review',
              lapses: 0,
            },
          ],
        },
      ],
      stats: { days: {} },
    });

    setRepository(mobileRepo);
    // Before sync, mobile is still default SM-2
    expect(getGlobalScheduler()).toBe('per-deck');
    expect(getDeckScheduler('deck-ac116', mobileRepo.getDeck('deck-ac116')?.settings)).toBe('sm2');

    // 4. Mobile syncs with cloud worker
    const mobileSync = new CloudSyncAdapter({
      repository: mobileRepo,
      endpoint: 'http://localhost:5173/api/sync',
      authToken: token,
      deviceId: 'mobile-device',
      fetchFn: (input, init) => handleWorkerRequest(new Request(input as RequestInfo, init), env),
    });

    const mobileSyncResult = await mobileSync.syncNow();
    expect(mobileSyncResult).toBe(true);

    // 5. Assert: Mobile is now actively running FSRS!
    expect(getGlobalScheduler()).toBe('fsrs');
    expect(getGlobalDesiredRetention()).toBe(0.95);

    const mobileDeck = mobileRepo.getDeck('deck-ac116')!;
    expect(mobileDeck.settings.scheduler).toBe('fsrs');
    expect(mobileDeck.settings.desiredRetention).toBe(0.95);
    expect(getDeckScheduler('deck-ac116', mobileDeck.settings)).toBe('fsrs');

    const mobileCard = mobileDeck.cards[0];
    expect(mobileCard.fsrs).toBeDefined();
    expect(mobileCard.fsrs?.stability).toBe(pcCard.fsrs?.stability);
    expect(mobileCard.fsrs?.difficulty).toBe(pcCard.fsrs?.difficulty);
    expect(mobileCard.sm2).toBeDefined();

    // 6. Review card on mobile with FSRS
    const reviewedCard = schedule(mobileCard, 3, Date.now() + 86_400_000, {
      deckId: 'deck-ac116',
      scheduler: 'fsrs',
      desiredRetention: 0.95,
    });
    expect(reviewedCard.fsrs?.reps).toBe((pcCard.fsrs?.reps ?? 0) + 1);

    mobileRepo.commit({
      ...mobileRepo.getData(),
      decks: [
        {
          ...mobileDeck,
          cards: [reviewedCard],
          updatedAt: Date.now(),
        },
      ],
    });

    // 7. Mobile syncs back to cloud
    await mobileSync.syncNow();

    // 8. PC syncs again and receives mobile's review progress losslessly
    setRepository(pcRepo);
    await pcSync.syncNow();

    const pcUpdatedCard = pcRepo.getDeck('deck-ac116')!.cards[0];
    expect(pcUpdatedCard.fsrs?.reps).toBe(reviewedCard.fsrs?.reps);
    expect(pcUpdatedCard.fsrs?.stability).toBe(reviewedCard.fsrs?.stability);
    expect(pcUpdatedCard.sm2).toBeDefined();

    pcSync.dispose();
    mobileSync.dispose();
  });

  it('synchronizes custom optimizer weights between devices', async () => {
    const pcRepo = createMemoryRepository();
    setRepository(pcRepo);

    const customWeights = Array.from({ length: 21 }, (_, i) => 0.1 * (i + 1));
    pcRepo.setSetting(FSRS_CUSTOM_WEIGHTS_KEY, JSON.stringify(customWeights));

    const pcSync = new CloudSyncAdapter({
      repository: pcRepo,
      endpoint: 'http://localhost:5173/api/sync',
      authToken: token,
      deviceId: 'pc-device',
      fetchFn: (input, init) => handleWorkerRequest(new Request(input as RequestInfo, init), env),
    });

    await pcSync.syncNow();

    // Mobile syncs
    const mobileRepo = createMemoryRepository();
    setRepository(mobileRepo);
    expect(mobileRepo.getSetting(FSRS_CUSTOM_WEIGHTS_KEY)).toBeNull();

    const mobileSync = new CloudSyncAdapter({
      repository: mobileRepo,
      endpoint: 'http://localhost:5173/api/sync',
      authToken: token,
      deviceId: 'mobile-device',
      fetchFn: (input, init) => handleWorkerRequest(new Request(input as RequestInfo, init), env),
    });

    await mobileSync.syncNow();

    // Mobile has received custom weights
    const mobileWeightsRaw = mobileRepo.getSetting(FSRS_CUSTOM_WEIGHTS_KEY);
    expect(mobileWeightsRaw).toBeDefined();
    expect(JSON.parse(mobileWeightsRaw!)).toEqual(customWeights);

    pcSync.dispose();
    mobileSync.dispose();
  });

  it('converges queue counts (learned and new) identically between PC and Mobile after sync', async () => {
    const today = '2026-11-05';
    // 1. PC has 1 deck with 1 new card and 1 card rescheduled to future
    const pcRepo = createMemoryRepository({
      version: 1,
      folders: [],
      decks: [
        {
          id: 'deck-sync-test',
          name: 'Convergence Test Deck',
          createdAt: 1700000000000,
          updatedAt: 1700000000000,
          settings: { newPerDay: 20, reviewsPerDay: 200, scheduler: 'fsrs', desiredRetention: 0.9 },
          cards: [
            {
              id: 'card-new',
              front: 'Q1',
              back: 'A1',
              reps: 0,
              interval: 0,
              easeFactor: 2.5,
              dueDate: today,
              state: 'new',
            },
            {
              id: 'card-rev',
              front: 'Q2',
              back: 'A2',
              reps: 2,
              interval: 6,
              easeFactor: 2.5,
              dueDate: '2026-11-12', // Future scheduled on PC
              state: 'review',
              fsrs: {
                stability: 7,
                difficulty: 5,
                state: 'Review',
                lapses: 0,
                reps: 2,
                due: new Date('2026-11-12').getTime(),
                scheduledDays: 7,
              },
            },
          ],
        },
      ],
      stats: { days: {} },
    });

    const pcSync = new CloudSyncAdapter({
      repository: pcRepo,
      endpoint: 'http://localhost:5173/api/sync',
      authToken: token,
      deviceId: 'pc-device',
      fetchFn: (input, init) => handleWorkerRequest(new Request(input as RequestInfo, init), env),
    });

    await pcSync.syncNow();

    // 2. Mobile previously had card-rev due in past (e.g. 2026-10-12)
    const mobileRepo = createMemoryRepository({
      version: 1,
      folders: [],
      decks: [
        {
          id: 'deck-sync-test',
          name: 'Convergence Test Deck',
          createdAt: 1700000000000,
          updatedAt: 1700000000000,
          settings: { newPerDay: 20, reviewsPerDay: 200, scheduler: 'sm2' },
          cards: [
            {
              id: 'card-new',
              front: 'Q1',
              back: 'A1',
              reps: 0,
              interval: 0,
              easeFactor: 2.5,
              dueDate: today,
              state: 'new',
            },
            {
              id: 'card-rev',
              front: 'Q2',
              back: 'A2',
              reps: 2,
              interval: 6,
              easeFactor: 2.5,
              dueDate: '2026-10-12', // Stale past-due on mobile before sync
              state: 'review',
            },
          ],
        },
      ],
      stats: { days: {} },
    });

    const mobileSync = new CloudSyncAdapter({
      repository: mobileRepo,
      endpoint: 'http://localhost:5173/api/sync',
      authToken: token,
      deviceId: 'mobile-device',
      fetchFn: (input, init) => handleWorkerRequest(new Request(input as RequestInfo, init), env),
    });

    // Before sync: Mobile evaluated card-rev as due (learned = 1)
    const { getQueueCounts } = await import('../../src/lib/counts');
    const mobileCountsBefore = getQueueCounts(mobileRepo.getDecks(), [], new Date('2026-11-05T12:00:00Z').getTime());
    expect(mobileCountsBefore.review).toBe(1);

    // Sync mobile
    await mobileSync.syncNow();

    // After sync: Mobile must converge to PC's authoritative schedule!
    const mobileCountsAfter = getQueueCounts(mobileRepo.getDecks(), [], new Date('2026-11-05T12:00:00Z').getTime());
    const pcCounts = getQueueCounts(pcRepo.getDecks(), [], new Date('2026-11-05T12:00:00Z').getTime());

    expect(mobileCountsAfter.new).toBe(pcCounts.new);
    expect(mobileCountsAfter.review).toBe(pcCounts.review);
    expect(mobileCountsAfter.learning).toBe(pcCounts.learning);
    expect(mobileCountsAfter.totalDue).toBe(pcCounts.totalDue);
    expect(mobileCountsAfter.review).toBe(0); // card-rev is scheduled to 2026-11-12, not due today!

    pcSync.dispose();
    mobileSync.dispose();
  });
});
