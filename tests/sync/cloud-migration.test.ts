import { describe, expect, it } from 'vitest';
import type { AppData } from '../../src/types';
import { createMemoryRepository } from '../../src/lib/repo/memoryRepository';
import { CloudSyncAdapter } from '../../src/lib/sync/syncAdapter';
import { migrateToCloud, type MigrationResult } from '../../src/lib/sync/cloudMigration';
import { verifySnapshot } from '../../src/lib/backup/snapshot';
import { createMockFetch, createTestWorkerEnv, setupUserSession } from '../sync/boundary-edge-cases.test';

describe('Cloud Migration (BUILD Item 6)', () => {
  const sampleData: AppData = {
    version: 1,
    folders: [
      {
        id: 'folder-fin-acc',
        name: 'Financial Accounting',
        description: 'Semester 1',
        color: 'indigo',
        deckIds: ['deck-ias-1', 'deck-ias-7'],
        createdAt: '2026-09-01T08:00:00.000Z',
      },
    ],
    decks: [
      {
        id: 'deck-ias-1',
        name: 'IAS 1: Presentation of Financial Statements',
        folderId: 'folder-fin-acc',
        createdAt: 1725177600000,
        updatedAt: 1725177600000,
        settings: { newPerDay: 20, reviewsPerDay: 100 },
        daily: { date: '2026-10-12', newDone: 5, reviewDone: 10, newBonus: 0, reviewBonus: 0 },
        matchScores: [],
        cards: [
          {
            id: 'card-1',
            front: 'What are the components of financial statements under IAS 1?',
            back: 'P&L, OCI, Financial Position, Changes in Equity, Cash Flows, Notes.',
            reps: 3,
            interval: 6,
            easeFactor: 2.5,
            dueDate: '2026-10-18',
            state: 'review',
            lapses: 0,
            history: [
              { t: 1728000000000, r: 3, ivl: 1, ef: 2.5, s: 'new' },
              { t: 1728086400000, r: 3, ivl: 6, ef: 2.5, s: 'learning' },
            ],
          },
          {
            id: 'card-2',
            front: 'What is the going concern basis?',
            back: 'Management assesses ability to continue for at least 12 months.',
            reps: 1,
            interval: 1,
            easeFactor: 2.5,
            dueDate: '2026-10-13',
            state: 'learning',
            lapses: 0,
          },
        ],
      },
      {
        id: 'deck-ias-7',
        name: 'IAS 7: Statement of Cash Flows',
        folderId: 'folder-fin-acc',
        createdAt: 1725177600000,
        updatedAt: 1725177600000,
        settings: { newPerDay: 15, reviewsPerDay: 50 },
        daily: { date: '2026-10-12', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
        matchScores: [],
        cards: [
          {
            id: 'card-3',
            front: 'Three classifications in Cash Flow statement?',
            back: 'Operating, Investing, Financing activities.',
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
    stats: {
      days: { '2026-10-11': 15, '2026-10-12': 15 },
    },
  };

  it('1. Takes a full export and verifies snapshot checksum before migration', async () => {
    const env = createTestWorkerEnv();
    const token = 'mig-token-1';
    const userId = 'usr-mig-1';
    await setupUserSession(env, token, userId);
    const mockFetch = createMockFetch(env);

    const repo = createMemoryRepository(sampleData);
    const adapter = new CloudSyncAdapter({
      repository: repo,
      authToken: token,
      fetchFn: mockFetch,
    });

    const result = await migrateToCloud({ repository: repo, adapter });
    expect(result.success).toBe(true);
    expect(result.preMigrationSnapshot).toBeDefined();
    expect(verifySnapshot(result.preMigrationSnapshot)).toBe(true);
    expect(result.preMigrationSnapshot.data.decks).toHaveLength(2);
    expect(result.preMigrationSnapshot.data.folders).toHaveLength(1);
  });

  it('2. Migrates folders, decks, cards, and review logs with verified counts', async () => {
    const env = createTestWorkerEnv();
    const token = 'mig-token-2';
    const userId = 'usr-mig-2';
    await setupUserSession(env, token, userId);
    const mockFetch = createMockFetch(env);

    const repo = createMemoryRepository(sampleData);
    const adapter = new CloudSyncAdapter({
      repository: repo,
      authToken: token,
      fetchFn: mockFetch,
    });

    const result = await migrateToCloud({ repository: repo, adapter });
    expect(result.success).toBe(true);
    expect(result.counts).toEqual({
      folders: 1,
      decks: 2,
      cards: 3,
      reviewLogs: 2,
    });
    expect(result.checksumVerified).toBe(true);

    // Verify D1 records directly
    const d1Decks = await env.DB.prepare('SELECT id, name FROM decks WHERE user_id = ?').bind(userId).all();
    expect(d1Decks.results).toHaveLength(2);
    const d1Cards = await env.DB.prepare('SELECT id, front FROM cards WHERE user_id = ?').bind(userId).all();
    expect(d1Cards.results).toHaveLength(3);
    const d1Folders = await env.DB.prepare('SELECT id, name FROM folders WHERE user_id = ?').bind(userId).all();
    expect(d1Folders.results).toHaveLength(1);
    const d1Logs = await env.DB.prepare('SELECT id FROM review_logs WHERE user_id = ?').bind(userId).all();
    expect(d1Logs.results).toHaveLength(2);
  });

  it('3. Never deletes or alters local copy during or after migration', async () => {
    const env = createTestWorkerEnv();
    const token = 'mig-token-3';
    const userId = 'usr-mig-3';
    await setupUserSession(env, token, userId);
    const mockFetch = createMockFetch(env);

    const repo = createMemoryRepository(sampleData);
    const adapter = new CloudSyncAdapter({
      repository: repo,
      authToken: token,
      fetchFn: mockFetch,
    });

    await migrateToCloud({ repository: repo, adapter });

    // Local data must remain 100% intact
    const localAfter = repo.getData();
    expect(localAfter.decks).toHaveLength(2);
    expect(localAfter.folders).toHaveLength(1);
    expect(localAfter.decks[0].cards).toHaveLength(2);
    expect(localAfter.decks[1].cards).toHaveLength(1);
  });

  it('4. Is safe to interrupt and retry without duplicate records', async () => {
    const env = createTestWorkerEnv();
    const token = 'mig-token-4';
    const userId = 'usr-mig-4';
    await setupUserSession(env, token, userId);

    let callCount = 0;
    const realMockFetch = createMockFetch(env);
    const flakyFetch: typeof fetch = async (input, init) => {
      callCount++;
      if (callCount === 1) {
        throw new Error('Network interrupted mid-upload');
      }
      return realMockFetch(input, init);
    };

    const repo = createMemoryRepository(sampleData);
    const adapter = new CloudSyncAdapter({
      repository: repo,
      authToken: token,
      fetchFn: flakyFetch,
    });

    // First attempt fails cleanly
    const result1 = await migrateToCloud({ repository: repo, adapter });
    expect(result1.success).toBe(false);
    expect(result1.error).toContain('Network interrupted');

    // Second attempt retries and succeeds cleanly
    const result2 = await migrateToCloud({ repository: repo, adapter });
    expect(result2.success).toBe(true);
    expect(result2.counts.cards).toBe(3);
    expect(result2.counts.decks).toBe(2);

    // Verify D1 has NO duplicate cards or decks
    const d1Cards = await env.DB.prepare('SELECT id FROM cards WHERE user_id = ?').bind(userId).all();
    expect(d1Cards.results).toHaveLength(3);
  });

  it('5. Refuses migration cleanly if user is not authenticated', async () => {
    const repo = createMemoryRepository(sampleData);
    const adapter = new CloudSyncAdapter({
      repository: repo,
      authToken: null, // Not logged in
    });

    const result = await migrateToCloud({ repository: repo, adapter });
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/unauthorized|not signed in/i);
    // Pre-migration snapshot is still created for safety
    expect(result.preMigrationSnapshot).toBeDefined();
    expect(verifySnapshot(result.preMigrationSnapshot)).toBe(true);
  });
});
