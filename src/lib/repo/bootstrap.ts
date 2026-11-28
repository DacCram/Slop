/**
 * src/lib/repo/bootstrap.ts
 * Boots the active process-wide Repository into IndexedDB (`recall-db`),
 * safely migrating any legacy localStorage decks, review logs, and settings on first run.
 * Falls back gracefully to the legacy localStorage repository if IndexedDB is unavailable.
 */
import { emptyData, loadDataResult, normalizeData, QUARANTINE_PREFIX, STORAGE_KEY } from '../storage';
import { openIdbBackend } from './idb/backend';
import { openIdbRepository } from './idb/idbRepository';
import type { DbOp, DurableBackend } from './idb/schema';
import { setRepository } from './index';
import { createLegacyRepository } from './legacyRepository';
import { confirmMigration, migrateToIndexedDB } from './migration';
import type { Repository } from './types';

export const BACKEND_FLAG_KEY = 'recall.backend';

const REDUNDANT_LARGE_CACHE_KEYS = [
  'recall.safety_snapshot',
  'recall.deck_backups.v1',
  'recall.recycle_bin.v1',
  'recall.sync.state',
];

export interface BootstrapOptions {
  factory?: IDBFactory | null;
  dbName?: string;
  localStorage?: Storage | null;
}

function defaultLocalStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return (globalThis as { localStorage?: Storage }).localStorage ?? null;
    }
  } catch {
    /* ignore restricted environments */
  }
  return null;
}

function collectLegacySettings(ls: Storage | null, existingKeys: Set<string>): DbOp[] {
  if (!ls) return [];
  const ops: DbOp[] = [];
  try {
    for (let i = 0; i < ls.length; i++) {
      const key = ls.key(i);
      if (!key) continue;
      if (key === STORAGE_KEY || key === BACKEND_FLAG_KEY || key.startsWith(QUARANTINE_PREFIX)) {
        continue;
      }
      if (!key.startsWith('recall.') && !key.startsWith('recall_')) {
        continue;
      }
      if (existingKeys.has(key)) continue;
      const value = ls.getItem(key);
      if (value !== null) {
        ops.push({ store: 'settings', kind: 'put', record: { key, value } });
      }
    }
  } catch {
    /* ignore */
  }
  return ops;
}

function safeMarkBackendAndFreeCache(ls: Storage | null, migratedSettingKeys: Set<string>): void {
  if (!ls) return;
  for (const cacheKey of REDUNDANT_LARGE_CACHE_KEYS) {
    if (migratedSettingKeys.has(cacheKey)) {
      try {
        ls.removeItem(cacheKey);
      } catch {
        /* ignore */
      }
    }
  }
  try {
    ls.setItem(BACKEND_FLAG_KEY, 'indexeddb');
  } catch {
    /* ignore if localStorage is still at quota from legacy recall.data.v1 */
  }
}

/**
 * Initializes IndexedDB as the active repository, migrating legacy localStorage
 * data and settings once with checksum verification.
 */
export async function bootstrapRepository(opts: BootstrapOptions = {}): Promise<Repository> {
  const factory = opts.factory !== undefined ? opts.factory : typeof indexedDB !== 'undefined' ? indexedDB : null;
  const ls = opts.localStorage !== undefined ? opts.localStorage : defaultLocalStorage();

  if (!factory) {
    const fallback = createLegacyRepository();
    setRepository(fallback);
    return fallback;
  }

  let backend: DurableBackend | null = null;
  try {
    backend = await openIdbBackend(factory, opts.dbName);
    const snap = await backend.loadAll();
    const isConfirmed = snap.meta.migrationStatus === 'confirmed';
    const isFreshOrUnconfirmed =
      !isConfirmed &&
      ((snap.decks.length === 0 && snap.cards.length === 0 && !snap.meta.demoSeeded) ||
        snap.meta.migrationStatus === 'in-progress' ||
        snap.meta.migrationStatus === 'verified');

    if (isFreshOrUnconfirmed) {
      let hasLegacyData = false;
      try {
        hasLegacyData = Boolean(ls?.getItem(STORAGE_KEY));
      } catch {
        hasLegacyData = false;
      }

      const existingSettingKeys = new Set(snap.settings.map((s) => s.key));
      const settingOps = collectLegacySettings(ls, existingSettingKeys);

      if (hasLegacyData) {
        let loaded: ReturnType<typeof loadDataResult> | null = null;
        if (ls === defaultLocalStorage()) {
          loaded = loadDataResult();
        } else {
          try {
            const raw = ls?.getItem(STORAGE_KEY);
            const parsed = raw ? normalizeData(JSON.parse(raw)) : null;
            loaded = parsed ? { data: parsed, outcome: 'ok' } : { data: emptyData(), outcome: 'failed' };
          } catch {
            loaded = { data: emptyData(), outcome: 'failed' };
          }
        }

        if (loaded && loaded.outcome === 'failed') {
          backend.close();
          const fallback = createLegacyRepository();
          setRepository(fallback);
          return fallback;
        }

        if (loaded) {
          await migrateToIndexedDB({
            sourceData: loaded.data,
            backend,
            factory,
            dbName: opts.dbName,
          });

          if (settingOps.length > 0) {
            await backend.apply(settingOps);
          }

          await confirmMigration({ backend });
          const migratedKeys = new Set<string>([
            ...existingSettingKeys,
            ...settingOps.map((op) => (op.kind !== 'delete' ? (op.record as { key: string }).key : '')),
          ]);
          safeMarkBackendAndFreeCache(ls, migratedKeys);
        }
      } else if (settingOps.length > 0) {
        await backend.apply(settingOps);
      }
    }

    const repo = await openIdbRepository({ backend, seedDemo: true });
    setRepository(repo);
    return repo;
  } catch (err) {
    console.warn('[recall] Failed to boot IndexedDB repository, falling back to legacy storage.', err);
    try {
      backend?.close();
    } catch {
      /* ignore */
    }
    const fallback = createLegacyRepository();
    setRepository(fallback);
    return fallback;
  }
}
