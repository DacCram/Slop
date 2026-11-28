// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { FakeD1Database } from '../../worker/fakeD1';
import { handleWorkerRequest } from '../../worker/index';
import type { WorkerEnv } from '../../worker/types';
import { createHLC, formatHLC, tickHLC } from '../../src/lib/sync-core/hlc';
import { CloudSyncAdapter, syncStateToAppData } from '../../src/lib/sync/syncAdapter';
import { createEmptyState } from '../../src/lib/sync-core/merge';
import { createLegacyRepository } from '../../src/lib/repo/legacyRepository';
import { createMemoryRepository } from '../../src/lib/repo/memoryRepository';
import { srsToday } from '../../src/lib/date';
import type { AppData, Deck } from '../../src/types';

function createTestEnv(): WorkerEnv {
  return {
    DB: new FakeD1Database(),
    STUDENT_EMAIL: 'student@example.com',
    APP_MASTER_KEY: 'test-master-key-64-character-token-for-personal-mobile-pwa',
    GOOGLE_CLIENT_ID: 'test-client-id',
    GOOGLE_CLIENT_SECRET: 'test-client-secret',
  };
}

describe('Cross-Device Daily Stats Synchronization', () => {
  it('synchronizes daily stats so phone with 40 completed matches PC with 42 completed', async () => {
    const env = createTestEnv();

    // 1. Authorize session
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

    const todayStr = '2026-10-25';
    const initialCursor = { hlc: formatHLC(createHLC('pc-device', 0, 0)), wallTime: 0 };

    // 2. PC syncs with 42 reviews completed today
    const pcSyncReq = new Request('http://localhost:5173/api/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        clientCursor: initialCursor,
        changeset: {
          schemaVersion: 1,
          clientCursor: initialCursor,
          folders: [],
          decks: [],
          cards: [],
          reviewLogs: [],
          stats: { [todayStr]: 42 },
        },
      }),
    });
    const pcRes = await handleWorkerRequest(pcSyncReq, env);
    expect(pcRes.status).toBe(200);
    const pcData = (await pcRes.json()) as { serverCursor: any; changeset: any };
    expect(pcData.changeset.stats?.[todayStr]).toBe(42);

    // 3. Phone syncs with only 40 reviews completed locally
    const phoneCursor = { hlc: formatHLC(createHLC('phone-device', 0, 0)), wallTime: 0 };
    const phoneSyncReq = new Request('http://localhost:5173/api/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        clientCursor: phoneCursor,
        changeset: {
          schemaVersion: 1,
          clientCursor: phoneCursor,
          folders: [],
          decks: [],
          cards: [],
          reviewLogs: [],
          stats: { [todayStr]: 40 },
        },
      }),
    });
    const phoneRes = await handleWorkerRequest(phoneSyncReq, env);
    expect(phoneRes.status).toBe(200);
    const phoneData = (await phoneRes.json()) as { serverCursor: any; changeset: any };

    // The server should have taken MAX(42, 40) = 42 and returned it to the phone
    expect(phoneData.changeset.stats?.[todayStr]).toBe(42);

    // 4. Test client-side reconciliation in syncStateToAppData on the phone
    const phoneLocalAppData: AppData = {
      version: 1,
      folders: [],
      decks: [],
      stats: { days: { [todayStr]: 40 } },
    };
    const emptyState = createEmptyState('phone-device');
    const reconciled = syncStateToAppData(emptyState, phoneLocalAppData, phoneData.changeset.stats);

    // Phone now authoritative has 42 cards completed!
    expect(reconciled.stats.days[todayStr]).toBe(42);
  });

  it('guarantees idle polls with identical stats write 0 rows to D1 and do not burn operation limit', async () => {
    const env = createTestEnv();

    const authReq = new Request('http://localhost:5173/api/auth/setup-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'student@example.com',
        setupToken: 'test-master-key-64-character-token-for-personal-mobile-pwa',
      }),
    });
    const authRes = await handleWorkerRequest(authReq, env);
    const { token } = (await authRes.json()) as { token: string };

    const cursor = { hlc: formatHLC(createHLC('pc-device', 1, 0)), wallTime: 0 };

    // Initial sync with 42
    await handleWorkerRequest(
      new Request('http://localhost:5173/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          clientCursor: cursor,
          changeset: {
            schemaVersion: 1,
            clientCursor: cursor,
            folders: [],
            decks: [],
            cards: [],
            reviewLogs: [],
            stats: { '2026-10-25': 42 },
          },
        }),
      }),
      env,
    );

    // Subsequent poll with same count 42
    const idlePollReq = new Request('http://localhost:5173/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        clientCursor: cursor,
        changeset: {
          schemaVersion: 1,
          clientCursor: cursor,
          folders: [],
          decks: [],
          cards: [],
          reviewLogs: [],
          stats: { '2026-10-25': 42 },
        },
      }),
    });

    const idleRes = await handleWorkerRequest(idlePollReq, env);
    expect(idleRes.status).toBe(200);
    const idleData = (await idleRes.json()) as { rowsWritten?: number };
    // Exactly 0 rows written on identical stats!
    expect(idleData.rowsWritten).toBe(0);
  });

  it('handles D1 operation limit quota errors gracefully with HTTP 429 RATE_LIMITED', async () => {
    const env = createTestEnv();

    const authReq = new Request('http://localhost:5173/api/auth/setup-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'student@example.com',
        setupToken: 'test-master-key-64-character-token-for-personal-mobile-pwa',
      }),
    });
    const authRes = await handleWorkerRequest(authReq, env);
    const { token } = (await authRes.json()) as { token: string };

    // Mock D1 throwing operation limit exceeded
    const throwingDB = Object.create(env.DB);
    throwingDB.batch = async () => {
      throw new Error('D1_ERROR: Operation limit exceeded. rows_written daily quota reached.');
    };
    const rateLimitedEnv: WorkerEnv = {
      ...env,
      DB: throwingDB,
    };

    const cursor = { hlc: formatHLC(createHLC('pc-device', 1, 0)), wallTime: 0 };
    const syncReq = new Request('http://localhost:5173/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        clientCursor: cursor,
        changeset: {
          schemaVersion: 1,
          clientCursor: cursor,
          folders: [],
          decks: [],
          cards: [{
            id: 'new-c',
            deckId: 'd1',
            front: 'A',
            back: 'B',
            tags: [],
            contentUpdatedAt: formatHLC(createHLC('pc', 1, 1)),
            flagsUpdatedAt: formatHLC(createHLC('pc', 1, 1)),
            reps: 0,
            interval: 0,
            easeFactor: 2.5,
            dueDate: '2026-10-26',
            state: 'new',
            lapses: 0,
            updatedAt: formatHLC(createHLC('pc', 1, 1)),
            deleted: false,
          }],
          reviewLogs: [],
        },
      }),
    });

    const res = await handleWorkerRequest(syncReq, rateLimitedEnv);
    expect(res.status).toBe(429);
    const data = (await res.json()) as { code: string; retryAfter: number; resetAt: string };
    expect(data.code).toBe('RATE_LIMITED');
    expect(data.retryAfter).toBeGreaterThan(0);
    expect(data.retryAfter).toBeLessThanOrEqual(3600);
    expect(data.resetAt).toBeDefined();
  });

  it('guarantees zero data loss and no overwriting when D1 rows limit is exceeded during concurrent multi-device study', async () => {
    const env = createTestEnv();

    const authReq = new Request('http://localhost:5173/api/auth/setup-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'student@example.com',
        setupToken: 'test-master-key-64-character-token-for-personal-mobile-pwa',
      }),
    });
    const authRes = await handleWorkerRequest(authReq, env);
    const { token } = (await authRes.json()) as { token: string };

    let isD1QuotaBlocked = false;
    const realBatch = env.DB.batch.bind(env.DB);
    env.DB.batch = async (statements) => {
      if (isD1QuotaBlocked) {
        throw new Error('D1_ERROR: Operation limit exceeded. rows_written daily quota reached.');
      }
      return realBatch(statements);
    };

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' && input.startsWith('/') ? `http://localhost:5173${input}` : input;
      return handleWorkerRequest(new Request(url, init), env);
    };

    const now = Date.now();
    const todayStr = srsToday(now);

    const repoPC = createMemoryRepository();
    const repoPhone = createMemoryRepository();

    const adapterPC = new CloudSyncAdapter({
      repository: repoPC,
      authToken: token,
      deviceId: 'dev-pc',
      fetchFn: mockFetch,
      debounceMs: 60_000,
    });
    const adapterPhone = new CloudSyncAdapter({
      repository: repoPhone,
      authToken: token,
      deviceId: 'dev-phone',
      fetchFn: mockFetch,
      debounceMs: 60_000,
    });

    // 1. Initial shared deck
    const initialDeck: Deck = {
      id: 'deck-shared',
      name: 'Pathology',
      createdAt: now,
      updatedAt: now,
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: todayStr, newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: [
        {
          id: 'card-1',
          front: 'What causes scurvy?',
          back: 'Vitamin C deficiency',
          reps: 0,
          interval: 0,
          easeFactor: 2.5,
          dueDate: todayStr,
          state: 'new',
          lapses: 0,
        },
        {
          id: 'card-2',
          front: 'What causes rickets?',
          back: 'Vitamin D deficiency',
          reps: 0,
          interval: 0,
          easeFactor: 2.5,
          dueDate: todayStr,
          state: 'new',
          lapses: 0,
        },
      ],
    };

    repoPC.commit({ version: 1, folders: [], decks: [initialDeck], stats: { days: {} } });
    await adapterPC.syncNow();
    await adapterPhone.syncNow();

    expect(repoPhone.getData().decks[0].cards.length).toBe(2);

    // 2. SIMULATE QUOTA LOCKOUT: D1 limit exceeded (e.g. 100k rows written reached)
    isD1QuotaBlocked = true;

    // Device A (PC) reviews card-1 offline while blocked
    const pcData = repoPC.getData();
    repoPC.commit({
      ...pcData,
      decks: [
        {
          ...pcData.decks[0],
          cards: [
            {
              ...pcData.decks[0].cards[0],
              reps: 1,
              interval: 1,
              state: 'learning',
              lastReviewed: now + 100,
              history: [{ t: now + 100, r: 3, ivl: 1, ef: 2.5, s: 'new' }],
            },
            pcData.decks[0].cards[1],
          ],
        },
      ],
      stats: { days: { [todayStr]: 1 } },
    });

    // Device B (Phone) adds a new card and reviews card-2 offline while blocked
    const phoneData = repoPhone.getData();
    repoPhone.commit({
      ...phoneData,
      decks: [
        {
          ...phoneData.decks[0],
          cards: [
            phoneData.decks[0].cards[0],
            {
              ...phoneData.decks[0].cards[1],
              reps: 1,
              interval: 1,
              state: 'learning',
              lastReviewed: now + 200,
              history: [{ t: now + 200, r: 3, ivl: 1, ef: 2.5, s: 'new' }],
            },
            {
              id: 'card-3-mobile',
              front: 'What causes beriberi?',
              back: 'Thiamine (B1) deficiency',
              reps: 0,
              interval: 0,
              easeFactor: 2.5,
              dueDate: todayStr,
              state: 'new',
              lapses: 0,
            },
          ],
        },
      ],
      stats: { days: { [todayStr]: 1 } },
    });

    // Both devices attempt to sync while quota is exceeded:
    const pcSyncResult = await adapterPC.syncNow();
    const phoneSyncResult = await adapterPhone.syncNow();

    // Sync reports failure safely with 429 RATE_LIMITED, but NO data is lost locally:
    expect(pcSyncResult).toBe(false);
    expect(phoneSyncResult).toBe(false);
    expect(adapterPC.getStatus().state).toBe('offline');
    expect(adapterPC.getStatus().pendingCount).toBeGreaterThan(0);
    expect(adapterPhone.getStatus().state).toBe('offline');
    expect(adapterPhone.getStatus().pendingCount).toBeGreaterThan(0);

    // Verify local data is 100% preserved and untouched on both devices:
    expect(repoPC.getData().decks[0].cards[0].reps).toBe(1);
    expect(repoPhone.getData().decks[0].cards[1].reps).toBe(1);
    expect(repoPhone.getData().decks[0].cards.length).toBe(3);

    // 3. QUOTA RESETS AT MIDNIGHT UTC (or quota is unlocked):
    isD1QuotaBlocked = false;

    // Both devices resume sync:
    const pcResumeResult = await adapterPC.syncNow();
    expect(pcResumeResult).toBe(true);

    const phoneResumeResult = await adapterPhone.syncNow();
    expect(phoneResumeResult).toBe(true);

    // Second pass so PC pulls phone's new card and reviews:
    await adapterPC.syncNow();

    const finalPC = repoPC.getData();
    const finalPhone = repoPhone.getData();

    // VERIFY ZERO DATA LOSS AND COMPLETE CONVERGENCE:
    // Both devices now have all 3 cards:
    expect(finalPC.decks[0].cards.length).toBe(3);
    expect(finalPhone.decks[0].cards.length).toBe(3);

    // Card 1 review from PC preserved on both devices:
    const pcCard1 = finalPC.decks[0].cards.find((c) => c.id === 'card-1')!;
    const phoneCard1 = finalPhone.decks[0].cards.find((c) => c.id === 'card-1')!;
    expect(pcCard1.reps).toBe(1);
    expect(phoneCard1.reps).toBe(1);

    // Card 2 review from Phone preserved on both devices:
    const pcCard2 = finalPC.decks[0].cards.find((c) => c.id === 'card-2')!;
    const phoneCard2 = finalPhone.decks[0].cards.find((c) => c.id === 'card-2')!;
    expect(pcCard2.reps).toBe(1);
    expect(phoneCard2.reps).toBe(1);

    // Card 3 created on Phone preserved on both devices:
    expect(finalPC.decks[0].cards.some((c) => c.id === 'card-3-mobile')).toBe(true);
    expect(finalPhone.decks[0].cards.some((c) => c.id === 'card-3-mobile')).toBe(true);

    // Daily counters reconciled across both devices without overwriting:
    expect(finalPC.stats.days[todayStr]).toBe(2);
    expect(finalPhone.stats.days[todayStr]).toBe(2);

    adapterPC.dispose();
    adapterPhone.dispose();
  });

  it('legacyRepository emits subscriber notifications on remote commit so UI updates without page refresh', async () => {
    const repo = createLegacyRepository();
    let notified = 0;
    let latestTodayCount = 0;
    const todayStr = srsToday(Date.now());

    const unsub = repo.subscribe(() => {
      notified++;
      latestTodayCount = repo.getData().stats.days[todayStr] ?? 0;
    });

    const current = repo.getData();
    repo.commit({
      ...current,
      stats: { days: { ...current.stats.days, [todayStr]: 25 } },
    });

    expect(notified).toBe(1);
    expect(latestTodayCount).toBe(25);
    unsub();
    repo.dispose();
  });

  it('does not double-replay local reviews across repeated syncs and self-heals previously corrupted cards', async () => {
    const env = createTestEnv();
    const authReq = new Request('http://localhost:5173/api/auth/setup-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'student@example.com',
        setupToken: 'test-master-key-64-character-token-for-personal-mobile-pwa',
      }),
    });
    const authRes = await handleWorkerRequest(authReq, env);
    const { token } = (await authRes.json()) as { token: string };
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' && input.startsWith('/') ? `http://localhost:5173${input}` : input;
      return handleWorkerRequest(new Request(url, init), env);
    };

    const now = Date.now();
    const todayStr = srsToday(now);
    const repoPC = createMemoryRepository();
    const repoPhone = createMemoryRepository();

    const adapterPC = new CloudSyncAdapter({
      repository: repoPC,
      authToken: token,
      deviceId: 'dev-pc',
      fetchFn: mockFetch,
      debounceMs: 60_000,
    });
    const adapterPhone = new CloudSyncAdapter({
      repository: repoPhone,
      authToken: token,
      deviceId: 'dev-phone',
      fetchFn: mockFetch,
      debounceMs: 60_000,
    });

    // Seed a card that was reviewed twice (and even simulate a corrupted local state on PC with reps=3376, interval=36500)
    const deck: Deck = {
      id: 'd-1',
      name: 'Biology',
      createdAt: now - 86400000,
      updatedAt: now,
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: todayStr, newDone: 1, reviewDone: 1, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: [
        {
          id: 'c-1',
          front: 'ATP',
          back: 'Adenosine Triphosphate',
          reps: 3376,
          interval: 36500,
          easeFactor: 340,
          dueDate: '2126-09-22',
          state: 'review',
          lapses: 0,
          lastReviewed: now - 1000,
          history: [
            { t: now - 60000, r: 3, ivl: 1, ef: 2.5, s: 'new' },
            { t: now - 1000, r: 3, ivl: 6, ef: 2.5, s: 'review' },
          ],
        },
      ],
    };

    repoPC.commit({ version: 1, folders: [], decks: [deck], stats: { days: { [todayStr]: 25 } } });

    // Sync multiple times on PC and Phone
    for (let i = 0; i < 4; i++) {
      await adapterPC.syncNow();
      await adapterPhone.syncNow();
    }

    const pcCard = repoPC.getData().decks[0].cards[0];
    const phoneCard = repoPhone.getData().decks[0].cards[0];

    // Corrupted reps=3376 / interval=36500 / easeFactor=340 must be healed to exact 2-review state (reps=2, interval=6, ef=2.5)
    expect(pcCard.reps).toBe(2);
    expect(pcCard.interval).toBe(6);
    expect(pcCard.easeFactor).toBe(2.5);
    expect(phoneCard.reps).toBe(2);
    expect(phoneCard.interval).toBe(6);
    expect(phoneCard.easeFactor).toBe(2.5);
    expect(repoPhone.getData().stats.days[todayStr]).toBe(25);

    adapterPC.dispose();
    adapterPhone.dispose();
  });

  it('HLC counter never overflows 4-hex-digit format past 65535 ticks in the same millisecond', () => {
    let clock = createHLC('dev-test', 1000, 0xfffd);
    const h1 = formatHLC(clock);
    clock = tickHLC(clock, 1000); // 0xfffe
    const h2 = formatHLC(clock);
    clock = tickHLC(clock, 1000); // 0xffff
    const h3 = formatHLC(clock);
    clock = tickHLC(clock, 1000); // borrows +1ms -> 1001:0000
    const h4 = formatHLC(clock);

    expect(h1 < h2).toBe(true);
    expect(h2 < h3).toBe(true);
    expect(h3 < h4).toBe(true);
    expect(h4.split(':')[1]).toHaveLength(4);
  });
});
