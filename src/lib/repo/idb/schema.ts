/**
 * src/lib/repo/idb/schema.ts
 * Versioned IndexedDB schema (database `recall-db`).
 *
 * Every user-data record carries the metadata sync needs (docs/ux/sync-core.md, cloud-plan.md 4.1):
 *   sync.updatedAt  millisecond timestamp of the last local change (LWW input)
 *   sync.deletedAt  soft-delete tombstone (null while live). Records are NEVER hard-deleted.
 *   sync.deviceId   device that made the last change
 * The review log is append-only with globally unique ids; "undo" voids a row (voidedAt) instead of deleting it.
 *
 * Stores
 *   meta        key -> value        schemaVersion, deviceId, demoSeeded, migration state, ...
 *   folders     id   -> FolderRecord      (data = Folder, order = position)
 *   decks       id   -> DeckRecord        (data = Deck without cards, order = position)
 *   deckOrder   deckId -> card id order   (rewritten only when the sequence changes)
 *   cards       id   -> CardRecord        (data = SRSCard without history, deckId)   idx: byDeck, byUpdatedAt
 *   reviewLog   id   -> ReviewRecord      (append-only)                              idx: byCard, byCreatedAt
 *   stats       day  -> count
 *   settings    key  -> value           theme, active deck, API key, ... (device-local preferences)
 */
import type { Deck, Folder, ReviewLogEntry, SRSCard } from '../../../types';

export const DB_NAME = 'recall-db';
export const DB_VERSION = 1;
/** Logical schema version stored in meta (bumped together with DB_VERSION when a migration is added). */
export const SCHEMA_VERSION = 1;

export type StoreName = 'meta' | 'folders' | 'decks' | 'deckOrder' | 'cards' | 'reviewLog' | 'stats' | 'settings';
export const STORE_NAMES: StoreName[] = ['meta', 'folders', 'decks', 'deckOrder', 'cards', 'reviewLog', 'stats', 'settings'];

export interface SyncFields {
  updatedAt: number;
  deletedAt: number | null;
  deviceId: string;
}

export interface FolderRecord {
  id: string;
  data: Folder;
  order: number;
  sync: SyncFields;
}
export interface DeckRecord {
  id: string;
  data: Omit<Deck, 'cards'>;
  order: number;
  sync: SyncFields;
}
export interface DeckOrderRecord {
  deckId: string;
  cardIds: string[];
}
export interface CardRecord {
  id: string;
  deckId: string;
  data: Omit<SRSCard, 'history'>;
  sync: SyncFields;
}
export interface ReviewRecord {
  id: string;
  cardId: string;
  deckId: string;
  /** Position in the card's history; monotonically increasing per card (voided rows keep theirs). */
  seq: number;
  t: number;
  r: number;
  ivl: number;
  ef: number;
  s: string;
  /** The entry exactly as the app holds it (preserves unknown fields byte-for-byte). */
  entry: ReviewLogEntry;
  createdAt: number;
  deviceId: string;
  voidedAt: number | null;
}
export interface StatsRecord {
  day: string;
  count: number;
}
export interface SettingRecord {
  key: string;
  value: string;
}
export interface MetaRecord {
  key: string;
  value: unknown;
}

export interface DbSnapshot {
  meta: Record<string, unknown>;
  folders: FolderRecord[];
  decks: DeckRecord[];
  deckOrder: DeckOrderRecord[];
  cards: CardRecord[];
  reviewLog: ReviewRecord[];
  stats: StatsRecord[];
  settings: SettingRecord[];
}

/** Records are plain structured-clone data; each op targets exactly one store. */
export type DbOp =
  | { store: 'folders'; kind: 'put'; record: FolderRecord }
  | { store: 'decks'; kind: 'put'; record: DeckRecord }
  | { store: 'deckOrder'; kind: 'put'; record: DeckOrderRecord }
  | { store: 'cards'; kind: 'put'; record: CardRecord }
  | { store: 'reviewLog'; kind: 'add'; record: ReviewRecord }
  | { store: 'reviewLog'; kind: 'put'; record: ReviewRecord }
  | { store: 'reviewLog'; kind: 'delete'; key: string }
  | { store: 'stats'; kind: 'put'; record: StatsRecord }
  | { store: 'stats'; kind: 'delete'; key: string }
  | { store: 'settings'; kind: 'put'; record: SettingRecord }
  | { store: 'settings'; kind: 'delete'; key: string }
  | { store: 'meta'; kind: 'put'; record: MetaRecord }
  | { store: 'meta'; kind: 'delete'; key: string }
  | { store: 'folders' | 'decks' | 'cards'; kind: 'delete'; key: string };

export interface DurableBackend {
  /** Read every record (including tombstones and voided rows). */
  loadAll(): Promise<DbSnapshot>;
  /** Apply the ops in ONE atomic transaction (all or nothing). */
  apply(ops: DbOp[]): Promise<void>;
  close(): void;
}

export class StorageUnavailableError extends Error {
  override name = 'StorageUnavailableError';
  constructor(message = 'IndexedDB is not available') {
    super(message);
  }
}

export function opKey(op: DbOp): string {
  if (op.kind === 'delete') return `${op.store}:${op.key}`;
  const r = op.record as unknown as Record<string, unknown>;
  const k = (r.id ?? r.deckId ?? r.day ?? r.key) as string;
  return `${op.store}:${k}`;
}
