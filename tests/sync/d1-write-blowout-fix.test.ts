import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRepository } from '../../src/lib/repo/memoryRepository';
import { CloudSyncAdapter, appDataToSyncState } from '../../src/lib/sync/syncAdapter';
import { computeChangeset } from '../../src/lib/sync-core/merge';
import type { Deck, SRSCard } from '../../src/types';
import { handleWorkerRequest } from '../../worker/index';
import type { D1PreparedStatement } from '../../worker/types';
import { createTestWorkerEnv, setupUserSession } from './boundary-edge-cases.test';

interface QueryLogEntry {
  sql: string;
  binds: unknown[];
}

function attachQuerySpy(env: ReturnType<typeof createTestWorkerEnv>) {
  const queries: QueryLogEntry[] = [];
  const origPrepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql: string): D1PreparedStatement => {
    const stmt = origPrepare(sql);
    const origBind = stmt.bind.bind(stmt);
    stmt.bind = (...values: unknown[]) => {
      const bound = origBind(...values);
      const origRun = bound.run.bind(bound);
      bound.run = async <T = unknown>() => {
        queries.push({ sql: sql.trim(), binds: values });
        return origRun<T>();
      };
      return bound;
    };
    return stmt;
  };
  return {
    queries,
    clear: () => {
      queries.length = 0;
    },
  };
}

describe('D1 Sync Write Blowout Fixes (Sections 1–7)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('Section 1 & Section 7 Item 2: dirty-checks user_meta and writes 0 rows across 10 minutes idle and repeated syncs', async () => {
    const env = createTestWorkerEnv();
    const token = 'tok-sec1';
    const userId = 'usr-sec1';
    await setupUserSession(env, token, userId);
    const spy = attachQuerySpy(env);

    const repo = createMemoryRepository();
    const decks: Deck[] = [];
    for (let i = 1; i <= 14; i++) {
      const deckId = `deck-${i}`;
      decks.push({ id: deckId, name: `Deck ${i}`, cards: [] });
      repo.setSetting(`recall.deck.scheduler.${deckId}`, 'fsrs');
      repo.setSetting(`recall.deck.retention.${deckId}`, '0.9');
    }
    repo.setSetting('recall.global.scheduler', 'fsrs');
    repo.setSetting('recall.global.retention', '0.9');
    repo.commit({ folders: [], decks, stats: { days: {} } });

    let syncFetchCalls = 0;
    const mockFetch: typeof fetch = async (input, init) => {
      syncFetchCalls++;
      return handleWorkerRequest(new Request(input, init), env);
    };

    const adapter = new CloudSyncAdapter({
      repository: repo,
      authToken: token,
      deviceId: 'dev-sec1',
      fetchFn: mockFetch,
    });

    // 1. Initial sync writes all 30 settings once
    await adapter.syncNow();
    const initialMetaUpserts = spy.queries.filter((q) =>
      q.sql.startsWith('INSERT INTO user_meta'),
    );
    expect(initialMetaUpserts.length).toBeGreaterThan(0);
    const metaTable = env.DB.tables.get('user_meta')!;
    expect(metaTable.size).toBe(30); // 14*2 deck settings + 2 global settings (NO server_clock_hlc!)
    expect(metaTable.has(`${userId}:server_clock_hlc`)).toBe(false);

    // 2. Idle for 10 full minutes (600,000 ms) + UI-only setting changes -> 0 sync calls, 0 user_meta writes
    spy.clear();
    const fetchCallsBeforeIdle = syncFetchCalls;
    repo.setSetting('recall.activeDeck', 'deck-1');
    repo.setSetting('recall.view', 'study');
    repo.setSetting('recall.mode', 'srs');
    repo.setSetting('recall.learn.session.deck-1', JSON.stringify({ step: 3 }));
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);

    expect(syncFetchCalls - fetchCallsBeforeIdle).toBe(0);
    expect(spy.queries.filter((q) => q.sql.startsWith('INSERT INTO user_meta'))).toHaveLength(0);

    // 3. Even if syncNow() is explicitly triggered when nothing changed -> 0 user_meta writes
    await adapter.syncNow();
    expect(spy.queries.filter((q) => q.sql.startsWith('INSERT INTO user_meta'))).toHaveLength(0);

    // 4. Reload adapter over same repository -> rehydrates lastSyncedSettings, writes 0 user_meta rows
    adapter.dispose();
    spy.clear();
    const reloadedAdapter = new CloudSyncAdapter({
      repository: repo,
      authToken: token,
      deviceId: 'dev-sec1',
      fetchFn: mockFetch,
    });
    expect(reloadedAdapter.hasPendingChanges()).toBe(false);
    await reloadedAdapter.syncNow();
    expect(spy.queries.filter((q) => q.sql.startsWith('INSERT INTO user_meta'))).toHaveLength(0);

    // 5. Delete a setting key -> issues explicit DELETE FROM user_meta, 0 upserts
    spy.clear();
    repo.setSetting('recall.deck.retention.deck-1', null);
    await reloadedAdapter.syncNow();
    const deleteQueries = spy.queries.filter((q) => q.sql.startsWith('DELETE FROM user_meta'));
    const upsertQueries = spy.queries.filter((q) => q.sql.startsWith('INSERT INTO user_meta'));
    expect(deleteQueries).toHaveLength(1);
    expect(deleteQueries[0].binds).toEqual([userId, 'setting:recall.deck.retention.deck-1']);
    expect(upsertQueries).toHaveLength(0);
    expect(metaTable.has(`${userId}:setting:recall.deck.retention.deck-1`)).toBe(false);

    reloadedAdapter.dispose();
  });

  it('Section 3, 4, 6 & Section 7 Item 3 & 6: grading 50 cards + editing 1 deck setting writes only changed keys and preserves data across reload', async () => {
    const env = createTestWorkerEnv();
    const token = 'tok-active-50';
    const userId = 'usr-active-50';
    await setupUserSession(env, token, userId);
    const spy = attachQuerySpy(env);

    const repo = createMemoryRepository();
    const deckId = 'deck-50-cards';
    const initialCards: SRSCard[] = [];
    for (let i = 1; i <= 50; i++) {
      initialCards.push({
        id: `card-${i}`,
        front: `Question ${i}`,
        back: `Answer ${i}`,
        reps: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: '2026-11-06',
        state: 'new',
        lapses: 0,
      });
    }

    // Seed 14 decks worth of settings (28 user_meta setting keys) + 50 cards
    const otherDecks: Deck[] = [];
    for (let i = 1; i <= 13; i++) {
      const id = `other-deck-${i}`;
      otherDecks.push({ id, name: `Other ${i}`, cards: [] });
      repo.setSetting(`recall.deck.scheduler.${id}`, 'fsrs');
      repo.setSetting(`recall.deck.retention.${id}`, '0.9');
    }
    repo.setSetting(`recall.deck.scheduler.${deckId}`, 'fsrs');
    repo.setSetting(`recall.deck.retention.${deckId}`, '0.9');

    repo.commit({
      folders: [],
      decks: [{ id: deckId, name: '50 Card Study Deck', cards: initialCards }, ...otherDecks],
      stats: { days: {} },
    });

    const mockFetch: typeof fetch = async (input, init) =>
      handleWorkerRequest(new Request(input, init), env);

    const adapter = new CloudSyncAdapter({
      repository: repo,
      authToken: token,
      deviceId: 'dev-active-50',
      fetchFn: mockFetch,
    });

    // Initial sync to establish baseline in D1
    await adapter.syncNow();
    spy.clear();

    // ACTIVE TEST (Section 7 Item 3): Grade all 50 cards + edit 1 deck setting
    const reviewTimeBase = Date.now() + 10_000;
    const gradedCards: SRSCard[] = repo.getCards(deckId).map((c, idx) => ({
      ...c,
      reps: 1,
      interval: 3,
      easeFactor: 2.5,
      dueDate: '2026-11-09',
      state: 'review',
      lastReviewed: reviewTimeBase + idx * 100,
      history: [
        {
          t: reviewTimeBase + idx * 100,
          r: 3,
          ivl: 3,
          ef: 2.5,
          s: 'new',
          scheduler: 'fsrs',
        },
      ],
    }));

    repo.commit({
      folders: [],
      decks: [{ id: deckId, name: '50 Card Study Deck', cards: gradedCards }, ...otherDecks],
      stats: { days: { '2026-11-06': 50 } },
    });
    // Edit ONE deck setting (retention 0.9 -> 0.94)
    repo.setSetting(`recall.deck.retention.${deckId}`, '0.94');

    const syncOk = await adapter.syncNow();
    expect(syncOk).toBe(true);

    // Verify exact SQL queries and row write counts during this sync!
    const metaUpserts = spy.queries.filter((q) => q.sql.startsWith('INSERT INTO user_meta'));
    const logInserts = spy.queries.filter((q) => q.sql.startsWith('INSERT OR IGNORE INTO review_logs'));
    const cardUpserts = spy.queries.filter((q) => q.sql.startsWith('INSERT OR REPLACE INTO cards'));
    const statsUpserts = spy.queries.filter((q) => q.sql.startsWith('INSERT INTO stats'));

    // 1. ONLY the 1 changed setting key was written to user_meta (not all 28!)
    expect(metaUpserts).toHaveLength(1);
    expect(metaUpserts[0].binds).toEqual([
      userId,
      `setting:recall.deck.retention.${deckId}`,
      '0.94',
      expect.any(Number),
    ]);

    // 2. 50 review_logs and 50 cards and 1 stats row written
    expect(logInserts).toHaveLength(50);
    expect(cardUpserts).toHaveLength(50);
    expect(statsUpserts).toHaveLength(1);

    // 3. Verify Section 3 Batch Reads:
    // - 0 per-card SELECT * FROM cards WHERE user_id = ? AND id = ?
    // - 1 batched SELECT * FROM cards WHERE user_id = ? AND id IN (...)
    // - 1 SELECT key, value FROM user_meta WHERE user_id = ? (0 per-key or LIKE queries)
    // - 0 user_sessions queries on second sync (cached from first sync!)
    const perCardSelects = spy.queries.filter((q) =>
      /SELECT \* FROM cards WHERE user_id = \? AND id = \?/i.test(q.sql),
    );
    const batchedCardSelects = spy.queries.filter((q) =>
      /SELECT \* FROM cards WHERE user_id = \? AND id IN/i.test(q.sql),
    );
    const metaSelects = spy.queries.filter((q) => /FROM user_meta/i.test(q.sql));
    const sessionSelects = spy.queries.filter((q) => /FROM user_sessions/i.test(q.sql));

    expect(perCardSelects).toHaveLength(0);
    expect(batchedCardSelects).toHaveLength(1);
    expect(metaSelects).toHaveLength(1);
    expect(metaSelects[0].sql).toBe('SELECT key, value FROM user_meta WHERE user_id = ?');
    expect(sessionSelects).toHaveLength(0);

    // 4. Verify Section 4 Pull Queries: no OR in pull queries, uses ORDER BY ... ASC LIMIT 500
    const pullCardSelects = spy.queries.filter((q) =>
      /SELECT \* FROM cards WHERE user_id = \? AND updated_at > \?/i.test(q.sql),
    );
    expect(pullCardSelects).toHaveLength(1);
    expect(pullCardSelects[0].sql).not.toMatch(/\bOR\b/i);
    expect(pullCardSelects[0].sql).toContain('LIMIT 500');

    // 5. DATA-INTEGRITY VERIFICATION (Section 7 Item 6):
    // Reload into a fresh repository and verify all 50 card grades, 50 review logs, and the edited setting come back intact
    const repoReloaded = createMemoryRepository();
    const adapterReloaded = new CloudSyncAdapter({
      repository: repoReloaded,
      authToken: token,
      deviceId: 'dev-reload-verify',
      fetchFn: mockFetch,
    });
    await adapterReloaded.syncNow();

    const pulledCards = repoReloaded.getCards(deckId);
    expect(pulledCards).toHaveLength(50);
    expect(pulledCards.every((c) => c.reps === 1 && c.interval === 3 && c.history?.length === 1)).toBe(
      true,
    );
    expect(repoReloaded.getSetting(`recall.deck.retention.${deckId}`)).toBe('0.94');
    expect(repoReloaded.getData().stats.days['2026-11-06']).toBe(50);

    adapter.dispose();
    adapterReloaded.dispose();
  });

  it('Section 2 Step 3 & Section 7 Item 5: backs off exponentially (5s -> 15s -> 30s -> 60s) on failure and coalesces retries', async () => {
    const env = createTestWorkerEnv();
    const token = 'tok-backoff';
    const userId = 'usr-backoff';
    await setupUserSession(env, token, userId);

    const attemptTimes: number[] = [];
    let nowMs = 1_000_000;
    let shouldFail = true;

    const flakyFetch: typeof fetch = async (input, init) => {
      attemptTimes.push(nowMs);
      if (shouldFail) {
        return new Response(JSON.stringify({ error: 'D1_ERROR: too many writes' }), {
          status: 500,
        });
      }
      return handleWorkerRequest(new Request(input, init), env);
    };

    const repo = createMemoryRepository();
    const adapter = new CloudSyncAdapter({
      repository: repo,
      authToken: token,
      deviceId: 'dev-backoff',
      fetchFn: flakyFetch,
      now: () => nowMs,
    });

    // Verify exact retry delay schedule: 5s -> 15s -> 30s -> 60s -> 60s
    expect(adapter.getRetryDelayMs(0)).toBe(5_000);
    expect(adapter.getRetryDelayMs(1)).toBe(15_000);
    expect(adapter.getRetryDelayMs(2)).toBe(30_000);
    expect(adapter.getRetryDelayMs(3)).toBe(60_000);
    expect(adapter.getRetryDelayMs(4)).toBe(60_000);

    // Trigger initial change and failed sync at t = 1,000,000
    repo.commit({
      folders: [],
      decks: [{ id: 'd-backoff', name: 'Backoff Deck', cards: [] }],
      stats: { days: {} },
    });
    await adapter.syncNow();
    expect(attemptTimes).toEqual([1_000_000]);

    // Make additional changes while in backoff — must NOT trigger early retry!
    nowMs += 2_000;
    repo.commit({
      folders: [],
      decks: [{ id: 'd-backoff', name: 'Backoff Deck Edited 1', cards: [] }],
      stats: { days: {} },
    });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(attemptTimes).toHaveLength(1);

    // Retry 1 fires at +5s (t = 1,005,000)
    nowMs += 3_000;
    await vi.advanceTimersByTimeAsync(3_000);
    expect(attemptTimes).toEqual([1_000_000, 1_005_000]);

    // Retry 2 fires at +15s (t = 1,020,000)
    nowMs += 15_000;
    await vi.advanceTimersByTimeAsync(15_000);
    expect(attemptTimes).toEqual([1_000_000, 1_005_000, 1_020_000]);

    // Retry 3 fires at +30s (t = 1,050,000)
    nowMs += 30_000;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(attemptTimes).toEqual([1_000_000, 1_005_000, 1_020_000, 1_050_000]);

    // Retry 4 fires at +60s (t = 1,110,000) and succeeds in a single coalesced push
    shouldFail = false;
    nowMs += 60_000;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(attemptTimes).toEqual([1_000_000, 1_005_000, 1_020_000, 1_050_000, 1_110_000]);
    expect(adapter.getStatus().state).toBe('synced');

    adapter.dispose();
  });

  it('Section 2 Step 4 & Section 7 Item 4: Two-tab leader election ensures only one tab pushes to D1', async () => {
    const env = createTestWorkerEnv();
    const token = 'tok-twotab';
    const userId = 'usr-twotab';
    await setupUserSession(env, token, userId);

    let tab1Fetches = 0;
    let tab2Fetches = 0;

    const repo = createMemoryRepository();
    const sharedDeviceId = 'dev-shared-browser';

    const tab1 = new CloudSyncAdapter({
      repository: repo,
      authToken: token,
      deviceId: sharedDeviceId,
      enableLeaderElection: true,
      fetchFn: async (input, init) => {
        tab1Fetches++;
        return handleWorkerRequest(new Request(input, init), env);
      },
    });

    const tab2 = new CloudSyncAdapter({
      repository: repo,
      authToken: token,
      deviceId: sharedDeviceId,
      enableLeaderElection: true,
      fetchFn: async (input, init) => {
        tab2Fetches++;
        return handleWorkerRequest(new Request(input, init), env);
      },
    });

    expect(tab1.isLeader()).toBe(true);
    expect(tab2.isLeader()).toBe(false);

    // Make changes and trigger syncs on both tabs
    repo.commit({
      folders: [],
      decks: [{ id: 'deck-tab-test', name: 'Two Tab Deck', cards: [] }],
      stats: { days: {} },
    });

    await tab2.syncNow();
    await tab1.syncNow();

    // Only Tab 1 (the leader) pushed to D1; Tab 2 issued 0 fetch calls!
    expect(tab2Fetches).toBe(0);
    expect(tab1Fetches).toBeGreaterThan(0);

    // When Tab 1 closes, Tab 2 seamlessly takes over leadership
    tab1.dispose();
    expect(tab2.isLeader()).toBe(true);

    tab2.dispose();
  });

  it('Section 4 Step 3: paginates large pulls in chunks of 500 rows with cursor continuation', async () => {
    const env = createTestWorkerEnv();
    const token = 'tok-page-1200';
    const userId = 'usr-page-1200';
    await setupUserSession(env, token, userId);

    const repoPush = createMemoryRepository();
    const cards: SRSCard[] = [];
    for (let i = 1; i <= 1200; i++) {
      cards.push({
        id: `c-page-${i}`,
        front: `Front ${i}`,
        back: `Back ${i}`,
        reps: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: '2026-11-06',
        state: 'new',
        lapses: 0,
      });
    }
    repoPush.commit({
      folders: [],
      decks: [{ id: 'd-1200', name: '1200 Cards', cards }],
      stats: { days: {} },
    });

    const mockFetch: typeof fetch = async (input, init) =>
      handleWorkerRequest(new Request(input, init), env);

    const pushAdapter = new CloudSyncAdapter({
      repository: repoPush,
      authToken: token,
      deviceId: 'dev-push-1200',
      fetchFn: mockFetch,
    });
    await pushAdapter.syncNow();

    // Fresh client pulls the 1,200 cards across 3 paginated requests (500 + 500 + 200)
    let pullRequests = 0;
    const countingFetch: typeof fetch = async (input, init) => {
      pullRequests++;
      return handleWorkerRequest(new Request(input, init), env);
    };

    const repoPull = createMemoryRepository();
    const pullAdapter = new CloudSyncAdapter({
      repository: repoPull,
      authToken: token,
      deviceId: 'dev-pull-1200',
      fetchFn: countingFetch,
    });

    await pullAdapter.syncNow();
    expect(pullRequests).toBe(3);
    expect(repoPull.getCards('d-1200')).toHaveLength(1200);

    pushAdapter.dispose();
    pullAdapter.dispose();
  });

  it('Write Blowout Fix: 1,100 existing cards and 1 card review writes EXACTLY 1 card and 1 review log to D1 (NOT 1,100 cards)', async () => {
    const env = createTestWorkerEnv();
    const token = 'tok-blowout-1100';
    const userId = 'usr-blowout-1100';
    await setupUserSession(env, token, userId);
    const spy = attachQuerySpy(env);

    const repo = createMemoryRepository();
    const cards: SRSCard[] = [];
    for (let i = 1; i <= 1100; i++) {
      cards.push({
        id: `card-blowout-${i}`,
        front: `Front ${i}`,
        back: `Back ${i}`,
        reps: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: '2026-11-07',
        state: 'new',
        lapses: 0,
      });
    }
    repo.commit({
      folders: [],
      decks: [{ id: 'deck-1100', name: '1100 Deck', cards }],
      stats: { days: {} },
    });

    const mockFetch: typeof fetch = async (input, init) =>
      handleWorkerRequest(new Request(input, init), env);

    const adapter = new CloudSyncAdapter({
      repository: repo,
      authToken: token,
      deviceId: 'dev-blowout-1100',
      fetchFn: mockFetch,
    });

    // 1. Initial sync uploads all 1,100 cards once
    await adapter.syncNow();
    expect(adapter.getStatus().state).toBe('synced');
    expect(adapter.hasPendingChanges()).toBe(false);

    // 2. Idle sync / syncNow without changes writes ZERO cards and ZERO review logs
    spy.clear();
    await adapter.syncNow();
    const idleCardWrites = spy.queries.filter((q) => q.sql.startsWith('INSERT OR REPLACE INTO cards'));
    const idleLogWrites = spy.queries.filter((q) => q.sql.startsWith('INSERT OR IGNORE INTO review_logs'));
    expect(idleCardWrites).toHaveLength(0);
    expect(idleLogWrites).toHaveLength(0);

    // 3. User reviews EXACTLY 1 card
    spy.clear();
    const reviewedCard = { ...cards[0], reps: 1, interval: 1, state: 'learning' as const, lastReviewed: Date.now() };
    const historyEntry = { t: Date.now(), r: 3 as const, ivl: 1, ef: 2.5, s: 'learning' as const };
    reviewedCard.history = [historyEntry];
    const currentData = repo.getData();
    const updatedCards = currentData.decks[0].cards.map((c) =>
      c.id === 'card-blowout-1' ? reviewedCard : c,
    );
    repo.commit({
      ...currentData,
      decks: [{ ...currentData.decks[0], cards: updatedCards }],
    });
    expect(adapter.hasPendingChanges()).toBe(true);

    // 4. Perform sync after grading 1 card: exactly 1 card write and 1 review log write
    await adapter.syncNow();
    const cardWrites = spy.queries.filter((q) => q.sql.startsWith('INSERT OR REPLACE INTO cards'));
    const logWrites = spy.queries.filter((q) => q.sql.startsWith('INSERT OR IGNORE INTO review_logs'));
    expect(cardWrites).toHaveLength(1);
    expect(logWrites).toHaveLength(1);

    // Verify which card was written
    expect(cardWrites[0].binds[0]).toBe('card-blowout-1');

    // 5. Subsequent sync without changes: 0 card writes, 0 log writes
    spy.clear();
    await adapter.syncNow();
    const postSyncCardWrites = spy.queries.filter((q) => q.sql.startsWith('INSERT OR REPLACE INTO cards'));
    const postSyncLogWrites = spy.queries.filter((q) => q.sql.startsWith('INSERT OR IGNORE INTO review_logs'));
    expect(postSyncCardWrites).toHaveLength(0);
    expect(postSyncLogWrites).toHaveLength(0);

    adapter.dispose();
  });
});
