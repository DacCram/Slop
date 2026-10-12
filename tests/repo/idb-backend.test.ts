/**
 * PART 3 - IndexedDB backend: schema + atomicity + append-only guarantees (fake-indexeddb).
 * Written before the implementation (red first).
 */
import { describe, expect, it } from 'vitest';
import { openIdbBackend } from '../../src/lib/repo/idb/backend';
import { DB_NAME, DB_VERSION, SCHEMA_VERSION, type DbOp } from '../../src/lib/repo/idb/schema';
import { newFactory, openFresh } from '../helpers/idb';

const sync = { updatedAt: 1, deletedAt: null, deviceId: 'dev' };

describe('schema', () => {
  it('creates a versioned database with every store sync needs', async () => {
    const { factory, backend } = await openFresh();
    backend.close();
    const db: IDBDatabase = await new Promise((res, rej) => {
      const r = factory.open(DB_NAME);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    expect(db.version).toBe(DB_VERSION);
    expect([...db.objectStoreNames].sort()).toEqual(['cards', 'deckOrder', 'decks', 'folders', 'meta', 'reviewLog', 'settings', 'stats']);
    const tx = db.transaction(['cards', 'reviewLog'], 'readonly');
    expect([...tx.objectStore('cards').indexNames].sort()).toEqual(['byDeck', 'byUpdatedAt']);
    expect([...tx.objectStore('reviewLog').indexNames].sort()).toEqual(['byCard', 'byCreatedAt']);
    db.close();
  });

  it('an empty database loads as empty and records the schema version', async () => {
    const { backend } = await openFresh();
    const snap = await backend.loadAll();
    expect(snap.folders).toEqual([]);
    expect(snap.decks).toEqual([]);
    expect(snap.cards).toEqual([]);
    expect(snap.reviewLog).toEqual([]);
    expect(snap.meta.schemaVersion).toBe(SCHEMA_VERSION);
  });

  it('re-opening an existing database keeps its data (no re-creation)', async () => {
    const factory = newFactory();
    const a = await openIdbBackend(factory);
    await a.apply([{ store: 'settings', kind: 'put', record: { key: 'k', value: 'v' } }]);
    a.close();
    const b = await openIdbBackend(factory);
    expect((await b.loadAll()).settings).toEqual([{ key: 'k', value: 'v' }]);
  });

  it('refuses to open a database written by a NEWER schema (never downgrade or clobber)', async () => {
    const factory = newFactory();
    await new Promise<void>((res, rej) => {
      const r = factory.open(DB_NAME, DB_VERSION + 5);
      r.onupgradeneeded = () => r.result.createObjectStore('meta', { keyPath: 'key' });
      r.onsuccess = () => {
        r.result.close();
        res();
      };
      r.onerror = () => rej(r.error);
    });
    await expect(openIdbBackend(factory)).rejects.toThrow();
  });

  it('reports storage unavailable when there is no IndexedDB', async () => {
    await expect(openIdbBackend(undefined as unknown as IDBFactory)).rejects.toMatchObject({ name: 'StorageUnavailableError' });
  });
});

describe('atomic apply', () => {
  it('rolls back the WHOLE batch when one op fails', async () => {
    const { backend } = await openFresh();
    const review = (id: string): DbOp => ({
      store: 'reviewLog',
      kind: 'add',
      record: { id, cardId: 'c', deckId: 'd', seq: 1, t: 1, r: 3, ivl: 1, ef: 2.5, s: 'new', entry: { t: 1, r: 3, ivl: 1, ef: 2.5, s: 'new' }, createdAt: 1, deviceId: 'dev', voidedAt: null },
    });
    await backend.apply([review('r1')]);
    await expect(
      backend.apply([{ store: 'settings', kind: 'put', record: { key: 'a', value: '1' } }, review('r1')]),
    ).rejects.toBeTruthy();
    const snap = await backend.loadAll();
    expect(snap.settings).toEqual([]); // first op of the failed batch was not kept
    expect(snap.reviewLog).toHaveLength(1);
  });

  it('review log is append-only: duplicate ids are rejected and rows can never be deleted', async () => {
    const { backend } = await openFresh();
    const row = { id: 'r1', cardId: 'c', deckId: 'd', seq: 1, t: 1, r: 3, ivl: 1, ef: 2.5, s: 'new', entry: { t: 1, r: 3, ivl: 1, ef: 2.5, s: 'new' }, createdAt: 1, deviceId: 'dev', voidedAt: null };
    await backend.apply([{ store: 'reviewLog', kind: 'add', record: row }]);
    await expect(backend.apply([{ store: 'reviewLog', kind: 'add', record: { ...row, r: 1 } }])).rejects.toBeTruthy();
    await expect(backend.apply([{ store: 'reviewLog', kind: 'delete', key: 'r1' }])).rejects.toThrow(/append-only|never deleted/i);
    expect((await backend.loadAll()).reviewLog[0].r).toBe(3);
  });

  it('cards, decks and folders can never be hard-deleted (soft delete only)', async () => {
    const { backend } = await openFresh();
    for (const store of ['cards', 'decks', 'folders'] as const) {
      await expect(backend.apply([{ store, kind: 'delete', key: 'x' }])).rejects.toThrow(/soft|never deleted/i);
    }
    await backend.apply([{ store: 'folders', kind: 'put', record: { id: 'f', data: { id: 'f', name: 'F', deckIds: [], createdAt: 'x' }, order: 0, sync } }]);
    expect((await backend.loadAll()).folders).toHaveLength(1);
  });

  it('stores long accounting text and hostile strings unchanged', async () => {
    const { backend } = await openFresh();
    const front = 'Dr Machinery £1,200, Dr VAT £240 | Cr Bank £1,440 \u202E <script>alert(1)</script> ' + 'x'.repeat(50_000);
    await backend.apply([{ store: 'cards', kind: 'put', record: { id: 'c', deckId: 'd', data: { id: 'c', front, back: '£' }, sync } }]);
    expect((await backend.loadAll()).cards[0].data.front).toBe(front);
  });
});
