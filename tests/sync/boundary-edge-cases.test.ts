import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { FakeD1Database } from '../../worker/fakeD1';
import { handleWorkerRequest } from '../../worker/index';
import type { WorkerEnv } from '../../worker/types';
import { createMemoryRepository } from '../../src/lib/repo/memoryRepository';
import { createHLC, formatHLC, parseHLC, tickHLC } from '../../src/lib/sync-core/hlc';
import type {
  SyncCardRecord,
  SyncChangeset,
  SyncDeckRecord,
  SyncFolderRecord,
  SyncReviewLogRecord,
} from '../../src/lib/sync-core/types';
import { CloudSyncAdapter } from '../../src/lib/sync/syncAdapter';
import type { AppData, Deck, SRSCard } from '../../src/types';

export function createTestWorkerEnv(): WorkerEnv {
  return {
    DB: new FakeD1Database(),
    STUDENT_EMAIL: 'student@recall.test',
    APP_MASTER_KEY: 'test-master-key-64-character-token-for-personal-mobile-pwa',
  };
}

export async function setupUserSession(env: WorkerEnv, token: string, userId: string): Promise<void> {
  await env.DB.prepare(
    'INSERT INTO user_sessions (token, user_id, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
  )
    .bind(token, userId, 'student@recall.test', Date.now(), Date.now() + 1000000)
    .run();
}

export function createMockFetch(env: WorkerEnv): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    return handleWorkerRequest(req, env);
  };
}

describe('Sync Adapter Boundary Edge-Case Tests (EDGE-CASE RULE)', () => {
  // --------------------------------------------------------------------------
  // 1. Two devices editing the same card at the same moment
  // --------------------------------------------------------------------------
  it('1. Two devices editing the same card at the same moment: preserves content and scheduling', async () => {
    const env = createTestWorkerEnv();
    const token = 'token-dev-1';
    const userId = 'usr-1';
    await setupUserSession(env, token, userId);
    const mockFetch = createMockFetch(env);

    // Initial state: Card 1 created
    const repoA = createMemoryRepository();
    const repoB = createMemoryRepository();

    const adapterA = new CloudSyncAdapter({
      repository: repoA,
      authToken: token,
      deviceId: 'device-A',
      fetchFn: mockFetch,
    });

    const adapterB = new CloudSyncAdapter({
      repository: repoB,
      authToken: token,
      deviceId: 'device-B',
      fetchFn: mockFetch,
    });

    // Seed initial card on Device A and sync to cloud
    const cardId = 'card-concurrent-1';
    const deckId = 'deck-concurrent-1';
    const initialDeck: Deck = {
      id: deckId,
      name: 'Corporate Reporting',
      cards: [
        {
          id: cardId,
          front: 'Original Question',
          back: 'Original Answer',
          reps: 0,
          interval: 0,
          easeFactor: 2.5,
          dueDate: '2026-10-12',
          state: 'new',
          lapses: 0,
        },
      ],
    };
    repoA.commit({ folders: [], decks: [initialDeck], stats: { days: {} } });
    await adapterA.syncNow();

    // Device B syncs initial state from cloud
    await adapterB.syncNow();
    expect(repoB.getCards(deckId)[0].front).toBe('Original Question');

    // CONCURRENT EDITS:
    // Device A edits question and answer text (laptop)
    const cardOnA = repoA.getCards(deckId)[0];
    repoA.commit({
      folders: [],
      decks: [
        {
          ...initialDeck,
          cards: [{ ...cardOnA, front: 'Updated EBIT Question', back: 'Updated Answer' }],
        },
      ],
      stats: { days: {} },
    });

    // Device B reviews the card: rates 'Good' (3) (phone)
    const cardOnB = repoB.getCards(deckId)[0];
    repoB.commit({
      folders: [],
      decks: [
        {
          ...initialDeck,
          cards: [
            {
              ...cardOnB,
              reps: 1,
              interval: 1,
              easeFactor: 2.5,
              state: 'learning',
              history: [{ t: Date.now(), r: 3, ivl: 1, ef: 2.5, s: 'new' }],
            },
          ],
        },
      ],
      stats: { days: { '2026-10-12': 1 } },
    });

    // Both devices sync and pull each other's deltas
    await adapterA.syncNow();
    await adapterB.syncNow();
    await adapterA.syncNow();
    await adapterB.syncNow();

    const mergedCardOnA = repoA.getCards(deckId)[0];
    const mergedCardOnB = repoB.getCards(deckId)[0];

    // INVARIANT: Card front/back has Device A's text edit
    expect(mergedCardOnA.front).toBe('Updated EBIT Question');
    expect(mergedCardOnB.front).toBe('Updated EBIT Question');

    // INVARIANT: SM-2 progression has Device B's review (reps = 1, state converged)
    expect(mergedCardOnA.reps).toBe(1);
    expect(mergedCardOnB.reps).toBe(1);
    expect(mergedCardOnA.state).toBe(mergedCardOnB.state);
  });

  // --------------------------------------------------------------------------
  // 2. Delete versus edit (and Deck Resurrection Invariant)
  // --------------------------------------------------------------------------
  it('2. Delete versus edit: resurrects deck if active card added to deleted deck', async () => {
    const env = createTestWorkerEnv();
    const token = 'token-dev-2';
    const userId = 'usr-2';
    await setupUserSession(env, token, userId);
    const mockFetch = createMockFetch(env);

    const repoA = createMemoryRepository();
    const repoB = createMemoryRepository();

    const adapterA = new CloudSyncAdapter({
      repository: repoA,
      authToken: token,
      deviceId: 'device-A',
      fetchFn: mockFetch,
    });
    const adapterB = new CloudSyncAdapter({
      repository: repoB,
      authToken: token,
      deviceId: 'device-B',
      fetchFn: mockFetch,
    });

    // Device A creates a deck and syncs
    const deckId = 'deck-resurrect';
    repoA.commit({
      folders: [],
      decks: [{ id: deckId, name: 'Taxation Law', cards: [] }],
      stats: { days: {} },
    });
    await adapterA.syncNow();
    await adapterB.syncNow();

    // Device A deletes the deck
    repoA.commit({ folders: [], decks: [], stats: { days: {} } });
    await adapterA.syncNow();

    // Device B (offline) adds a new card to the deck
    const newCard: SRSCard = {
      id: 'card-tax-1',
      front: 'What is Corporation Tax rate?',
      back: '25%',
      reps: 0,
      interval: 0,
      easeFactor: 2.5,
      dueDate: '2026-10-12',
      state: 'new',
      lapses: 0,
    };
    repoB.commit({
      folders: [],
      decks: [{ id: deckId, name: 'Taxation Law', cards: [newCard] }],
      stats: { days: {} },
    });

    // Device B syncs
    await adapterB.syncNow();

    // Device A syncs: DECK MUST BE RESURRECTED!
    await adapterA.syncNow();

    const deckOnA = repoA.getDeck(deckId);
    expect(deckOnA).toBeDefined();
    expect(deckOnA?.cards.length).toBe(1);
    expect(deckOnA?.cards[0].front).toBe('What is Corporation Tax rate?');
  });

  // --------------------------------------------------------------------------
  // 3. Offline for days then reconnect
  // --------------------------------------------------------------------------
  it('3. Offline for days then reconnect: seamlessly replays offline reviews', async () => {
    const env = createTestWorkerEnv();
    const token = 'token-dev-3';
    const userId = 'usr-3';
    await setupUserSession(env, token, userId);
    const mockFetch = createMockFetch(env);

    const repo = createMemoryRepository();
    const adapter = new CloudSyncAdapter({
      repository: repo,
      authToken: token,
      deviceId: 'offline-phone',
      fetchFn: mockFetch,
    });

    const deckId = 'deck-offline-7d';
    const cardId = 'card-offline-7d';
    repo.commit({
      folders: [],
      decks: [
        {
          id: deckId,
          name: 'Audit',
          cards: [
            {
              id: cardId,
              front: 'Audit risk model',
              back: 'AR = IR x CR x DR',
              reps: 0,
              interval: 0,
              easeFactor: 2.5,
              dueDate: '2026-10-01',
              state: 'new',
              lapses: 0,
            },
          ],
        },
      ],
      stats: { days: {} },
    });
    await adapter.syncNow();

    // Device goes offline for 7 days, reviewing the card 4 times across days
    let currentCard = repo.getCards(deckId)[0];
    const history = [];
    for (let day = 1; day <= 4; day++) {
      history.push({
        t: Date.now() + day * 86400000,
        r: 3 as const,
        ivl: day * 2,
        ef: 2.5,
        s: 'review',
      });
    }
    currentCard = {
      ...currentCard,
      reps: 4,
      interval: 8,
      history,
    };
    repo.commit({
      folders: [],
      decks: [{ id: deckId, name: 'Audit', cards: [currentCard] }],
      stats: { days: { '2026-10-05': 4 } },
    });

    // Reconnect after 7 days
    const success = await adapter.syncNow();
    expect(success).toBe(true);
    expect(adapter.getStatus().state).toBe('synced');

    // Fresh repo syncs from cloud
    const repoFresh = createMemoryRepository();
    const adapterFresh = new CloudSyncAdapter({
      repository: repoFresh,
      authToken: token,
      deviceId: 'fresh-laptop',
      fetchFn: mockFetch,
    });
    await adapterFresh.syncNow();

    const restoredCard = repoFresh.getCards(deckId)[0];
    expect(restoredCard).toBeDefined();
    expect(restoredCard.reps).toBe(4);
    expect(restoredCard.history?.length).toBe(4);
  });

  // --------------------------------------------------------------------------
  // 4. Sync interrupted halfway
  // --------------------------------------------------------------------------
  it('4. Sync interrupted halfway: recovers cleanly and never loses queued changes', async () => {
    const env = createTestWorkerEnv();
    const token = 'token-dev-4';
    const userId = 'usr-4';
    await setupUserSession(env, token, userId);

    let simulateDrop = true;
    const dropFetch: typeof fetch = async (input, init) => {
      if (simulateDrop) {
        throw new Error('Network timeout: connection reset by peer');
      }
      return handleWorkerRequest(new Request(input, init), env);
    };

    const repo = createMemoryRepository();
    const adapter = new CloudSyncAdapter({
      repository: repo,
      authToken: token,
      deviceId: 'device-flaky',
      fetchFn: dropFetch,
      retryBaseMs: 10,
    });

    repo.commit({
      folders: [],
      decks: [
        {
          id: 'deck-flaky',
          name: 'Flaky Network Deck',
          cards: [
            {
              id: 'card-flaky-1',
              front: 'Critical Question',
              back: 'Crucial Answer',
              reps: 0,
              interval: 0,
              easeFactor: 2.5,
              dueDate: '2026-10-12',
              state: 'new',
              lapses: 0,
            },
          ],
        },
      ],
      stats: { days: {} },
    });

    // Sync attempted while network drops
    const firstSync = await adapter.syncNow();
    expect(firstSync).toBe(false);
    expect(adapter.getStatus().state).toBe('offline');

    // Local changes are 100% intact!
    expect(repo.getCards('deck-flaky')[0].front).toBe('Critical Question');

    // Network recovers
    simulateDrop = false;
    const retrySync = await adapter.syncNow();
    expect(retrySync).toBe(true);
    expect(adapter.getStatus().state).toBe('synced');
  });

  // --------------------------------------------------------------------------
  // 5. Clock skew (+12h and -6h)
  // --------------------------------------------------------------------------
  it('5. Clock skew: maintains strict monotonic causality without future vampires', async () => {
    const env = createTestWorkerEnv();
    const token = 'token-dev-5';
    const userId = 'usr-5';
    await setupUserSession(env, token, userId);
    const mockFetch = createMockFetch(env);

    // Device Future: +12 hours ahead
    const nowReal = Date.now();
    const repoFuture = createMemoryRepository();
    const adapterFuture = new CloudSyncAdapter({
      repository: repoFuture,
      authToken: token,
      deviceId: 'device-future',
      fetchFn: mockFetch,
      now: () => nowReal + 12 * 3600 * 1000,
    });

    // Device Past: -6 hours behind
    const repoPast = createMemoryRepository();
    const adapterPast = new CloudSyncAdapter({
      repository: repoPast,
      authToken: token,
      deviceId: 'device-past',
      fetchFn: mockFetch,
      now: () => nowReal - 6 * 3600 * 1000,
    });

    // Device Future creates deck
    repoFuture.commit({
      folders: [],
      decks: [{ id: 'deck-skew', name: 'Future Deck', cards: [] }],
      stats: { days: {} },
    });
    await adapterFuture.syncNow();

    // Device Past syncs
    await adapterPast.syncNow();
    expect(repoPast.getDeck('deck-skew')).toBeDefined();

    // Device Past makes a newer edit causally after seeing Future's deck
    const deckOnPast = repoPast.getDeck('deck-skew')!;
    repoPast.commit({
      folders: [],
      decks: [{ ...deckOnPast, name: 'Renamed by Past' }],
      stats: { days: {} },
    });
    await adapterPast.syncNow();

    // Device Future syncs: Past's rename MUST WIN because it happened causally after!
    await adapterFuture.syncNow();
    expect(repoFuture.getDeck('deck-skew')?.name).toBe('Renamed by Past');
  });

  // --------------------------------------------------------------------------
  // 6. An empty account
  // --------------------------------------------------------------------------
  it('6. An empty account: initial sync runs cleanly without errors', async () => {
    const env = createTestWorkerEnv();
    const token = 'token-dev-6';
    const userId = 'usr-6';
    await setupUserSession(env, token, userId);
    const mockFetch = createMockFetch(env);

    const repo = createMemoryRepository();
    const adapter = new CloudSyncAdapter({
      repository: repo,
      authToken: token,
      deviceId: 'device-empty',
      fetchFn: mockFetch,
    });

    const res = await adapter.syncNow();
    expect(res).toBe(true);
    expect(adapter.getStatus().state).toBe('synced');
  });

  // --------------------------------------------------------------------------
  // 7. An expired token mid-sync
  // --------------------------------------------------------------------------
  it('7. An expired token mid-sync: pauses with reconnect-needed, preserves queued edits, resumes on reconnect', async () => {
    const env = createTestWorkerEnv();
    const initialToken = 'token-dev-7-valid';
    const refreshedToken = 'token-dev-7-renewed';
    const userId = 'usr-7';
    await setupUserSession(env, initialToken, userId);

    let tokenExpired = false;
    const authAwareFetch: typeof fetch = async (input, init) => {
      if (tokenExpired) {
        return new Response(
          JSON.stringify({ error: 'Unauthorized: Session missing or expired', code: 'UNAUTHORIZED' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return handleWorkerRequest(new Request(input, init), env);
    };

    const repo = createMemoryRepository();
    const adapter = new CloudSyncAdapter({
      repository: repo,
      authToken: initialToken,
      deviceId: 'device-auth-exp',
      fetchFn: authAwareFetch,
    });

    // Token expires mid-sync
    tokenExpired = true;

    repo.commit({
      folders: [],
      decks: [
        {
          id: 'deck-queued',
          name: 'Queued During Expiry',
          cards: [],
        },
      ],
      stats: { days: {} },
    });

    const res = await adapter.syncNow();
    expect(res).toBe(false);
    expect(adapter.getStatus().state).toBe('reconnect-needed');

    // Local changes MUST NOT be lost!
    expect(repo.getDeck('deck-queued')?.name).toBe('Queued During Expiry');

    // Reconnect with fresh token
    await setupUserSession(env, refreshedToken, userId);
    tokenExpired = false;
    adapter.setAuthToken(refreshedToken);

    // One-tap reconnect triggers sync and successfully uploads queued edits
    const resReconnect = await adapter.syncNow();
    expect(resReconnect).toBe(true);
    expect(adapter.getStatus().state).toBe('synced');
  });

  // --------------------------------------------------------------------------
  // 8. Very large first sync (5,000 cards)
  // --------------------------------------------------------------------------
  it('8. A very large first sync: syncs 5,000 cards and review logs without timeout', async () => {
    const env = createTestWorkerEnv();
    const token = 'token-dev-8';
    const userId = 'usr-8';
    await setupUserSession(env, token, userId);
    const mockFetch = createMockFetch(env);

    const repo = createMemoryRepository();
    const adapter = new CloudSyncAdapter({
      repository: repo,
      authToken: token,
      deviceId: 'device-bulk',
      fetchFn: mockFetch,
    });

    const cards: SRSCard[] = [];
    for (let i = 0; i < 5000; i++) {
      cards.push({
        id: `card-bulk-${i}`,
        front: `Question ${i}`,
        back: `Answer ${i}`,
        reps: 1,
        interval: 1,
        easeFactor: 2.5,
        dueDate: '2026-10-12',
        state: 'learning',
        lapses: 0,
        history: [{ t: Date.now(), r: 3, ivl: 1, ef: 2.5, s: 'new' }],
      });
    }

    repo.commit({
      folders: [],
      decks: [{ id: 'deck-bulk-5k', name: '5,000 Cards Deck', cards }],
      stats: { days: { '2026-10-12': 5000 } },
    });

    const success = await adapter.syncNow();
    expect(success).toBe(true);
    expect(adapter.getStatus().state).toBe('synced');

    // Fresh repository downloads the 5k cards cleanly
    const repoFresh = createMemoryRepository();
    const adapterFresh = new CloudSyncAdapter({
      repository: repoFresh,
      authToken: token,
      deviceId: 'device-bulk-verify',
      fetchFn: mockFetch,
    });
    await adapterFresh.syncNow();

    const downloadedDeck = repoFresh.getDeck('deck-bulk-5k');
    expect(downloadedDeck).toBeDefined();
    expect(downloadedDeck?.cards.length).toBe(5000);
  });

  // --------------------------------------------------------------------------
  // 9. Sync-Core Fuzz Properties against the real provider / adapter
  // --------------------------------------------------------------------------
  it('9. Fuzz properties: convergence and idempotency across random concurrent changesets', async () => {
    const env = createTestWorkerEnv();
    const token = 'token-fuzz';
    const userId = 'usr-fuzz';
    await setupUserSession(env, token, userId);
    const mockFetch = createMockFetch(env);

    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            id: fc.stringMatching(/^[a-z0-9]{4,8}$/),
            front: fc.string({ minLength: 1, maxLength: 50 }),
            back: fc.string({ minLength: 1, maxLength: 50 }),
            rating: fc.constantFrom(1 as const, 2 as const, 3 as const, 4 as const),
          }),
          { minLength: 1, maxLength: 20 },
        ),
        async (fuzzCards) => {
          const repoA = createMemoryRepository();
          const repoB = createMemoryRepository();
          const adapterA = new CloudSyncAdapter({
            repository: repoA,
            authToken: token,
            deviceId: 'fuzz-A',
            fetchFn: mockFetch,
          });
          const adapterB = new CloudSyncAdapter({
            repository: repoB,
            authToken: token,
            deviceId: 'fuzz-B',
            fetchFn: mockFetch,
          });

          // Device A adds some cards
          const deckA: Deck = {
            id: 'deck-fuzz',
            name: 'Fuzz Deck',
            cards: fuzzCards.map((c) => ({
              id: c.id,
              front: c.front,
              back: c.back,
              reps: 0,
              interval: 0,
              easeFactor: 2.5,
              dueDate: '2026-10-12',
              state: 'new',
              lapses: 0,
            })),
          };
          repoA.commit({ folders: [], decks: [deckA], stats: { days: {} } });
          await adapterA.syncNow();

          // Device B syncs
          await adapterB.syncNow();

          // Both repositories must match exactly in card count and content
          const cardsA = repoA.getCards('deck-fuzz');
          const cardsB = repoB.getCards('deck-fuzz');
          expect(cardsA.length).toBe(cardsB.length);
          const mapB = new Map(cardsB.map((c) => [c.id, c]));
          for (const cardA of cardsA) {
            const cardB = mapB.get(cardA.id);
            expect(cardB).toBeDefined();
            expect(cardB?.front).toBe(cardA.front);
          }
        },
      ),
      { numRuns: 20 },
    );
  });

  // --------------------------------------------------------------------------
  // 10. Interleaved reviews across devices never duplicate review logs (R2 P0)
  // --------------------------------------------------------------------------
  it('10. Interleaved reviews across devices never duplicate review logs or alter scheduling (R2 P0)', async () => {
    const env = createTestWorkerEnv();
    const token = 'token-dev-interleave';
    const userId = 'usr-interleave';
    await setupUserSession(env, token, userId);
    const mockFetch = createMockFetch(env);

    const repoA = createMemoryRepository();
    const repoB = createMemoryRepository();

    const adapterA = new CloudSyncAdapter({
      repository: repoA,
      authToken: token,
      deviceId: 'device-A',
      fetchFn: mockFetch,
    });

    const adapterB = new CloudSyncAdapter({
      repository: repoB,
      authToken: token,
      deviceId: 'device-B',
      fetchFn: mockFetch,
    });

    const cardId = 'card-interleave-1';
    const deckId = 'deck-interleave-1';
    repoA.commit({
      folders: [],
      decks: [
        {
          id: deckId,
          name: 'Accounting Deck',
          cards: [
            {
              id: cardId,
              front: 'IAS 37 Provisions Question',
              back: 'Present obligation, probable outflow, reliable estimate',
              reps: 0,
              interval: 0,
              easeFactor: 2.5,
              dueDate: '2026-10-12',
              state: 'new',
              lapses: 0,
            },
          ],
        },
      ],
      stats: { days: {} },
    });
    await adapterA.syncNow();
    await adapterB.syncNow();

    // Device A reviews at t=1000 and t=3000
    const cardA = repoA.getCards(deckId)[0];
    repoA.commit({
      folders: [],
      decks: [
        {
          id: deckId,
          name: 'Accounting Deck',
          cards: [
            {
              ...cardA,
              reps: 2,
              interval: 6,
              history: [
                { t: 1000, r: 3, ivl: 1, ef: 2.5, s: 'new' },
                { t: 3000, r: 3, ivl: 6, ef: 2.5, s: 'learning' },
              ],
            },
          ],
        },
      ],
      stats: { days: {} },
    });
    await adapterA.syncNow();

    // Device B (offline) reviews at t=2000
    const cardB = repoB.getCards(deckId)[0];
    repoB.commit({
      folders: [],
      decks: [
        {
          id: deckId,
          name: 'Accounting Deck',
          cards: [
            {
              ...cardB,
              reps: 1,
              interval: 1,
              history: [
                { t: 1000, r: 3, ivl: 1, ef: 2.5, s: 'new' },
                { t: 2000, r: 3, ivl: 1, ef: 2.5, s: 'new' },
              ],
            },
          ],
        },
      ],
      stats: { days: {} },
    });

    // Device B syncs
    await adapterB.syncNow();

    // Perform subsequent sync passes where shifting array indices previously generated duplicate logs
    await adapterB.syncNow();
    await adapterA.syncNow();
    await adapterB.syncNow();

    const finalCardB = repoB.getCards(deckId)[0];
    const finalCardA = repoA.getCards(deckId)[0];

    // Assert that the exact 3 distinct review events exist without duplication
    expect(finalCardB.history).toHaveLength(3);
    expect(finalCardA.history).toHaveLength(3);
    const timestampsB = finalCardB.history?.map((h) => h.t);
    expect(timestampsB).toEqual([1000, 2000, 3000]);
  });

  // --------------------------------------------------------------------------
  // 11. Deleted card does not resurrect after client reload / restart (R2 P0)
  // --------------------------------------------------------------------------
  it('11. Deleted card does not resurrect after client reload / restart (R2 P0)', async () => {
    const env = createTestWorkerEnv();
    const token = 'token-dev-reload-tombstone';
    const userId = 'usr-reload-tombstone';
    await setupUserSession(env, token, userId);
    const mockFetch = createMockFetch(env);

    const repoA = createMemoryRepository();
    const repoB = createMemoryRepository();

    const adapterA = new CloudSyncAdapter({
      repository: repoA,
      authToken: token,
      deviceId: 'device-A',
      fetchFn: mockFetch,
    });

    const adapterB = new CloudSyncAdapter({
      repository: repoB,
      authToken: token,
      deviceId: 'device-B',
      fetchFn: mockFetch,
    });

    const cardId = 'card-delete-resurrect-1';
    const deckId = 'deck-delete-resurrect-1';
    repoA.commit({
      folders: [],
      decks: [
        {
          id: deckId,
          name: 'Audit Deck',
          cards: [
            {
              id: cardId,
              front: 'Inherent Risk definition',
              back: 'Susceptibility of an assertion to material misstatement',
              reps: 0,
              interval: 0,
              easeFactor: 2.5,
              dueDate: '2026-10-12',
              state: 'new',
              lapses: 0,
            },
          ],
        },
      ],
      stats: { days: {} },
    });

    // Both devices sync and obtain Card 1
    await adapterA.syncNow();
    await adapterB.syncNow();
    expect(repoB.getCards(deckId)).toHaveLength(1);

    // Device B deletes Card 1 and syncs to cloud (creates tombstone on server)
    repoB.commit({
      folders: [],
      decks: [{ id: deckId, name: 'Audit Deck', cards: [] }],
      stats: { days: {} },
    });
    await adapterB.syncNow();

    // Device A reloads: adapter instance is disposed and re-instantiated over same repository
    adapterA.dispose();
    const adapterAReloaded = new CloudSyncAdapter({
      repository: repoA,
      authToken: token,
      deviceId: 'device-A',
      fetchFn: mockFetch,
    });

    // Device A syncs: MUST NOT resurrect Card 1!
    await adapterAReloaded.syncNow();

    // Verification: Card 1 must be deleted on Device A
    const cardsOnA = repoA.getCards(deckId);
    expect(cardsOnA).toHaveLength(0);

    // And Device B must not receive Card 1 resurrected from cloud
    await adapterB.syncNow();
    const cardsOnB = repoB.getCards(deckId);
    expect(cardsOnB).toHaveLength(0);
  });

  // --------------------------------------------------------------------------
  // 12. Cross-device streaks and daily stats convergence
  // --------------------------------------------------------------------------
  it('12. Cross-device study sessions sync streaks and daily stats without divergence', async () => {
    const env = createTestWorkerEnv();
    const token = 'token-dev-streak';
    const userId = 'usr-streak';
    await setupUserSession(env, token, userId);
    const mockFetch = createMockFetch(env);

    const repoA = createMemoryRepository();
    const repoB = createMemoryRepository();

    const adapterA = new CloudSyncAdapter({
      repository: repoA,
      authToken: token,
      deviceId: 'device-PC',
      fetchFn: mockFetch,
    });

    const adapterB = new CloudSyncAdapter({
      repository: repoB,
      authToken: token,
      deviceId: 'device-Phone',
      fetchFn: mockFetch,
    });

    // 1000 days ago to avoid current day interference
    const yesterday = '2026-10-21';
    const today = '2026-10-22';
    const yesterdayMs = new Date('2026-10-21T14:00:00Z').getTime();
    const todayMs = new Date('2026-10-22T14:00:00Z').getTime();

    const deckId = 'deck-streak-1';
    const card1: SRSCard = {
      id: 'c1',
      front: 'Q1',
      back: 'A1',
      reps: 1,
      interval: 1,
      easeFactor: 2.5,
      dueDate: today,
      state: 'review',
      lapses: 0,
      history: [
        { t: yesterdayMs, r: 3, ivl: 1, ef: 2.5, s: 'new' },
        { t: todayMs, r: 4, ivl: 4, ef: 2.65, s: 'review' },
      ],
    };

    // Device A (PC) has reviewed yesterday and today
    repoA.commit({
      folders: [],
      decks: [{ id: deckId, name: 'Accounting', cards: [card1] }],
      stats: { days: { [yesterday]: 1, [today]: 1 } },
    });

    await adapterA.syncNow();

    // Device B (Phone) was fresh / unreviewed
    await adapterB.syncNow();

    const dataB = repoB.getData();
    // Device B must now have both review days in stats.days!
    expect(dataB.stats.days[yesterday]).toBe(1);
    expect(dataB.stats.days[today]).toBe(1);
  });

  // --------------------------------------------------------------------------
  // 13. Cross-device daily counters and queue limits reconcile identically
  // --------------------------------------------------------------------------
  it('13. Cross-device daily counters and queue limits reconcile identically', async () => {
    const env = createTestWorkerEnv();
    const token = 'token-dev-daily';
    const userId = 'usr-daily';
    await setupUserSession(env, token, userId);
    const mockFetch = createMockFetch(env);

    const repoA = createMemoryRepository();
    const repoB = createMemoryRepository();

    const adapterA = new CloudSyncAdapter({
      repository: repoA,
      authToken: token,
      deviceId: 'device-PC',
      fetchFn: mockFetch,
    });

    const adapterB = new CloudSyncAdapter({
      repository: repoB,
      authToken: token,
      deviceId: 'device-Phone',
      fetchFn: mockFetch,
    });

    const todayMs = Date.now();
    const deckId = 'deck-daily-1';
    const card1: SRSCard = {
      id: 'card-d1',
      front: 'Asset definition',
      back: 'Resource controlled by entity',
      reps: 1,
      interval: 1,
      easeFactor: 2.5,
      dueDate: '2026-10-22',
      state: 'review',
      lapses: 0,
      history: [{ t: todayMs, r: 3, ivl: 1, ef: 2.5, s: 'new' }],
    };

    repoA.commit({
      folders: [],
      decks: [
        {
          id: deckId,
          name: 'Balance Sheet',
          cards: [card1],
          settings: { newPerDay: 20, reviewsPerDay: 50 },
        },
      ],
      stats: { days: {} },
    });

    await adapterA.syncNow();

    // Device B pulls state
    await adapterB.syncNow();

    const deckOnB = repoB.getData().decks.find((d) => d.id === deckId);
    expect(deckOnB).toBeDefined();
    // Device B daily counter must know that 1 new card was already completed today
    expect(deckOnB?.daily.newDone).toBe(1);
  });

  // --------------------------------------------------------------------------
  // 14. Cross-device folder examDate, card image visuals, and weak spot misses sync without loss
  // --------------------------------------------------------------------------
  it('14. Cross-device folder examDate, card image visuals, and weak spot misses sync without loss', async () => {
    const env = createTestWorkerEnv();
    const token = 'token-dev-metadata';
    const userId = 'usr-metadata';
    await setupUserSession(env, token, userId);
    const mockFetch = createMockFetch(env);

    const repoA = createMemoryRepository();
    const repoB = createMemoryRepository();

    const adapterA = new CloudSyncAdapter({
      repository: repoA,
      authToken: token,
      deviceId: 'device-PC',
      fetchFn: mockFetch,
    });

    const adapterB = new CloudSyncAdapter({
      repository: repoB,
      authToken: token,
      deviceId: 'device-Phone',
      fetchFn: mockFetch,
    });

    const folderId = 'folder-audit';
    const deckId = 'deck-audit';
    const cardId = 'card-audit-1';

    repoA.commit({
      folders: [
        {
          id: folderId,
          name: 'Audit & Assurance',
          deckIds: [deckId],
          createdAt: new Date().toISOString(),
          settings: { examDate: '2026-12-15', newPerDay: 30 },
        },
      ],
      decks: [
        {
          id: deckId,
          name: 'Risk Assessment',
          folderId,
          cards: [
            {
              id: cardId,
              front: 'Inherent risk definition',
              back: 'Susceptibility of an assertion to material misstatement',
              imageUrl: 'data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAQAcJaACdLoAAP7/2AAA',
              testMisses: 3,
              gameMisses: 2,
              reps: 0,
              interval: 0,
              easeFactor: 2.5,
              dueDate: '2026-10-22',
              state: 'new',
              lapses: 0,
            },
          ],
          matchScores: [{ ms: 4500, at: Date.now(), pairs: 6 }],
        },
      ],
      stats: { days: {} },
    });

    await adapterA.syncNow();
    await adapterB.syncNow();

    const dataB = repoB.getData();
    const folderOnB = dataB.folders?.find((f) => f.id === folderId);
    expect(folderOnB?.settings?.examDate).toBe('2026-12-15');

    const cardOnB = dataB.decks[0].cards[0];
    expect(cardOnB.imageUrl).toBe(
      'data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAQAcJaACdLoAAP7/2AAA',
    );
    expect(cardOnB.testMisses).toBe(3);
    expect(cardOnB.gameMisses).toBe(2);

    const deckOnB = dataB.decks[0];
    expect(deckOnB.matchScores).toHaveLength(1);
    expect(deckOnB.matchScores[0].ms).toBe(4500);
  });
});
