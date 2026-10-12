/**
 * src/lib/repo/migration.ts
 * Verified, idempotent migration from legacy localStorage to IndexedDB.
 *
 * Guarantees (PROJECT RULES):
 * 1. Automatic backup first: pre-migration snapshot with FIPS 180-4 SHA-256 checksum and export.
 * 2. Non-destructive: legacy storage is NEVER altered or deleted until confirmed.
 * 3. Verified: counts and checksums across every field and review history are verified post-write.
 * 4. Idempotent: safe to re-run; re-running on verified state preserves data without duplication.
 * 5. Tested rollback: rollback resets IndexedDB while leaving legacy storage 100% intact.
 */
import { buildSnapshot, serializeSnapshot, verifySnapshot, type Snapshot } from '../backup/snapshot';
import { loadDataResult } from '../storage';
import { uid } from '../util';
import { openIdbBackend } from './idb/backend';
import {
  DB_NAME,
  SCHEMA_VERSION,
  type CardRecord,
  type DbOp,
  type DbSnapshot,
  type DeckOrderRecord,
  type DeckRecord,
  type DurableBackend,
  type FolderRecord,
  type ReviewRecord,
  type SyncFields,
} from './idb/schema';
import type { AppData, Deck, Folder, ReviewLogEntry, SRSCard } from '../../types';

export interface MigrationCounts {
  folders: number;
  decks: number;
  cards: number;
  reviews: number;
  statsDays: number;
}

export interface MigrationPlan {
  snapshot: Snapshot;
  exportJson: string;
  counts: MigrationCounts;
}

export interface MigrationResult {
  success: boolean;
  verified: boolean;
  checksum: string;
  counts: MigrationCounts;
  exportJson: string;
  snapshot: Snapshot;
}

export interface MigrateOptions {
  sourceData?: AppData;
  backend: DurableBackend;
  factory?: IDBFactory;
  dbName?: string;
  localStorage?: {
    getItem: (key: string) => string | null;
    setItem: (key: string, value: string) => void;
    removeItem?: (key: string) => void;
  };
  deviceId?: string;
  now?: () => number;
}

export function countDataItems(data: AppData): MigrationCounts {
  let totalCards = 0;
  let totalReviews = 0;
  for (const d of data.decks) {
    totalCards += d.cards.length;
    for (const c of d.cards) {
      totalReviews += c.history?.length ?? 0;
    }
  }
  return {
    folders: data.folders?.length ?? 0,
    decks: data.decks.length,
    cards: totalCards,
    reviews: totalReviews,
    statsDays: Object.keys(data.stats?.days ?? {}).length,
  };
}

export function createMigrationPlan(data: AppData): MigrationPlan {
  const snapshot = buildSnapshot(data);
  if (!verifySnapshot(snapshot)) {
    throw new Error('Failed to verify pre-migration snapshot checksum');
  }
  const exportJson = serializeSnapshot(snapshot);
  const counts = countDataItems(data);
  return { snapshot, exportJson, counts };
}

export function reconstructAppDataFromDb(snap: DbSnapshot): AppData {
  const folders: Folder[] = snap.folders
    .filter((f) => f.sync.deletedAt === null)
    .sort((a, b) => a.order - b.order)
    .map((f) => ({ ...f.data }));

  const cardReviewsMap = new Map<string, ReviewRecord[]>();
  for (const r of snap.reviewLog) {
    if (r.voidedAt !== null) continue;
    let list = cardReviewsMap.get(r.cardId);
    if (!list) {
      list = [];
      cardReviewsMap.set(r.cardId, list);
    }
    list.push(r);
  }
  for (const list of cardReviewsMap.values()) {
    list.sort((a, b) => a.seq - b.seq);
  }

  const liveCardsByDeck = new Map<string, SRSCard[]>();
  for (const c of snap.cards) {
    if (c.sync.deletedAt !== null) continue;
    const reviews = cardReviewsMap.get(c.id) ?? [];
    const card: SRSCard = {
      ...c.data,
      history: reviews.slice(-60).map((r) => r.entry),
    };
    let list = liveCardsByDeck.get(c.deckId);
    if (!list) {
      list = [];
      liveCardsByDeck.set(c.deckId, list);
    }
    list.push(card);
  }

  const deckOrderMap = new Map<string, string[]>();
  for (const ord of snap.deckOrder) {
    deckOrderMap.set(ord.deckId, ord.cardIds);
  }

  const liveDecks = snap.decks
    .filter((d) => d.sync.deletedAt === null)
    .sort((a, b) => a.order - b.order);

  const decks: Deck[] = liveDecks.map((d) => {
    const deckCards = liveCardsByDeck.get(d.id) ?? [];
    const order = deckOrderMap.get(d.id);
    let orderedCards = deckCards;
    if (order && order.length > 0) {
      const byId = new Map(deckCards.map((c) => [c.id, c]));
      orderedCards = [];
      for (const id of order) {
        const card = byId.get(id);
        if (card) {
          orderedCards.push(card);
          byId.delete(id);
        }
      }
      for (const rem of byId.values()) {
        orderedCards.push(rem);
      }
    }
    return {
      ...d.data,
      cards: orderedCards,
    };
  });

  const statsDays: Record<string, number> = {};
  for (const s of snap.stats) {
    statsDays[s.day] = s.count;
  }

  return {
    version: 1,
    folders,
    decks,
    stats: { days: statsDays },
  };
}

export async function migrateToIndexedDB(opts: MigrateOptions): Promise<MigrationResult> {
  const { factory, dbName = DB_NAME } = opts;
  let backend = opts.backend;
  const now = opts.now ?? (() => Date.now());
  const nowTime = now();
  const deviceId = opts.deviceId ?? 'device-' + uid().slice(0, 8);

  // 1. Get source data without touching storage
  const sourceData = opts.sourceData ?? loadDataResult().data;

  // 2. Pre-migration snapshot & checksum plan
  const plan = createMigrationPlan(sourceData);

  // 3. Inspect existing IndexedDB state for idempotency or interrupted state
  let currentSnap = await backend.loadAll();

  // If already confirmed, IndexedDB is active and must not be overwritten or deleted
  if (currentSnap.meta.migrationStatus === 'confirmed') {
    if (currentSnap.meta.preMigrationChecksum === plan.snapshot.checksum) {
      return {
        success: true,
        verified: true,
        checksum: plan.snapshot.checksum,
        counts: plan.counts,
        exportJson: plan.exportJson,
        snapshot: plan.snapshot,
      };
    }
    throw new Error('Cannot migrate: IndexedDB backend is already confirmed');
  }

  // If already successfully migrated to this exact checksum, return immediately
  if (
    currentSnap.meta.migrationStatus === 'verified' &&
    currentSnap.meta.preMigrationChecksum === plan.snapshot.checksum
  ) {
    const reconstructed = reconstructAppDataFromDb(currentSnap);
    const recomputed = buildSnapshot(reconstructed);
    if (recomputed.checksum === plan.snapshot.checksum) {
      return {
        success: true,
        verified: true,
        checksum: plan.snapshot.checksum,
        counts: plan.counts,
        exportJson: plan.exportJson,
        snapshot: plan.snapshot,
      };
    }
  }

  // If previous migration was interrupted or partially written, clean up if factory is available
  if (
    factory &&
    (currentSnap.meta.migrationStatus === 'in-progress' ||
      (currentSnap.decks.length > 0 && currentSnap.meta.migrationStatus !== 'verified'))
  ) {
    backend.close();
    await new Promise<void>((resolve, reject) => {
      const r = factory.deleteDatabase(dbName);
      r.onsuccess = () => resolve();
      r.onerror = () => reject(r.error);
      r.onblocked = () => resolve();
    });
    backend = await openIdbBackend(factory, dbName);
  }

  // 4. Build atomic migration ops
  const ops: DbOp[] = [];
  const sync: SyncFields = { updatedAt: nowTime, deletedAt: null, deviceId };

  // Metadata
  ops.push({ store: 'meta', kind: 'put', record: { key: 'migrationStatus', value: 'in-progress' } });
  ops.push({ store: 'meta', kind: 'put', record: { key: 'preMigrationChecksum', value: plan.snapshot.checksum } });
  ops.push({ store: 'meta', kind: 'put', record: { key: 'preMigrationSnapshot', value: plan.snapshot } });
  ops.push({ store: 'meta', kind: 'put', record: { key: 'schemaVersion', value: SCHEMA_VERSION } });

  // Folders
  const folders = sourceData.folders ?? [];
  folders.forEach((folder, idx) => {
    const rec: FolderRecord = { id: folder.id, data: folder, order: idx, sync };
    ops.push({ store: 'folders', kind: 'put', record: rec });
  });

  // Decks, DeckOrder, Cards, ReviewLog
  sourceData.decks.forEach((deck, dIdx) => {
    const { cards, ...deckData } = deck;
    const dRec: DeckRecord = { id: deck.id, data: deckData, order: dIdx, sync };
    ops.push({ store: 'decks', kind: 'put', record: dRec });

    const cardIds = cards.map((c) => c.id);
    const orderRec: DeckOrderRecord = { deckId: deck.id, cardIds };
    ops.push({ store: 'deckOrder', kind: 'put', record: orderRec });

    cards.forEach((card) => {
      const { history, ...cardData } = card;
      const cRec: CardRecord = { id: card.id, deckId: deck.id, data: cardData, sync };
      ops.push({ store: 'cards', kind: 'put', record: cRec });

      const h: ReviewLogEntry[] = history ?? [];
      h.forEach((entry, hIdx) => {
        const rRec: ReviewRecord = {
          id: uid(),
          cardId: card.id,
          deckId: deck.id,
          seq: hIdx + 1,
          t: entry.t,
          r: entry.r,
          ivl: entry.ivl,
          ef: entry.ef,
          s: entry.s,
          entry,
          createdAt: nowTime,
          deviceId,
          voidedAt: null,
        };
        ops.push({ store: 'reviewLog', kind: 'add', record: rRec });
      });
    });
  });

  // Stats
  const days = sourceData.stats?.days ?? {};
  for (const [day, count] of Object.entries(days)) {
    ops.push({ store: 'stats', kind: 'put', record: { day, count } });
  }

  // Final verification marker in ops
  ops.push({ store: 'meta', kind: 'put', record: { key: 'migrationStatus', value: 'verified' } });
  ops.push({ store: 'meta', kind: 'put', record: { key: 'migratedAt', value: nowTime } });

  // 5. Apply ops atomically (one transaction)
  await backend.apply(ops);

  // 6. Post-migration verification
  const postSnap = await backend.loadAll();
  const reconstructed = reconstructAppDataFromDb(postSnap);
  const recomputed = buildSnapshot(reconstructed);

  if (recomputed.checksum !== plan.snapshot.checksum) {
    throw new Error(
      `Migration verification failed: checksum mismatch (expected ${plan.snapshot.checksum}, got ${recomputed.checksum})`,
    );
  }

  if (postSnap.cards.length !== plan.counts.cards) {
    throw new Error(
      `Migration verification failed: card count mismatch (expected ${plan.counts.cards}, got ${postSnap.cards.length})`,
    );
  }

  if (postSnap.reviewLog.length !== plan.counts.reviews) {
    throw new Error(
      `Migration verification failed: review count mismatch (expected ${plan.counts.reviews}, got ${postSnap.reviewLog.length})`,
    );
  }

  return {
    success: true,
    verified: true,
    checksum: plan.snapshot.checksum,
    counts: plan.counts,
    exportJson: plan.exportJson,
    snapshot: plan.snapshot,
  };
}

export async function confirmMigration(opts: {
  backend: DurableBackend;
  localStorage?: {
    setItem: (key: string, value: string) => void;
  };
}): Promise<void> {
  const snap = await opts.backend.loadAll();
  if (snap.meta.migrationStatus !== 'verified' && snap.meta.migrationStatus !== 'confirmed') {
    throw new Error('Cannot confirm unverified migration');
  }
  await opts.backend.apply([
    { store: 'meta', kind: 'put', record: { key: 'migrationStatus', value: 'confirmed' } },
  ]);
  if (opts.localStorage) {
    opts.localStorage.setItem('recall.backend', 'indexeddb');
  }
}

export async function rollbackMigration(opts: {
  backend: DurableBackend;
  factory?: IDBFactory;
  dbName?: string;
  localStorage?: {
    removeItem: (key: string) => void;
  };
}): Promise<void> {
  opts.backend.close();
  const dbName = opts.dbName ?? DB_NAME;
  const factory = opts.factory ?? (typeof indexedDB !== 'undefined' ? indexedDB : null);
  if (factory) {
    await new Promise<void>((resolve, reject) => {
      const r = factory.deleteDatabase(dbName);
      r.onsuccess = () => resolve();
      r.onerror = () => reject(r.error);
      r.onblocked = () => resolve();
    });
  }
  if (opts.localStorage) {
    opts.localStorage.removeItem('recall.backend');
  }
}
