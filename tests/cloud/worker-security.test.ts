import { describe, expect, it } from 'vitest';
import { FakeD1Database } from '../../worker/fakeD1';
import { handleWorkerRequest } from '../../worker/index';
import type { WorkerEnv } from '../../worker/types';
import { createHLC, formatHLC } from '../../src/lib/sync-core/hlc';
import type { SyncChangeset } from '../../src/lib/sync-core/types';

function createTestEnv(): WorkerEnv {
  return {
    DB: new FakeD1Database(),
    STUDENT_EMAIL: 'student@example.com',
    APP_MASTER_KEY: 'test-master-key-64-character-token-for-personal-mobile-pwa',
    GOOGLE_CLIENT_ID: 'test-client-id',
    GOOGLE_CLIENT_SECRET: 'test-client-secret',
  };
}

describe('Cloudflare Worker Security & Per-User Isolation', () => {
  it('rejects unauthenticated requests to /api/sync with HTTP 401', async () => {
    const env = createTestEnv();
    const req = new Request('http://localhost:5173/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientCursor: { hlc: '0000:0000:dev', wallTime: Date.now() },
        changeset: {
          schemaVersion: 1,
          clientCursor: { hlc: '0000:0000:dev', wallTime: Date.now() },
          folders: [],
          decks: [],
          cards: [],
          reviewLogs: [],
        },
      }),
    });

    const res = await handleWorkerRequest(req, env);
    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.code).toBe('UNAUTHORIZED');
  });

  it('rejects invalid or expired session tokens', async () => {
    const env = createTestEnv();
    const req = new Request('http://localhost:5173/api/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer invalid-garbage-token',
      },
      body: JSON.stringify({
        clientCursor: { hlc: '0000:0000:dev', wallTime: Date.now() },
        changeset: {
          schemaVersion: 1,
          clientCursor: { hlc: '0000:0000:dev', wallTime: Date.now() },
          folders: [],
          decks: [],
          cards: [],
          reviewLogs: [],
        },
      }),
    });

    const res = await handleWorkerRequest(req, env);
    expect(res.status).toBe(401);
  });

  it('authenticates via master setup token and mints valid session', async () => {
    const env = createTestEnv();
    const req = new Request('http://localhost:5173/api/auth/setup-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ setupToken: env.APP_MASTER_KEY }),
    });

    const res = await handleWorkerRequest(req, env);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.token).toBeDefined();
    expect(data.email).toBe('student@example.com');

    // Check /api/auth/me with the issued token
    const meReq = new Request('http://localhost:5173/api/auth/me', {
      headers: { Authorization: `Bearer ${data.token}` },
    });
    const meRes = await handleWorkerRequest(meReq, env);
    const meData = await meRes.json();
    expect(meData.authenticated).toBe(true);
    expect(meData.user.email).toBe('student@example.com');
  });

  it('rejects invalid master setup tokens with HTTP 403', async () => {
    const env = createTestEnv();
    const req = new Request('http://localhost:5173/api/auth/setup-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ setupToken: 'wrong-key' }),
    });

    const res = await handleWorkerRequest(req, env);
    expect(res.status).toBe(403);
  });

  it('rejects Google OAuth login if email does not match authorized STUDENT_EMAIL', async () => {
    const env = createTestEnv();

    // Mock fetch for token and userinfo endpoints
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('oauth2.googleapis.com/token')) {
        return new Response(
          JSON.stringify({
            access_token: 'mock-access-token',
            refresh_token: 'mock-refresh-token',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('googleapis.com/oauth2/v3/userinfo')) {
        return new Response(
          JSON.stringify({
            email: 'unauthorized-intruder@gmail.com',
            sub: '123456789',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return fetch(input, init);
    };

    const req = new Request('http://localhost:5173/api/auth/google/callback?code=mock-code');
    const res = await handleWorkerRequest(req, env, mockFetch);

    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.error).toContain('Forbidden');
  });

  it('enforces strict multi-user isolation: User A cannot read User B data', async () => {
    const env = createTestEnv();

    // 1. Setup Session for User A (Alice)
    const aliceToken = 'token-alice';
    const aliceId = 'usr_alice';
    await env.DB.prepare(
      'INSERT INTO user_sessions (token, user_id, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    )
      .bind(aliceToken, aliceId, 'alice@test.com', Date.now(), Date.now() + 1000000)
      .run();

    // 2. Setup Session for User B (Bob)
    const bobToken = 'token-bob';
    const bobId = 'usr_bob';
    await env.DB.prepare(
      'INSERT INTO user_sessions (token, user_id, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    )
      .bind(bobToken, bobId, 'bob@test.com', Date.now(), Date.now() + 1000000)
      .run();

    // 3. User A syncs 1 deck and 2 cards
    const hlcAlice = formatHLC(createHLC('alice-device', 1000, 0));
    const aliceChangeset: SyncChangeset = {
      schemaVersion: 1,
      clientCursor: { hlc: hlcAlice, wallTime: 1000 },
      folders: [],
      decks: [
        {
          id: 'deck-alice-1',
          name: "Alice's Accounting Deck",
          nameUpdatedAt: hlcAlice,
          updatedAt: hlcAlice,
          deleted: false,
          folderIdUpdatedAt: hlcAlice,
          settings: {
            newPerDay: 20,
            newPerDayUpdatedAt: hlcAlice,
            reviewsPerDay: 50,
            reviewsPerDayUpdatedAt: hlcAlice,
          },
        },
      ],
      cards: [
        {
          id: 'card-alice-1',
          deckId: 'deck-alice-1',
          front: 'What is Alice asset?',
          back: 'Alice answer',
          tags: ['accounting'],
          contentUpdatedAt: hlcAlice,
          starred: false,
          hidden: false,
          flagsUpdatedAt: hlcAlice,
          reps: 0,
          interval: 0,
          easeFactor: 2.5,
          dueDate: '2026-10-12',
          state: 'new',
          lapses: 0,
          updatedAt: hlcAlice,
          deleted: false,
        },
      ],
      reviewLogs: [
        {
          id: 'log-alice-1',
          cardId: 'card-alice-1',
          reviewedAt: 1000,
          rating: 3,
          interval: 1,
          easeFactor: 2.5,
          stateBefore: 'new',
          hlc: hlcAlice,
        },
      ],
    };

    const initCursorHlc = formatHLC(createHLC('init-dev', 0, 0));

    const aliceSyncReq = new Request('http://localhost:5173/api/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({
        clientCursor: { hlc: initCursorHlc, wallTime: 0 },
        changeset: aliceChangeset,
      }),
    });
    const aliceSyncRes = await handleWorkerRequest(aliceSyncReq, env);
    expect(aliceSyncRes.status).toBe(200);

    // 4. User B syncs starting from initial cursor
    const bobCursorHlc = formatHLC(createHLC('bob-device', 0, 0));
    const bobSyncReq = new Request('http://localhost:5173/api/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bobToken}`,
      },
      body: JSON.stringify({
        clientCursor: { hlc: bobCursorHlc, wallTime: 0 },
        changeset: {
          schemaVersion: 1,
          clientCursor: { hlc: bobCursorHlc, wallTime: 0 },
          folders: [],
          decks: [],
          cards: [],
          reviewLogs: [],
        },
      }),
    });
    const bobSyncRes = await handleWorkerRequest(bobSyncReq, env);
    expect(bobSyncRes.status).toBe(200);
    const bobData = await bobSyncRes.json();

    // PROOF: User B receives NOTHING from User A!
    expect(bobData.changeset.decks.length).toBe(0);
    expect(bobData.changeset.cards.length).toBe(0);
    expect(bobData.changeset.reviewLogs.length).toBe(0);

    // 5. User B attempts to overwrite User A's card by supplying User A's card ID
    const hlcBob = formatHLC(createHLC('bob-device', 2000, 0));
    const maliciousCardAttempt: SyncChangeset = {
      schemaVersion: 1,
      clientCursor: { hlc: hlcBob, wallTime: 2000 },
      folders: [],
      decks: [],
      cards: [
        {
          id: 'card-alice-1', // Targeting Alice's card ID!
          deckId: 'deck-bob',
          front: 'Hacked by Bob',
          back: 'Stolen',
          tags: [],
          contentUpdatedAt: hlcBob,
          starred: false,
          hidden: false,
          flagsUpdatedAt: hlcBob,
          reps: 0,
          interval: 0,
          easeFactor: 2.5,
          dueDate: '2026-10-12',
          state: 'new',
          lapses: 0,
          updatedAt: hlcBob,
          deleted: false,
        },
      ],
      reviewLogs: [],
    };

    const bobAttackReq = new Request('http://localhost:5173/api/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bobToken}`,
      },
      body: JSON.stringify({
        clientCursor: { hlc: bobCursorHlc, wallTime: 0 },
        changeset: maliciousCardAttempt,
      }),
    });
    await handleWorkerRequest(bobAttackReq, env);

    // 6. User A syncs again: Alice's card is COMPLETELY UNTOUCHED!
    const aliceVerifyReq = new Request('http://localhost:5173/api/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({
        clientCursor: { hlc: initCursorHlc, wallTime: 0 },
        changeset: {
          schemaVersion: 1,
          clientCursor: { hlc: initCursorHlc, wallTime: 0 },
          folders: [],
          decks: [],
          cards: [],
          reviewLogs: [],
        },
      }),
    });
    const aliceVerifyRes = await handleWorkerRequest(aliceVerifyReq, env);
    const aliceData = await aliceVerifyRes.json();
    const aliceCard = aliceData.changeset.cards.find((c: any) => c.id === 'card-alice-1');
    expect(aliceCard).toBeDefined();
    expect(aliceCard.front).toBe('What is Alice asset?');
    expect(aliceCard.front).not.toBe('Hacked by Bob');
  });

  it('proves User A soft-deleted decks and review logs are isolated from User B', async () => {
    const env = createTestEnv();
    const aliceToken = 'token-alice-2';
    const aliceId = 'usr_alice_2';
    const bobToken = 'token-bob-2';
    const bobId = 'usr_bob_2';

    await env.DB.prepare(
      'INSERT INTO user_sessions (token, user_id, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    )
      .bind(aliceToken, aliceId, 'alice2@test.com', Date.now(), Date.now() + 1000000)
      .run();

    await env.DB.prepare(
      'INSERT INTO user_sessions (token, user_id, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    )
      .bind(bobToken, bobId, 'bob2@test.com', Date.now(), Date.now() + 1000000)
      .run();

    const hlcAlice = formatHLC(createHLC('alice-device', 1000, 0));
    const initCursorHlc = formatHLC(createHLC('init', 0, 0));

    // Alice syncs a soft-deleted deck and a review log
    const aliceChangeset: SyncChangeset = {
      schemaVersion: 1,
      clientCursor: { hlc: hlcAlice, wallTime: 1000 },
      folders: [],
      decks: [
        {
          id: 'deck-alice-deleted',
          name: 'Deleted Deck',
          nameUpdatedAt: hlcAlice,
          updatedAt: hlcAlice,
          deleted: true,
          deletedAt: hlcAlice,
          folderIdUpdatedAt: hlcAlice,
          settings: {
            newPerDay: 20,
            newPerDayUpdatedAt: hlcAlice,
            reviewsPerDay: 50,
            reviewsPerDayUpdatedAt: hlcAlice,
          },
        },
      ],
      cards: [],
      reviewLogs: [
        {
          id: 'log-alice-secret',
          cardId: 'card-123',
          reviewedAt: 1000,
          rating: 4,
          interval: 6,
          easeFactor: 2.6,
          stateBefore: 'learning',
          hlc: hlcAlice,
        },
      ],
    };

    const aliceReq = new Request('http://localhost:5173/api/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({
        clientCursor: { hlc: initCursorHlc, wallTime: 0 },
        changeset: aliceChangeset,
      }),
    });
    const aliceRes = await handleWorkerRequest(aliceReq, env);
    expect(aliceRes.status).toBe(200);

    // Bob syncs - Bob must NOT see Alice's deleted deck tombstone or review log!
    const bobReq = new Request('http://localhost:5173/api/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bobToken}`,
      },
      body: JSON.stringify({
        clientCursor: { hlc: initCursorHlc, wallTime: 0 },
        changeset: {
          schemaVersion: 1,
          clientCursor: { hlc: initCursorHlc, wallTime: 0 },
          folders: [],
          decks: [],
          cards: [],
          reviewLogs: [],
        },
      }),
    });
    const bobRes = await handleWorkerRequest(bobReq, env);
    expect(bobRes.status).toBe(200);
    const bobData = await bobRes.json();
    expect(bobData.changeset.decks.length).toBe(0);
    expect(bobData.changeset.reviewLogs.length).toBe(0);
  });

  it('enforces SQLite PRIMARY KEY integrity: updates to existing cards use INSERT OR REPLACE, not failing plain INSERT (R2 P0)', async () => {
    const env = createTestEnv();
    const token = 'token-pk-test';
    const userId = 'usr_pk_test';
    await env.DB.prepare(
      'INSERT INTO user_sessions (token, user_id, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    )
      .bind(token, userId, 'pk@test.com', Date.now(), Date.now() + 1000000)
      .run();

    const hlc1 = formatHLC(createHLC('dev-1', 1000, 0));
    const initialChangeset: SyncChangeset = {
      schemaVersion: 1,
      clientCursor: { hlc: hlc1, wallTime: 1000 },
      folders: [{ id: 'f-1', name: 'Folder 1', nameUpdatedAt: hlc1, updatedAt: hlc1, deleted: false }],
      decks: [{ id: 'd-1', name: 'Deck 1', nameUpdatedAt: hlc1, folderIdUpdatedAt: hlc1, updatedAt: hlc1, deleted: false, settings: { newPerDay: 20, reviewsPerDay: 50 } }],
      cards: [{
        id: 'c-1',
        deckId: 'd-1',
        front: 'Original Front',
        back: 'Back',
        tags: [],
        contentUpdatedAt: hlc1,
        starred: false,
        hidden: false,
        flagsUpdatedAt: hlc1,
        reps: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: '2026-10-12',
        state: 'new',
        lapses: 0,
        updatedAt: hlc1,
        deleted: false,
      }],
      reviewLogs: [],
    };

    // First sync inserts records
    const res1 = await handleWorkerRequest(
      new Request('http://localhost:5173/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          clientCursor: { hlc: hlc1, wallTime: 1000 },
          changeset: initialChangeset,
        }),
      }),
      env,
    );
    expect(res1.status).toBe(200);

    // Second sync updates the existing card and deck
    const hlc2 = formatHLC(createHLC('dev-1', 2000, 0));
    const updateChangeset: SyncChangeset = {
      schemaVersion: 1,
      clientCursor: { hlc: hlc2, wallTime: 2000 },
      folders: [{ id: 'f-1', name: 'Renamed Folder 1', nameUpdatedAt: hlc2, updatedAt: hlc2, deleted: false }],
      decks: [{ id: 'd-1', name: 'Renamed Deck 1', nameUpdatedAt: hlc2, folderIdUpdatedAt: hlc2, updatedAt: hlc2, deleted: false, settings: { newPerDay: 20, reviewsPerDay: 50 } }],
      cards: [{
        id: 'c-1',
        deckId: 'd-1',
        front: 'Updated Front Text',
        back: 'Back',
        tags: [],
        contentUpdatedAt: hlc2,
        starred: false,
        hidden: false,
        flagsUpdatedAt: hlc2,
        reps: 1,
        interval: 1,
        easeFactor: 2.5,
        dueDate: '2026-10-13',
        state: 'learning',
        lapses: 0,
        updatedAt: hlc2,
        deleted: false,
      }],
      reviewLogs: [],
    };

    const res2 = await handleWorkerRequest(
      new Request('http://localhost:5173/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          clientCursor: { hlc: hlc1, wallTime: 1000 },
          changeset: updateChangeset,
        }),
      }),
      env,
    );

    expect(res2.status).toBe(200);
    const data2 = await res2.json();
    const updatedCard = data2.changeset.cards.find((c: any) => c.id === 'c-1');
    expect(updatedCard.front).toBe('Updated Front Text');
  });

  it('redirects non-API frontend requests on recall.recall-flashcards.workers.dev to slopcards.pages.dev while keeping /api routes active', async () => {
    const env = createTestEnv();
    const rootRes = await handleWorkerRequest(
      new Request('https://recall.recall-flashcards.workers.dev/?foo=bar', { method: 'GET' }),
      env,
    );
    expect(rootRes.status).toBe(301);
    expect(rootRes.headers.get('Location')).toBe('https://slopcards.pages.dev/?foo=bar');

    const apiRes = await handleWorkerRequest(
      new Request('https://recall.recall-flashcards.workers.dev/api/version', { method: 'GET' }),
      env,
    );
    expect(apiRes.status).toBe(200);
  });
});
