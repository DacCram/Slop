/**
 * src/lib/repo/idb/backend.ts
 * Thin, promise-based IndexedDB access: open/upgrade, loadAll, atomic apply.
 * No application logic lives here.
 */
import {
  DB_NAME,
  DB_VERSION,
  SCHEMA_VERSION,
  STORE_NAMES,
  StorageUnavailableError,
  type DbOp,
  type DbSnapshot,
  type DurableBackend,
  type StoreName,
} from './schema';

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function upgrade(db: IDBDatabase, tx: IDBTransaction | null): void {
  const mk = (name: StoreName, keyPath: string) => (db.objectStoreNames.contains(name) ? tx!.objectStore(name) : db.createObjectStore(name, { keyPath }));
  mk('meta', 'key');
  mk('folders', 'id');
  mk('decks', 'id');
  mk('deckOrder', 'deckId');
  const cards = mk('cards', 'id');
  if (!cards.indexNames.contains('byDeck')) cards.createIndex('byDeck', 'deckId');
  if (!cards.indexNames.contains('byUpdatedAt')) cards.createIndex('byUpdatedAt', 'sync.updatedAt');
  const log = mk('reviewLog', 'id');
  if (!log.indexNames.contains('byCard')) log.createIndex('byCard', 'cardId');
  if (!log.indexNames.contains('byCreatedAt')) log.createIndex('byCreatedAt', 'createdAt');
  mk('stats', 'day');
  mk('settings', 'key');
  tx!.objectStore('meta').put({ key: 'schemaVersion', value: SCHEMA_VERSION });
}

function validate(ops: DbOp[]): void {
  for (const op of ops) {
    if (op.kind !== 'delete') continue;
    if (op.store === 'reviewLog') throw new Error('reviewLog rows are append-only and are never deleted');
    if (op.store === 'cards' || op.store === 'decks' || op.store === 'folders') {
      throw new Error(`${op.store} records are soft-deleted only (set sync.deletedAt); they are never deleted`);
    }
  }
}

export async function openIdbBackend(factory: IDBFactory | undefined | null = globalThis.indexedDB, dbName: string = DB_NAME): Promise<DurableBackend> {
  if (!factory) throw new StorageUnavailableError();
  let db: IDBDatabase;
  try {
    db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = factory.open(dbName, DB_VERSION);
      r.onupgradeneeded = () => upgrade(r.result, r.transaction);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.onblocked = () => reject(new StorageUnavailableError('IndexedDB open was blocked by another connection'));
    });
  } catch (err) {
    if (err instanceof StorageUnavailableError) throw err;
    // VersionError (database written by a newer app) and any open failure are surfaced, never "fixed".
    throw err instanceof Error || err instanceof DOMException ? err : new StorageUnavailableError(String(err));
  }
  // Another tab asking to upgrade must not be starved by this connection; close and let the app reload.
  db.onversionchange = () => db.close();

  return {
    async loadAll(): Promise<DbSnapshot> {
      const tx = db.transaction(STORE_NAMES, 'readonly');
      const [meta, folders, decks, deckOrder, cards, reviewLog, stats, settings] = await Promise.all([
        req(tx.objectStore('meta').getAll()),
        req(tx.objectStore('folders').getAll()),
        req(tx.objectStore('decks').getAll()),
        req(tx.objectStore('deckOrder').getAll()),
        req(tx.objectStore('cards').getAll()),
        req(tx.objectStore('reviewLog').getAll()),
        req(tx.objectStore('stats').getAll()),
        req(tx.objectStore('settings').getAll()),
      ]);
      return {
        meta: Object.fromEntries((meta as { key: string; value: unknown }[]).map((m) => [m.key, m.value])),
        folders,
        decks,
        deckOrder,
        cards,
        reviewLog,
        stats,
        settings,
      } as DbSnapshot;
    },

    async apply(ops: DbOp[]): Promise<void> {
      if (ops.length === 0) return;
      validate(ops);
      return new Promise<void>((resolve, reject) => {
        let settled = false;
        let lastError: unknown = null;
        const fail = (err: unknown) => {
          if (!settled) {
            settled = true;
            reject(err);
          }
        };

        let tx: IDBTransaction;
        try {
          const stores = Array.from(new Set(ops.map((o) => o.store)));
          tx = db.transaction(stores, 'readwrite');
        } catch (err) {
          fail(err);
          return;
        }

        tx.oncomplete = () => {
          if (!settled) {
            settled = true;
            resolve();
          }
        };
        tx.onabort = () => {
          fail(lastError ?? tx.error ?? new DOMException('Transaction aborted', 'AbortError'));
        };
        tx.onerror = (e) => {
          const targetError = (e.target as IDBRequest | null)?.error;
          fail(lastError ?? targetError ?? tx.error ?? new DOMException('Transaction error', 'UnknownError'));
        };

        try {
          for (const op of ops) {
            const store = tx.objectStore(op.store);
            let r: IDBRequest;
            if (op.kind === 'delete') r = store.delete(op.key);
            else if (op.kind === 'add') r = store.add(op.record);
            else r = store.put(op.record);
            r.onerror = (e) => {
              lastError = (e.target as IDBRequest | null)?.error ?? null;
            };
          }
        } catch (err) {
          lastError = err;
          try {
            tx.abort();
          } catch {
            /* already finished */
          }
          fail(err);
        }
      });
    },

    close() {
      db.close();
    },
  };
}
