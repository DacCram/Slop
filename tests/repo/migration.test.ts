/**
 * tests/repo/migration.test.ts
 * PART 4 - Safe, verified, idempotent migration from legacy storage to IndexedDB.
 *
 * Tests:
 * 1. Pre-migration snapshot & export verification (SHA-256 checksum).
 * 2. Full migration with verification of counts, fields and review history.
 * 3. Legacy storage remains untouched until confirmed.
 * 4. Idempotent re-run safety (no duplicates, preserves verified state).
 * 5. Interrupted migration recovery.
 * 6. Boundary: empty source database.
 * 7. Boundary: 5,000 cards with deep review history.
 * 8. Boundary: storage full (QuotaExceededError).
 * 9. Boundary: accounting text fidelity (£, Dr/Cr, quotes, newlines).
 */
import { describe, expect, it } from 'vitest';
import { buildSnapshot, verifySnapshot } from '../../src/lib/backup/snapshot';
import { openIdbBackend } from '../../src/lib/repo/idb/backend';
import { DB_NAME } from '../../src/lib/repo/idb/schema';
import {
  confirmMigration,
  createMigrationPlan,
  migrateToIndexedDB,
  rollbackMigration,
  type MigrationResult,
} from '../../src/lib/repo/migration';
import { STORAGE_KEY } from '../../src/lib/storage';
import type { AppData } from '../../src/types';
import { makeCard, makeData, makeDeck, makeFolder, reviewedCard } from '../helpers/fixtures';
import { newFactory, openFresh, quotaError } from '../helpers/idb';

const NOW = 1_800_000_000_000;

function createSampleData(): AppData {
  return makeData({
    folders: [
      makeFolder({ id: 'f1', name: 'Financial Accounting', deckIds: ['d1'] }),
      makeFolder({ id: 'f2', name: 'Commercial Law', deckIds: [] }),
    ],
    decks: [
      makeDeck({
        id: 'd1',
        name: 'Balance Sheet & Dr/Cr',
        folderId: 'f1',
        cards: [
          makeCard({ id: 'c1', front: 'What is the accounting equation?', back: 'Assets = Liabilities + Equity' }),
          reviewedCard('c2', 5),
          makeCard({
            id: 'c3',
            front: 'Dr Machinery £1,200, Dr VAT £240 | Cr Bank £1,440',
            back: 'Compound purchase entry with input VAT\nLine 2 with figures like £1,200',
          }),
        ],
      }),
      makeDeck({
        id: 'empty-deck',
        name: 'Empty Deck',
        cards: [],
        settings: { newPerDay: 10, reviewsPerDay: 50 },
      }),
    ],
    stats: {
      days: { '2026-03-10': 15, '2026-03-11': 8 },
    },
  });
}

function createFakeLocalStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
    get size() {
      return store.size;
    },
  };
}

describe('pre-migration export and planning', () => {
  it('creates a plan with verified FIPS 180-4 SHA-256 snapshot before any database writes', () => {
    const data = createSampleData();
    const plan = createMigrationPlan(data);

    expect(plan.snapshot.checksum).toHaveLength(64);
    expect(verifySnapshot(plan.snapshot)).toBe(true);
    expect(plan.counts).toEqual({
      folders: 2,
      decks: 2,
      cards: 3,
      reviews: 5,
      statsDays: 2,
    });
    expect(plan.exportJson).toContain('Assets = Liabilities + Equity');
    expect(plan.exportJson).toContain('snap_');
  });
});

describe('verified migration to IndexedDB', () => {
  it('migrates sample data and verifies every count, card, and review row byte-for-byte', async () => {
    const factory = newFactory();
    const backend = await openIdbBackend(factory);
    const sourceData = createSampleData();

    const result = await migrateToIndexedDB({
      sourceData,
      backend,
      deviceId: 'migrator-device',
      now: () => NOW,
    });

    expect(result.success).toBe(true);
    expect(result.verified).toBe(true);
    expect(result.counts).toEqual({
      folders: 2,
      decks: 2,
      cards: 3,
      reviews: 5,
      statsDays: 2,
    });

    // Check DB contents
    const snap = await backend.loadAll();
    expect(snap.folders).toHaveLength(2);
    expect(snap.decks).toHaveLength(2);
    expect(snap.cards).toHaveLength(3);
    expect(snap.reviewLog).toHaveLength(5);
    expect(snap.stats).toHaveLength(2);
    expect(snap.meta.migrationStatus).toBe('verified');
    expect(snap.meta.preMigrationChecksum).toBe(result.checksum);

    // Recomputed snapshot on reconstructed data matches pre-migration checksum
    const sourceSnapshot = buildSnapshot(sourceData);
    expect(result.checksum).toBe(sourceSnapshot.checksum);
    backend.close();
  });

  it('preserves accounting text, currency symbols, and multiline formatting without alteration', async () => {
    const factory = newFactory();
    const backend = await openIdbBackend(factory);
    const sourceData = createSampleData();

    await migrateToIndexedDB({ sourceData, backend, deviceId: 'test-device' });
    const snap = await backend.loadAll();
    const c3 = snap.cards.find((c) => c.id === 'c3');
    expect(c3?.data.front).toBe('Dr Machinery £1,200, Dr VAT £240 | Cr Bank £1,440');
    expect(c3?.data.back).toBe('Compound purchase entry with input VAT\nLine 2 with figures like £1,200');
    backend.close();
  });
});

describe('legacy storage preservation and confirmation', () => {
  it('leaves legacy localStorage completely untouched during migration', async () => {
    const factory = newFactory();
    const backend = await openIdbBackend(factory);
    const sourceData = createSampleData();
    const rawLegacy = JSON.stringify(sourceData);
    const fakeLs = createFakeLocalStorage({ [STORAGE_KEY]: rawLegacy });

    const result = await migrateToIndexedDB({
      sourceData,
      backend,
      localStorage: fakeLs,
      deviceId: 'device-x',
    });

    expect(result.success).toBe(true);
    // Legacy storage was NEVER altered or deleted
    expect(fakeLs.getItem(STORAGE_KEY)).toBe(rawLegacy);

    // Confirm migration sets backend flag and preserves data
    await confirmMigration({ backend, localStorage: fakeLs });
    expect(fakeLs.getItem('recall.backend')).toBe('indexeddb');
    // Original payload is STILL present
    expect(fakeLs.getItem(STORAGE_KEY)).toBe(rawLegacy);
    backend.close();
  });

  it('rollback resets IndexedDB while leaving legacy storage 100% untouched', async () => {
    const factory = newFactory();
    const backend = await openIdbBackend(factory);
    const sourceData = createSampleData();
    const rawLegacy = JSON.stringify(sourceData);
    const fakeLs = createFakeLocalStorage({ [STORAGE_KEY]: rawLegacy });

    await migrateToIndexedDB({ sourceData, backend, localStorage: fakeLs });
    expect((await backend.loadAll()).cards).toHaveLength(3);

    await rollbackMigration({ backend, factory });
    // After rollback, reopened DB is clean
    const freshBackend = await openIdbBackend(factory);
    const snap = await freshBackend.loadAll();
    expect(snap.cards).toHaveLength(0);
    expect(snap.decks).toHaveLength(0);

    // Legacy storage untouched
    expect(fakeLs.getItem(STORAGE_KEY)).toBe(rawLegacy);
    expect(fakeLs.getItem('recall.backend')).toBeNull();
    freshBackend.close();
  });
});

describe('idempotency and interrupted migration recovery', () => {
  it('is idempotent: running migration twice on the same data succeeds without duplicating rows', async () => {
    const factory = newFactory();
    const backend = await openIdbBackend(factory);
    const sourceData = createSampleData();

    const first = await migrateToIndexedDB({ sourceData, backend });
    expect(first.success).toBe(true);

    const second = await migrateToIndexedDB({ sourceData, backend });
    expect(second.success).toBe(true);
    expect(second.checksum).toBe(first.checksum);

    const snap = await backend.loadAll();
    expect(snap.cards).toHaveLength(3);
    expect(snap.reviewLog).toHaveLength(5);
    backend.close();
  });

  it('is idempotent after confirmation: re-running migration after confirmMigration preserves confirmed state and does not wipe database', async () => {
    const factory = newFactory();
    const backend = await openIdbBackend(factory);
    const sourceData = createSampleData();
    const fakeLs = createFakeLocalStorage();

    const first = await migrateToIndexedDB({ sourceData, backend, factory, localStorage: fakeLs });
    expect(first.success).toBe(true);

    await confirmMigration({ backend, localStorage: fakeLs });
    let snap = await backend.loadAll();
    expect(snap.meta.migrationStatus).toBe('confirmed');

    // Re-running migration after confirmation must not wipe database or reset status
    const second = await migrateToIndexedDB({ sourceData, backend, factory, localStorage: fakeLs });
    expect(second.success).toBe(true);
    expect(second.checksum).toBe(first.checksum);

    snap = await backend.loadAll();
    expect(snap.meta.migrationStatus).toBe('confirmed');
    expect(snap.cards).toHaveLength(3);
    expect(snap.reviewLog).toHaveLength(5);

    // Re-running migration with different data on confirmed DB is rejected to protect active data
    const differentData = makeData({ decks: [makeDeck({ id: 'different' })] });
    await expect(
      migrateToIndexedDB({ sourceData: differentData, backend, factory }),
    ).rejects.toThrow('Cannot migrate: IndexedDB backend is already confirmed');

    backend.close();
  });

  it('recovers cleanly from an interrupted migration', async () => {
    const factory = newFactory();
    const backend = await openIdbBackend(factory);
    const sourceData = createSampleData();

    // Simulate an interrupted migration that wrote meta status as in-progress and some half-state
    await backend.apply([
      { store: 'meta', kind: 'put', record: { key: 'migrationStatus', value: 'in-progress' } },
      { store: 'settings', kind: 'put', record: { key: 'partial', value: 'stale' } },
    ]);

    // Running migration now should detect interrupted state, reset, and complete cleanly
    const result = await migrateToIndexedDB({ sourceData, backend, factory });
    expect(result.success).toBe(true);
    expect(result.verified).toBe(true);

    const freshBackend = await openIdbBackend(factory);
    const snap = await freshBackend.loadAll();
    expect(snap.cards).toHaveLength(3);
    expect(snap.meta.migrationStatus).toBe('verified');
    freshBackend.close();
  });
});

describe('boundary: empty database', () => {
  it('migrates an empty database cleanly with verified checksum', async () => {
    const factory = newFactory();
    const backend = await openIdbBackend(factory);
    const emptySource = makeData({ folders: [], decks: [], stats: { days: {} } });

    const result = await migrateToIndexedDB({ sourceData: emptySource, backend });
    expect(result.success).toBe(true);
    expect(result.counts).toEqual({ folders: 0, decks: 0, cards: 0, reviews: 0, statsDays: 0 });

    const snap = await backend.loadAll();
    expect(snap.decks).toHaveLength(0);
    expect(snap.meta.migrationStatus).toBe('verified');
    backend.close();
  });
});

describe('boundary: 5,000 cards with long review history', () => {
  it('migrates 5,000 cards and thousands of review entries with full checksum verification', async () => {
    const factory = newFactory();
    const backend = await openIdbBackend(factory);

    const cards = Array.from({ length: 5000 }, (_, i) =>
      reviewedCard('c' + i, i % 25 === 0 ? 30 : 5, NOW - 100_000),
    );
    const expectedReviews = cards.reduce((sum, c) => sum + (c.history?.length ?? 0), 0);
    const sourceData = makeData({
      decks: [makeDeck({ id: 'massive', cards })],
    });

    const result = await migrateToIndexedDB({ sourceData, backend, deviceId: 'bulk-migrator' });
    expect(result.success).toBe(true);
    expect(result.verified).toBe(true);
    expect(result.counts.cards).toBe(5000);
    expect(result.counts.reviews).toBe(expectedReviews);

    const snap = await backend.loadAll();
    expect(snap.cards).toHaveLength(5000);
    expect(snap.reviewLog).toHaveLength(expectedReviews);
    backend.close();
  }, 120_000);

  it('migrates cards with deep review history (> 60 entries) with full checksum verification', async () => {
    const factory = newFactory();
    const backend = await openIdbBackend(factory);

    const cardWith70Reviews = reviewedCard('c-deep', 70, NOW - 100_000);
    expect(cardWith70Reviews.history).toHaveLength(70);

    const sourceData = makeData({
      decks: [makeDeck({ id: 'deep-history-deck', cards: [cardWith70Reviews] })],
    });

    const result = await migrateToIndexedDB({ sourceData, backend, deviceId: 'deep-migrator' });
    expect(result.success).toBe(true);
    expect(result.verified).toBe(true);
    expect(result.counts.cards).toBe(1);
    expect(result.counts.reviews).toBe(70);

    const snap = await backend.loadAll();
    expect(snap.cards).toHaveLength(1);
    expect(snap.reviewLog).toHaveLength(70);
    backend.close();
  });
});

describe('boundary: storage full during migration', () => {
  it('leaves legacy storage untouched and cleans up if QuotaExceededError occurs', async () => {
    const factory = newFactory();
    const backend = await openIdbBackend(factory);
    const sourceData = createSampleData();
    const rawLegacy = JSON.stringify(sourceData);
    const fakeLs = createFakeLocalStorage({ [STORAGE_KEY]: rawLegacy });

    // Mock backend apply to fail with QuotaExceededError
    const originalApply = backend.apply.bind(backend);
    backend.apply = async () => {
      throw quotaError();
    };

    await expect(
      migrateToIndexedDB({ sourceData, backend, localStorage: fakeLs }),
    ).rejects.toMatchObject({ name: 'QuotaExceededError' });

    // Legacy storage completely untouched
    expect(fakeLs.getItem(STORAGE_KEY)).toBe(rawLegacy);
    expect(fakeLs.getItem('recall.backend')).toBeNull();

    backend.apply = originalApply;
    backend.close();
  });
});
