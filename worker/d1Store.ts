import type {
  SyncCardRecord,
  SyncChangeset,
  SyncCursor,
  SyncDeckRecord,
  SyncFolderRecord,
  SyncPageCursors,
  SyncReviewLogRecord,
} from '../src/lib/sync-core/types';
import { compareHLCString, formatHLC, parseHLC, receiveHLC, rewindHLCString, tickHLC } from '../src/lib/sync-core/hlc';
import { maxHLC, mergeCard, mergeDeck, mergeFolder } from '../src/lib/sync-core/merge';
import { isSchedulingCorrupt, rebuildCardScheduling } from '../src/lib/sync-core/replay';
import type { D1Database, D1PreparedStatement, UserSession } from './types';

/**
 * Per-DB in-memory session cache so user_sessions is only queried on login / initial session
 * validation rather than on every sync cycle (Section 3 Step 3).
 */
const sessionCacheByDb = new WeakMap<D1Database, Map<string, UserSession>>();

function getSessionCache(db: D1Database): Map<string, UserSession> {
  let cache = sessionCacheByDb.get(db);
  if (!cache) {
    cache = new Map<string, UserSession>();
    sessionCacheByDb.set(db, cache);
  }
  return cache;
}

export async function getUserSession(db: D1Database, token: string): Promise<UserSession | null> {
  const cache = getSessionCache(db);
  const cached = cache.get(token);
  if (cached) {
    if (cached.expiresAt <= Date.now()) {
      cache.delete(token);
      await db.prepare('DELETE FROM user_sessions WHERE token = ?').bind(token).run();
      return null;
    }
    return { ...cached };
  }

  const row = await db
    .prepare('SELECT token, user_id, email, created_at, expires_at FROM user_sessions WHERE token = ?')
    .bind(token)
    .first<{ token: string; user_id: string; email: string; created_at: number; expires_at: number }>();

  if (!row) return null;
  if (row.expires_at <= Date.now()) {
    await db.prepare('DELETE FROM user_sessions WHERE token = ?').bind(token).run();
    return null;
  }

  const session: UserSession = {
    token: row.token,
    userId: row.user_id,
    email: row.email,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
  cache.set(token, session);
  return { ...session };
}

export async function saveUserSession(db: D1Database, session: UserSession): Promise<void> {
  await db
    .prepare(
      'INSERT INTO user_sessions (token, user_id, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    )
    .bind(session.token, session.userId, session.email, session.createdAt, session.expiresAt)
    .run();
  getSessionCache(db).set(session.token, { ...session });
}

export async function deleteUserSession(db: D1Database, token: string): Promise<void> {
  getSessionCache(db).delete(token);
  await db.prepare('DELETE FROM user_sessions WHERE token = ?').bind(token).run();
}

export async function getUserMeta(db: D1Database, userId: string, key: string): Promise<string | null> {
  const row = await db
    .prepare('SELECT value FROM user_meta WHERE user_id = ? AND key = ?')
    .bind(userId, key)
    .first<{ value: string }>();
  return row ? row.value : null;
}

export async function setUserMeta(
  db: D1Database,
  userId: string,
  key: string,
  value: string,
): Promise<void> {
  await db
    .prepare(
      'INSERT INTO user_meta (user_id, key, value, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
    )
    .bind(userId, key, value, Date.now())
    .run();
}

export async function setUserMetaBatch(
  db: D1Database,
  userId: string,
  entries: Record<string, string>,
  updatedAt: number = Date.now(),
): Promise<void> {
  const pairs = Object.entries(entries);
  if (pairs.length === 0) return;
  const stmts = pairs.map(([key, value]) =>
    db
      .prepare(
        'INSERT INTO user_meta (user_id, key, value, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      )
      .bind(userId, key, value, updatedAt),
  );
  await db.batch(stmts);
}

export interface SyncD1Result {
  serverCursor: SyncCursor;
  changeset: SyncChangeset;
  rowsWritten?: number;
  userMetaRowsWritten?: number;
  userMetaMap?: Map<string, string>;
}

/** In-memory per-user HLC cache so server_clock_hlc never burns D1 writes on every sync. */
const serverClockByUser = new Map<string, string>();

export function getInMemoryServerClock(userId: string): string | undefined {
  return serverClockByUser.get(userId);
}

export function setInMemoryServerClock(userId: string, hlc: string): void {
  serverClockByUser.set(userId, hlc);
}

/**
 * How far behind the client's cursor the pull query looks. Concurrent requests from two
 * devices can commit rows with an ingest stamp slightly below a cursor that was already
 * handed out; re-sending a short window of rows (merges are idempotent) guarantees no
 * device ever skips them.
 */
export const PULL_SAFETY_WINDOW_MS = 2 * 60 * 1000;

/** Maximum rows returned per table per sync-pull page (Section 4 Step 3). */
export const PULL_PAGE_LIMIT = 500;

/**
 * Maximum IDs per `WHERE user_id = ? AND id IN (...)` chunk.
 * Cloudflare D1 allows at most 100 bound parameters per prepared statement (1 user_id + 90 ids = 91 <= 100).
 */
export const ID_LOOKUP_CHUNK_SIZE = 90;

interface D1FolderRow {
  id: string;
  name: string;
  name_updated_at: string;
  description: string | null;
  color: string | null;
  settings_json: string | null;
  created_at: string;
  updated_at: string;
  deleted: number;
  deleted_at: string | null;
}

interface D1DeckRow {
  id: string;
  folder_id: string | null;
  folder_id_updated_at: string | null;
  name: string;
  name_updated_at: string;
  title: string | null;
  description: string | null;
  settings_json: string;
  match_scores_json: string | null;
  created_at: number;
  updated_at: string;
  deleted: number;
  deleted_at: string | null;
}

interface D1CardRow {
  id: string;
  deck_id: string;
  front: string;
  back: string;
  tags_json: string | null;
  image_url: string | null;
  answer_image_url: string | null;
  question_image_url: string | null;
  content_updated_at: string;
  starred: number;
  hidden: number;
  flags_updated_at: string;
  test_misses: number | null;
  game_misses: number | null;
  reps: number;
  interval: number;
  ease_factor: number;
  due_date: string;
  state: string;
  step: number | null;
  due_at: number | null;
  relearning: number;
  lapses: number;
  last_reviewed: number | null;
  reset_at?: number | null;
  last_replayed_review_id: string | null;
  created_at: number;
  updated_at: string;
  deleted: number;
  deleted_at: string | null;
  fsrs_json?: string | null;
  sm2_json?: string | null;
}

interface D1ReviewLogRow {
  id: string;
  card_id: string;
  reviewed_at: number;
  rating: number;
  interval: number;
  ease_factor: number;
  state_before: string;
  hlc: string;
  stability?: number | null;
  difficulty?: number | null;
  scheduled_days?: number | null;
  scheduler?: string | null;
}

/** Order-independent comparison of the persisted fields of two sync records. */
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([k, v]) => v !== undefined && v !== null && k !== 'syncedAt' && k !== 'updatedAt')
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** True when merging changed nothing, so the row does not need to be rewritten. */
export function sameRecord(a: unknown, b: unknown): boolean {
  return stableStringify(a) === stableStringify(b);
}

export function sameCardRecord(a: SyncCardRecord, b: SyncCardRecord): boolean {
  if (
    a.deckId !== b.deckId ||
    a.front !== b.front ||
    a.back !== b.back ||
    (a.imageUrl ?? null) !== (b.imageUrl ?? null) ||
    (a.answerImageUrl ?? null) !== (b.answerImageUrl ?? null) ||
    (a.questionImageUrl ?? null) !== (b.questionImageUrl ?? null) ||
    Boolean(a.starred) !== Boolean(b.starred) ||
    Boolean(a.hidden) !== Boolean(b.hidden) ||
    (a.testMisses ?? 0) !== (b.testMisses ?? 0) ||
    (a.gameMisses ?? 0) !== (b.gameMisses ?? 0) ||
    a.reps !== b.reps ||
    a.interval !== b.interval ||
    a.easeFactor !== b.easeFactor ||
    a.dueDate !== b.dueDate ||
    a.state !== b.state ||
    (a.step ?? null) !== (b.step ?? null) ||
    (a.dueAt ?? null) !== (b.dueAt ?? null) ||
    Boolean(a.relearning) !== Boolean(b.relearning) ||
    a.lapses !== b.lapses ||
    (a.lastReviewed ?? null) !== (b.lastReviewed ?? null) ||
    (a.lastReplayedReviewId ?? null) !== (b.lastReplayedReviewId ?? null) ||
    Boolean(a.deleted) !== Boolean(b.deleted) ||
    (a.deletedAt ?? null) !== (b.deletedAt ?? null)
  ) {
    return false;
  }
  if (JSON.stringify(a.tags ?? []) !== JSON.stringify(b.tags ?? [])) {
    return false;
  }
  if (JSON.stringify(a.fsrs ?? null) !== JSON.stringify(b.fsrs ?? null)) {
    return false;
  }
  if (JSON.stringify(a.sm2 ?? null) !== JSON.stringify(b.sm2 ?? null)) {
    return false;
  }
  return true;
}

export function sameDeckRecord(a: SyncDeckRecord, b: SyncDeckRecord): boolean {
  if (
    a.name !== b.name ||
    (a.title ?? null) !== (b.title ?? null) ||
    (a.description ?? null) !== (b.description ?? null) ||
    (a.folderId ?? null) !== (b.folderId ?? null) ||
    Boolean(a.deleted) !== Boolean(b.deleted) ||
    (a.deletedAt ?? null) !== (b.deletedAt ?? null)
  ) {
    return false;
  }
  if (JSON.stringify(a.settings) !== JSON.stringify(b.settings)) {
    return false;
  }
  if (JSON.stringify(a.matchScores ?? null) !== JSON.stringify(b.matchScores ?? null)) {
    return false;
  }
  return true;
}

export function sameFolderRecord(a: SyncFolderRecord, b: SyncFolderRecord): boolean {
  if (
    a.name !== b.name ||
    (a.description ?? null) !== (b.description ?? null) ||
    (a.color ?? null) !== (b.color ?? null) ||
    Boolean(a.deleted) !== Boolean(b.deleted) ||
    (a.deletedAt ?? null) !== (b.deletedAt ?? null)
  ) {
    return false;
  }
  if (JSON.stringify(a.settings ?? null) !== JSON.stringify(b.settings ?? null)) {
    return false;
  }
  return true;
}

/**
 * Executes a delta synchronization transaction against D1 for a specific user.
 * Guarantees zero data loss, immutable append-only review logs, and strict per-user isolation.
 */
export async function syncUserWithD1(
  db: D1Database,
  userId: string,
  incoming: SyncChangeset,
  serverClockHlc: string,
  wallTime: number = Date.now(),
): Promise<SyncD1Result> {
  // Fetch all user_meta rows for this user in a single query (replaces per-key and LIKE queries)
  const existingMetaRes = await db
    .prepare('SELECT key, value FROM user_meta WHERE user_id = ?')
    .bind(userId)
    .all<{ key: string; value: string }>();
  const existingMetaMap = new Map<string, string>();
  for (const row of existingMetaRes.results ?? []) {
    existingMetaMap.set(row.key, row.value);
  }

  // Advance server logical clock (fallback to stored server_clock_hlc if cold start, then keep in memory)
  const previousServerClockHlc =
    serverClockByUser.get(userId) ?? existingMetaMap.get('server_clock_hlc') ?? serverClockHlc;
  let clock = parseHLC(previousServerClockHlc);
  try {
    let highestClientHlc = incoming.clientCursor.hlc;
    for (const f of incoming.folders) {
      if (f.updatedAt) highestClientHlc = maxHLC(highestClientHlc, f.updatedAt);
    }
    for (const d of incoming.decks) {
      if (d.updatedAt) highestClientHlc = maxHLC(highestClientHlc, d.updatedAt);
      if (d.nameUpdatedAt) highestClientHlc = maxHLC(highestClientHlc, d.nameUpdatedAt);
    }
    for (const c of incoming.cards) {
      if (c.updatedAt) highestClientHlc = maxHLC(highestClientHlc, c.updatedAt);
      if (c.contentUpdatedAt) highestClientHlc = maxHLC(highestClientHlc, c.contentUpdatedAt);
    }
    for (const l of incoming.reviewLogs) {
      if (l.hlc) highestClientHlc = maxHLC(highestClientHlc, l.hlc);
    }
    const clientHlc = parseHLC(highestClientHlc);
    clock = receiveHLC(clock, clientHlc, wallTime);
  } catch {
    clock = tickHLC(clock, wallTime);
  }
  const ingestHlc = formatHLC(clock);
  serverClockByUser.set(userId, ingestHlc);

  const statements: D1PreparedStatement[] = [];
  let userMetaRowsWritten = 0;
  let totalRowsWritten = 0;

  // Ensure monotonic, strictly unique cursor timestamps on newly written rows so single-column
  // cursor queries (updated_at > ? and hlc > ?) never miss offline edits or collide on pagination boundaries.
  const usedWriteHlcs = new Set<string>();
  const ensureMonotonicCursorHlc = (candidateHlc: string): string => {
    if (
      compareHLCString(candidateHlc, previousServerClockHlc) > 0 &&
      !usedWriteHlcs.has(candidateHlc)
    ) {
      usedWriteHlcs.add(candidateHlc);
      return candidateHlc;
    }
    clock = tickHLC(clock, wallTime);
    const nextHlc = formatHLC(clock);
    usedWriteHlcs.add(nextHlc);
    return nextHlc;
  };

  // 1. Process Review Logs (Append-Only; batch-skip IDs already in D1 to avoid redundant writes)
  if (incoming.reviewLogs.length > 0) {
    const existingLogIds = new Set<string>();
    const incomingLogIds = incoming.reviewLogs.map((l) => l.id);
    for (let i = 0; i < incomingLogIds.length; i += ID_LOOKUP_CHUNK_SIZE) {
      const chunkIds = incomingLogIds.slice(i, i + ID_LOOKUP_CHUNK_SIZE);
      const placeholders = chunkIds.map(() => '?').join(', ');
      const existingLogsRes = await db
        .prepare(`SELECT id FROM review_logs WHERE user_id = ? AND id IN (${placeholders})`)
        .bind(userId, ...chunkIds)
        .all<{ id: string }>();
      for (const r of existingLogsRes.results ?? []) {
        existingLogIds.add(r.id);
      }
    }

    for (const log of incoming.reviewLogs) {
      if (existingLogIds.has(log.id)) continue;
      const persistedHlc = ensureMonotonicCursorHlc(log.hlc);
      statements.push(
        db
          .prepare(
            'INSERT OR IGNORE INTO review_logs (id, user_id, card_id, reviewed_at, rating, interval, ease_factor, state_before, hlc, synced_at, stability, difficulty, scheduled_days, scheduler) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          )
          .bind(
            log.id,
            userId,
            log.cardId,
            log.reviewedAt,
            log.rating,
            log.interval,
            log.easeFactor,
            log.stateBefore,
            persistedHlc,
            ingestHlc,
            log.stability ?? null,
            log.difficulty ?? null,
            log.scheduledDays ?? null,
            log.scheduler ?? null,
          ),
      );
      totalRowsWritten++;
    }
  }

  // 1b. Process Daily Stats (Take MAX count per day; only write to D1 if row is new or strictly higher)
  if (incoming.stats && typeof incoming.stats === 'object') {
    const incomingEntries = Object.entries(incoming.stats).filter(
      ([_, count]) => typeof count === 'number' && count > 0,
    );
    if (incomingEntries.length > 0) {
      const existingStatsRes = await db
        .prepare('SELECT day, count FROM stats WHERE user_id = ?')
        .bind(userId)
        .all<{ day: string; count: number }>();
      const existingStatsMap = new Map<string, number>();
      for (const row of existingStatsRes.results ?? []) {
        existingStatsMap.set(row.day, row.count);
      }

      for (const [day, count] of incomingEntries) {
        const currentServerCount = existingStatsMap.get(day);
        if (currentServerCount === undefined || count > currentServerCount) {
          statements.push(
            db
              .prepare(
                'INSERT INTO stats (user_id, day, count, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, day) DO UPDATE SET count = excluded.count, updated_at = excluded.updated_at',
              )
              .bind(userId, day, count, ingestHlc),
          );
          totalRowsWritten++;
        }
      }
    }
  }

  // 1c. Process Settings Preferences (dirty-checked against existingMetaMap + explicit deletes + multi-row batch upsert)
  if (Array.isArray(incoming.deletedSettings)) {
    for (const rawKey of incoming.deletedSettings) {
      if (typeof rawKey === 'string' && rawKey.length > 0) {
        const metaKey = rawKey.startsWith('setting:') ? rawKey : `setting:${rawKey}`;
        if (existingMetaMap.has(metaKey)) {
          statements.push(
            db.prepare('DELETE FROM user_meta WHERE user_id = ? AND key = ?').bind(userId, metaKey),
          );
          existingMetaMap.delete(metaKey);
          userMetaRowsWritten++;
          totalRowsWritten++;
        }
      }
    }
  }

  if (incoming.settings && typeof incoming.settings === 'object') {
    const changedMetaRows: Array<{ key: string; val: string }> = [];
    for (const [key, val] of Object.entries(incoming.settings)) {
      const metaKey = key.startsWith('setting:') ? key : `setting:${key}`;
      if (val === null) {
        if (existingMetaMap.has(metaKey)) {
          statements.push(
            db.prepare('DELETE FROM user_meta WHERE user_id = ? AND key = ?').bind(userId, metaKey),
          );
          existingMetaMap.delete(metaKey);
          userMetaRowsWritten++;
          totalRowsWritten++;
        }
      } else if (typeof val === 'string') {
        if (existingMetaMap.get(metaKey) !== val) {
          changedMetaRows.push({ key: metaKey, val });
          existingMetaMap.set(metaKey, val);
          userMetaRowsWritten++;
          totalRowsWritten++;
        }
      }
    }

    // Multi-row upsert for changed user_meta keys (up to 20 rows = 80 params per statement inside db.batch)
    const META_UPSERT_CHUNK = 20;
    for (let i = 0; i < changedMetaRows.length; i += META_UPSERT_CHUNK) {
      const slice = changedMetaRows.slice(i, i + META_UPSERT_CHUNK);
      const valueTuples = slice.map(() => '(?, ?, ?, ?)').join(', ');
      const bindParams: unknown[] = [];
      for (const item of slice) {
        bindParams.push(userId, item.key, item.val, wallTime);
      }
      statements.push(
        db
          .prepare(
            `INSERT INTO user_meta (user_id, key, value, updated_at) VALUES ${valueTuples} ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
          )
          .bind(...bindParams),
      );
    }
  }

  // 2. Batch-fetch existing folders for incoming folder IDs (Section 3 Step 2)
  if (incoming.folders.length > 0) {
    const existingFoldersById = new Map<string, D1FolderRow>();
    const folderIds = incoming.folders.map((f) => f.id);
    for (let i = 0; i < folderIds.length; i += ID_LOOKUP_CHUNK_SIZE) {
      const chunkIds = folderIds.slice(i, i + ID_LOOKUP_CHUNK_SIZE);
      const placeholders = chunkIds.map(() => '?').join(', ');
      const res = await db
        .prepare(`SELECT * FROM folders WHERE user_id = ? AND id IN (${placeholders})`)
        .bind(userId, ...chunkIds)
        .all<D1FolderRow>();
      for (const row of res.results ?? []) {
        existingFoldersById.set(row.id, row);
      }
    }

    for (const folder of incoming.folders) {
      const existing = existingFoldersById.get(folder.id);
      let merged: SyncFolderRecord = folder;
      if (existing) {
        const localRecord: SyncFolderRecord = {
          id: existing.id,
          name: existing.name,
          nameUpdatedAt: existing.name_updated_at,
          description: existing.description ?? undefined,
          color: existing.color ?? undefined,
          settings: existing.settings_json ? JSON.parse(existing.settings_json) : undefined,
          updatedAt: existing.updated_at,
          deleted: existing.deleted === 1,
          deletedAt: existing.deleted_at ?? undefined,
        };
        merged = mergeFolder(localRecord, folder);
        if (sameFolderRecord(merged, localRecord)) continue;
      }

      const persistedUpdatedAt = ensureMonotonicCursorHlc(merged.updatedAt);
      statements.push(
        db
          .prepare(
            'INSERT OR REPLACE INTO folders (id, user_id, name, name_updated_at, description, color, settings_json, created_at, updated_at, deleted, deleted_at, synced_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          )
          .bind(
            merged.id,
            userId,
            merged.name,
            merged.nameUpdatedAt,
            merged.description ?? null,
            merged.color ?? null,
            merged.settings ? JSON.stringify(merged.settings) : null,
            new Date(wallTime).toISOString(),
            persistedUpdatedAt,
            merged.deleted ? 1 : 0,
            merged.deletedAt ?? null,
            ingestHlc,
          ),
      );
      totalRowsWritten++;
    }
  }

  // 3. Batch-fetch existing decks for incoming deck IDs (Section 3 Step 2)
  if (incoming.decks.length > 0) {
    const existingDecksById = new Map<string, D1DeckRow>();
    const deckIds = incoming.decks.map((d) => d.id);
    for (let i = 0; i < deckIds.length; i += ID_LOOKUP_CHUNK_SIZE) {
      const chunkIds = deckIds.slice(i, i + ID_LOOKUP_CHUNK_SIZE);
      const placeholders = chunkIds.map(() => '?').join(', ');
      const res = await db
        .prepare(`SELECT * FROM decks WHERE user_id = ? AND id IN (${placeholders})`)
        .bind(userId, ...chunkIds)
        .all<D1DeckRow>();
      for (const row of res.results ?? []) {
        existingDecksById.set(row.id, row);
      }
    }

    for (const deck of incoming.decks) {
      const existing = existingDecksById.get(deck.id);
      let merged: SyncDeckRecord = deck;
      if (existing) {
        const localRecord: SyncDeckRecord = {
          id: existing.id,
          name: existing.name,
          nameUpdatedAt: existing.name_updated_at,
          title: existing.title ?? undefined,
          description: existing.description ?? undefined,
          folderId: existing.folder_id ?? undefined,
          folderIdUpdatedAt: existing.folder_id_updated_at ?? existing.updated_at,
          settings: JSON.parse(existing.settings_json),
          matchScores: existing.match_scores_json ? JSON.parse(existing.match_scores_json) : undefined,
          updatedAt: existing.updated_at,
          deleted: existing.deleted === 1,
          deletedAt: existing.deleted_at ?? undefined,
        };
        merged = mergeDeck(localRecord, deck);
        if (sameDeckRecord(merged, localRecord)) continue;
      }

      const persistedUpdatedAt = ensureMonotonicCursorHlc(merged.updatedAt);
      statements.push(
        db
          .prepare(
            'INSERT OR REPLACE INTO decks (id, user_id, folder_id, folder_id_updated_at, name, name_updated_at, title, description, settings_json, match_scores_json, created_at, updated_at, deleted, deleted_at, synced_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          )
          .bind(
            merged.id,
            userId,
            merged.folderId ?? null,
            merged.folderIdUpdatedAt,
            merged.name,
            merged.nameUpdatedAt,
            merged.title ?? null,
            merged.description ?? null,
            JSON.stringify(merged.settings),
            merged.matchScores ? JSON.stringify(merged.matchScores) : null,
            wallTime,
            persistedUpdatedAt,
            merged.deleted ? 1 : 0,
            merged.deletedAt ?? null,
            ingestHlc,
          ),
      );
      totalRowsWritten++;
    }
  }

  // 4. Batch-fetch existing cards for incoming cards (Section 3 Step 2: never one query per card)
  if (incoming.cards.length > 0) {
    const existingCardsById = new Map<string, D1CardRow>();
    const cardIds = incoming.cards.map((c) => c.id);
    for (let i = 0; i < cardIds.length; i += ID_LOOKUP_CHUNK_SIZE) {
      const chunkIds = cardIds.slice(i, i + ID_LOOKUP_CHUNK_SIZE);
      const placeholders = chunkIds.map(() => '?').join(', ');
      const res = await db
        .prepare(`SELECT * FROM cards WHERE user_id = ? AND id IN (${placeholders})`)
        .bind(userId, ...chunkIds)
        .all<D1CardRow>();
      for (const row of res.results ?? []) {
        existingCardsById.set(row.id, row);
      }
    }

    // Pre-identify cards that need review_logs corruption verification and batch-fetch their logs
    const mergedCandidates: Array<{
      card: SyncCardRecord;
      localRecord?: SyncCardRecord;
      merged: SyncCardRecord;
      needsLogCheck: boolean;
    }> = [];
    const cardIdsNeedingLogs: string[] = [];

    for (const card of incoming.cards) {
      const existing = existingCardsById.get(card.id);
      if (!existing) {
        mergedCandidates.push({ card, merged: card, needsLogCheck: false });
        continue;
      }
      const localRecord: SyncCardRecord = {
        id: existing.id,
        deckId: existing.deck_id,
        front: existing.front,
        back: existing.back,
        tags: existing.tags_json ? JSON.parse(existing.tags_json) : [],
        imageUrl: existing.image_url ?? undefined,
        answerImageUrl: existing.answer_image_url ?? undefined,
        questionImageUrl: existing.question_image_url ?? undefined,
        contentUpdatedAt: existing.content_updated_at,
        starred: existing.starred === 1,
        hidden: existing.hidden === 1,
        flagsUpdatedAt: existing.flags_updated_at,
        testMisses: existing.test_misses ?? 0,
        gameMisses: existing.game_misses ?? 0,
        reps: existing.reps,
        interval: existing.interval,
        easeFactor: existing.ease_factor,
        dueDate: existing.due_date,
        state: existing.state as any,
        step: existing.step ?? undefined,
        dueAt: existing.due_at ?? undefined,
        relearning: existing.relearning === 1,
        lapses: existing.lapses,
        lastReviewed: existing.last_reviewed ?? undefined,
        resetAt: existing.reset_at ?? undefined,
        lastReplayedReviewId: existing.last_replayed_review_id ?? undefined,
        updatedAt: existing.updated_at,
        deleted: existing.deleted === 1,
        deletedAt: existing.deleted_at ?? undefined,
        fsrs: existing.fsrs_json ? JSON.parse(existing.fsrs_json) : undefined,
        sm2: existing.sm2_json ? JSON.parse(existing.sm2_json) : undefined,
      };
      const merged = mergeCard(localRecord, card);
      const needsLogCheck =
        merged.reps > 10 || merged.interval >= 36_500 || merged.easeFactor > 10;
      if (needsLogCheck) {
        cardIdsNeedingLogs.push(merged.id);
      }
      mergedCandidates.push({ card, localRecord, merged, needsLogCheck });
    }

    const serverLogsByCardId = new Map<string, SyncReviewLogRecord[]>();
    if (cardIdsNeedingLogs.length > 0) {
      for (let i = 0; i < cardIdsNeedingLogs.length; i += ID_LOOKUP_CHUNK_SIZE) {
        const chunkCardIds = cardIdsNeedingLogs.slice(i, i + ID_LOOKUP_CHUNK_SIZE);
        const placeholders = chunkCardIds.map(() => '?').join(', ');
        const cardLogsRes = await db
          .prepare(
            `SELECT id, card_id, reviewed_at, rating, interval, ease_factor, state_before, hlc FROM review_logs WHERE user_id = ? AND card_id IN (${placeholders})`,
          )
          .bind(userId, ...chunkCardIds)
          .all<D1ReviewLogRow>();
        for (const r of cardLogsRes.results ?? []) {
          const list = serverLogsByCardId.get(r.card_id) ?? [];
          list.push({
            id: r.id,
            cardId: r.card_id,
            reviewedAt: r.reviewed_at,
            rating: r.rating as any,
            interval: r.interval,
            easeFactor: r.ease_factor,
            stateBefore: r.state_before as any,
            hlc: r.hlc,
          });
          serverLogsByCardId.set(r.card_id, list);
        }
      }
    }

    for (const item of mergedCandidates) {
      let merged = item.merged;
      if (item.needsLogCheck) {
        const serverLogs = [...(serverLogsByCardId.get(merged.id) ?? [])];
        for (const l of incoming.reviewLogs) {
          if (l.cardId === merged.id && !serverLogs.some((s) => s.id === l.id)) {
            serverLogs.push(l);
          }
        }
        if (serverLogs.length > 0 && isSchedulingCorrupt(merged, serverLogs.length)) {
          merged = rebuildCardScheduling(merged, serverLogs);
        }
      }

      if (item.localRecord && sameCardRecord(merged, item.localRecord)) {
        continue;
      }

      const persistedUpdatedAt = ensureMonotonicCursorHlc(merged.updatedAt);
      statements.push(
        db
          .prepare(
            'INSERT OR REPLACE INTO cards (id, user_id, deck_id, front, back, tags_json, image_url, answer_image_url, question_image_url, content_updated_at, starred, hidden, flags_updated_at, test_misses, game_misses, reps, interval, ease_factor, due_date, state, step, due_at, relearning, lapses, last_reviewed, reset_at, last_replayed_review_id, created_at, updated_at, deleted, deleted_at, synced_at, fsrs_json, sm2_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          )
          .bind(
            merged.id,
            userId,
            merged.deckId,
            merged.front,
            merged.back,
            JSON.stringify(merged.tags),
            merged.imageUrl ?? null,
            merged.answerImageUrl ?? null,
            merged.questionImageUrl ?? null,
            merged.contentUpdatedAt,
            merged.starred ? 1 : 0,
            merged.hidden ? 1 : 0,
            merged.flagsUpdatedAt,
            merged.testMisses ?? 0,
            merged.gameMisses ?? 0,
            merged.reps,
            merged.interval,
            merged.easeFactor,
            merged.dueDate,
            merged.state,
            merged.step ?? null,
            merged.dueAt ?? null,
            merged.relearning ? 1 : 0,
            merged.lapses,
            merged.lastReviewed ?? null,
            merged.resetAt ?? null,
            merged.lastReplayedReviewId ?? null,
            wallTime,
            persistedUpdatedAt,
            merged.deleted ? 1 : 0,
            merged.deletedAt ?? null,
            ingestHlc,
            merged.fsrs ? JSON.stringify(merged.fsrs) : null,
            merged.sm2 ? JSON.stringify(merged.sm2) : null,
          ),
      );
      totalRowsWritten++;
    }
  }

  // Execute batch writes atomically in chunks of 100 statements to respect D1 limits (Section 6)
  const BATCH_CHUNK = 100;
  for (let i = 0; i < statements.length; i += BATCH_CHUNK) {
    const chunk = statements.slice(i, i + BATCH_CHUNK);
    await db.batch(chunk);
  }

  // 5. Query Delta Changeset for this user using single monotonic cursor columns + composite indexes
  // and LIMIT 500 pagination (Section 4 Steps 1, 2, 3) in parallel
  const baseCutoffHlc = incoming.clientCursor.hlc;
  const foldersCutoff = incoming.pageCursors?.folders ?? baseCutoffHlc;
  const decksCutoff = incoming.pageCursors?.decks ?? baseCutoffHlc;
  const cardsCutoff = incoming.pageCursors?.cards ?? baseCutoffHlc;
  const logsCutoff = incoming.pageCursors?.reviewLogs ?? baseCutoffHlc;

  const [foldersRes, decksRes, cardsRes, logsRes, statsRes] = await Promise.all([
    db
      .prepare(
        `SELECT * FROM folders WHERE user_id = ? AND updated_at > ? ORDER BY updated_at ASC LIMIT ${PULL_PAGE_LIMIT}`,
      )
      .bind(userId, foldersCutoff)
      .all<D1FolderRow>(),
    db
      .prepare(
        `SELECT * FROM decks WHERE user_id = ? AND updated_at > ? ORDER BY updated_at ASC LIMIT ${PULL_PAGE_LIMIT}`,
      )
      .bind(userId, decksCutoff)
      .all<D1DeckRow>(),
    db
      .prepare(
        `SELECT * FROM cards WHERE user_id = ? AND updated_at > ? ORDER BY updated_at ASC LIMIT ${PULL_PAGE_LIMIT}`,
      )
      .bind(userId, cardsCutoff)
      .all<D1CardRow>(),
    db
      .prepare(
        `SELECT * FROM review_logs WHERE user_id = ? AND hlc > ? ORDER BY hlc ASC LIMIT ${PULL_PAGE_LIMIT}`,
      )
      .bind(userId, logsCutoff)
      .all<D1ReviewLogRow>(),
    incoming.pageCursors
      ? Promise.resolve({ results: [] as Array<{ day: string; count: number }> })
      : baseCutoffHlc
        ? db
            .prepare('SELECT day, count FROM stats WHERE user_id = ? AND updated_at > ?')
            .bind(userId, baseCutoffHlc)
            .all<{ day: string; count: number }>()
        : db
            .prepare('SELECT day, count FROM stats WHERE user_id = ?')
            .bind(userId)
            .all<{ day: string; count: number }>(),
  ]);

  const deltaFolders: SyncFolderRecord[] = (foldersRes.results ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    nameUpdatedAt: r.name_updated_at,
    description: r.description ?? undefined,
    color: r.color ?? undefined,
    settings: r.settings_json ? JSON.parse(r.settings_json) : undefined,
    updatedAt: r.updated_at,
    deleted: r.deleted === 1,
    deletedAt: r.deleted_at ?? undefined,
  }));

  const deltaDecks: SyncDeckRecord[] = (decksRes.results ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    nameUpdatedAt: r.name_updated_at,
    title: r.title ?? undefined,
    description: r.description ?? undefined,
    folderId: r.folder_id ?? undefined,
    folderIdUpdatedAt: r.folder_id_updated_at ?? r.updated_at,
    settings: JSON.parse(r.settings_json),
    matchScores: r.match_scores_json ? JSON.parse(r.match_scores_json) : undefined,
    updatedAt: r.updated_at,
    deleted: r.deleted === 1,
    deletedAt: r.deleted_at ?? undefined,
  }));

  const deltaCards: SyncCardRecord[] = (cardsRes.results ?? []).map((r) => ({
    id: r.id,
    deckId: r.deck_id,
    front: r.front,
    back: r.back,
    tags: r.tags_json ? JSON.parse(r.tags_json) : [],
    imageUrl: r.image_url ?? undefined,
    answerImageUrl: r.answer_image_url ?? undefined,
    questionImageUrl: r.question_image_url ?? undefined,
    contentUpdatedAt: r.content_updated_at,
    starred: r.starred === 1,
    hidden: r.hidden === 1,
    flagsUpdatedAt: r.flags_updated_at,
    testMisses: r.test_misses ?? 0,
    gameMisses: r.game_misses ?? 0,
    reps: r.reps,
    interval: r.interval,
    easeFactor: r.ease_factor,
    dueDate: r.due_date,
    state: r.state as any,
    step: r.step ?? undefined,
    dueAt: r.due_at ?? undefined,
    relearning: r.relearning === 1,
    lapses: r.lapses,
    lastReviewed: r.last_reviewed ?? undefined,
    resetAt: r.reset_at ?? undefined,
    lastReplayedReviewId: r.last_replayed_review_id ?? undefined,
    updatedAt: r.updated_at,
    deleted: r.deleted === 1,
    deletedAt: r.deleted_at ?? undefined,
    fsrs: r.fsrs_json ? JSON.parse(r.fsrs_json) : undefined,
    sm2: r.sm2_json ? JSON.parse(r.sm2_json) : undefined,
  }));

  const deltaLogs: SyncReviewLogRecord[] = (logsRes.results ?? []).map((r) => ({
    id: r.id,
    cardId: r.card_id,
    reviewedAt: r.reviewed_at,
    rating: r.rating as any,
    interval: r.interval,
    easeFactor: r.ease_factor,
    stateBefore: r.state_before as any,
    hlc: r.hlc,
    stability: r.stability ?? undefined,
    difficulty: r.difficulty ?? undefined,
    scheduledDays: r.scheduled_days ?? undefined,
    scheduler: (r.scheduler as any) ?? undefined,
  }));

  // Filter settings for user in-memory from the single user_meta fetch (no extra D1 query or LIKE scan)
  const deltaSettings: Record<string, string> = {};
  for (const [k, v] of existingMetaMap.entries()) {
    if (k.startsWith('setting:')) {
      const rawKey = k.slice('setting:'.length);
      deltaSettings[rawKey] = v;
    }
  }

  const deltaStats: Record<string, number> = {};
  for (const row of statsRes.results ?? []) {
    deltaStats[row.day] = row.count;
  }

  // Resurrect deck if active card added to deleted deck (Invariant 8)
  for (const card of deltaCards) {
    if (!card.deleted) {
      const deck = deltaDecks.find((d) => d.id === card.deckId);
      if (deck && deck.deleted) {
        const deckDeletedAt = deck.deletedAt ?? deck.updatedAt;
        if (compareHLCString(card.contentUpdatedAt, deckDeletedAt) > 0) {
          clock = tickHLC(clock, wallTime);
          const resurrectionHlc = formatHLC(clock);
          deck.deleted = false;
          deck.deletedAt = undefined;
          deck.updatedAt = resurrectionHlc;
          await db
            .prepare('UPDATE decks SET deleted = 0, deleted_at = NULL, updated_at = ? WHERE user_id = ? AND id = ?')
            .bind(resurrectionHlc, userId, deck.id)
            .run();
        }
      }
    }
  }

  const finalCursorHlc = formatHLC(clock);
  serverClockByUser.set(userId, finalCursorHlc);
  const serverCursor: SyncCursor = {
    hlc: finalCursorHlc,
    wallTime,
  };

  const foldersHasMore = deltaFolders.length >= PULL_PAGE_LIMIT;
  const decksHasMore = deltaDecks.length >= PULL_PAGE_LIMIT;
  const cardsHasMore = deltaCards.length >= PULL_PAGE_LIMIT;
  const logsHasMore = deltaLogs.length >= PULL_PAGE_LIMIT;
  const hasMore = foldersHasMore || decksHasMore || cardsHasMore || logsHasMore;

  const nextPageCursors: SyncPageCursors | undefined = hasMore
    ? {
        folders: foldersHasMore ? deltaFolders[deltaFolders.length - 1].updatedAt : finalCursorHlc,
        decks: decksHasMore ? deltaDecks[deltaDecks.length - 1].updatedAt : finalCursorHlc,
        cards: cardsHasMore ? deltaCards[deltaCards.length - 1].updatedAt : finalCursorHlc,
        reviewLogs: logsHasMore ? deltaLogs[deltaLogs.length - 1].hlc : finalCursorHlc,
      }
    : undefined;

  return {
    serverCursor,
    rowsWritten: totalRowsWritten,
    userMetaRowsWritten,
    userMetaMap: existingMetaMap,
    changeset: {
      schemaVersion: 1,
      clientCursor: incoming.clientCursor,
      serverCursor,
      hasMore,
      nextPageCursors,
      folders: deltaFolders,
      decks: deltaDecks,
      cards: deltaCards,
      reviewLogs: deltaLogs,
      stats: deltaStats,
      settings: Object.keys(deltaSettings).length > 0 ? deltaSettings : undefined,
      deletedSettings:
        Array.isArray(incoming.deletedSettings) && incoming.deletedSettings.length > 0
          ? incoming.deletedSettings
          : undefined,
    },
  };
}
