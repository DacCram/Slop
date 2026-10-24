import type {
  SyncCardRecord,
  SyncChangeset,
  SyncCursor,
  SyncDeckRecord,
  SyncFolderRecord,
  SyncReviewLogRecord,
} from '../src/lib/sync-core/types';
import { compareHLCString, formatHLC, parseHLC, receiveHLC, tickHLC } from '../src/lib/sync-core/hlc';
import { maxHLC, mergeCard, mergeDeck, mergeFolder } from '../src/lib/sync-core/merge';
import type { D1Database, D1PreparedStatement, UserSession } from './types';

export async function getUserSession(db: D1Database, token: string): Promise<UserSession | null> {
  const row = await db
    .prepare('SELECT token, user_id, email, created_at, expires_at FROM user_sessions WHERE token = ?')
    .bind(token)
    .first<{ token: string; user_id: string; email: string; created_at: number; expires_at: number }>();

  if (!row) return null;
  if (row.expires_at <= Date.now()) {
    await db.prepare('DELETE FROM user_sessions WHERE token = ?').bind(token).run();
    return null;
  }

  return {
    token: row.token,
    userId: row.user_id,
    email: row.email,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

export async function saveUserSession(db: D1Database, session: UserSession): Promise<void> {
  await db
    .prepare(
      'INSERT INTO user_sessions (token, user_id, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    )
    .bind(session.token, session.userId, session.email, session.createdAt, session.expiresAt)
    .run();
}

export async function deleteUserSession(db: D1Database, token: string): Promise<void> {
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

export interface SyncD1Result {
  serverCursor: SyncCursor;
  changeset: SyncChangeset;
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
  // Advance server logical clock
  let clock = parseHLC(serverClockHlc);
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

  const statements: D1PreparedStatement[] = [];

  // 1. Process Review Logs (Append-Only)
  for (const log of incoming.reviewLogs) {
    statements.push(
      db
        .prepare(
          'INSERT OR IGNORE INTO review_logs (id, user_id, card_id, reviewed_at, rating, interval, ease_factor, state_before, hlc, synced_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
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
          log.hlc,
          ingestHlc,
        ),
    );
  }

  // 2. Fetch existing folders for this user and merge
  for (const folder of incoming.folders) {
    const existing = await db
      .prepare('SELECT * FROM folders WHERE user_id = ? AND id = ?')
      .bind(userId, folder.id)
      .first<{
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
      }>();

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
    }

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
          merged.updatedAt,
          merged.deleted ? 1 : 0,
          merged.deletedAt ?? null,
          ingestHlc,
        ),
    );
  }

  // 3. Fetch existing decks for this user and merge
  for (const deck of incoming.decks) {
    const existing = await db
      .prepare('SELECT * FROM decks WHERE user_id = ? AND id = ?')
      .bind(userId, deck.id)
      .first<{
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
      }>();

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
    }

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
          merged.updatedAt,
          merged.deleted ? 1 : 0,
          merged.deletedAt ?? null,
          ingestHlc,
        ),
    );
  }

  // 4. Fetch existing cards for this user and merge
  for (const card of incoming.cards) {
    const existing = await db
      .prepare('SELECT * FROM cards WHERE user_id = ? AND id = ?')
      .bind(userId, card.id)
      .first<{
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
        last_replayed_review_id: string | null;
        created_at: number;
        updated_at: string;
        deleted: number;
        deleted_at: string | null;
      }>();

    let merged: SyncCardRecord = card;
    if (existing) {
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
        lastReplayedReviewId: existing.last_replayed_review_id ?? undefined,
        updatedAt: existing.updated_at,
        deleted: existing.deleted === 1,
        deletedAt: existing.deleted_at ?? undefined,
      };
      merged = mergeCard(localRecord, card);
    }

    statements.push(
      db
        .prepare(
          'INSERT OR REPLACE INTO cards (id, user_id, deck_id, front, back, tags_json, image_url, answer_image_url, question_image_url, content_updated_at, starred, hidden, flags_updated_at, test_misses, game_misses, reps, interval, ease_factor, due_date, state, step, due_at, relearning, lapses, last_reviewed, last_replayed_review_id, created_at, updated_at, deleted, deleted_at, synced_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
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
          merged.lastReplayedReviewId ?? null,
          wallTime,
          merged.updatedAt,
          merged.deleted ? 1 : 0,
          merged.deletedAt ?? null,
          ingestHlc,
        ),
    );
  }

  // Execute batch writes atomically in chunks of 100 to respect D1 limits
  const BATCH_CHUNK = 100;
  for (let i = 0; i < statements.length; i += BATCH_CHUNK) {
    const chunk = statements.slice(i, i + BATCH_CHUNK);
    await db.batch(chunk);
  }

  // 5. Query Delta Changeset for this user (strictly rows where updated_at > clientCursor.hlc OR synced_at > clientCursor.hlc)
  const cutoffHlc = incoming.clientCursor.hlc;

  const foldersRes = await db
    .prepare('SELECT * FROM folders WHERE user_id = ? AND (updated_at > ? OR synced_at > ?)')
    .bind(userId, cutoffHlc, cutoffHlc)
    .all<{
      id: string;
      name: string;
      name_updated_at: string;
      description: string | null;
      color: string | null;
      settings_json: string | null;
      updated_at: string;
      deleted: number;
      deleted_at: string | null;
    }>();

  const deltaFolders: SyncFolderRecord[] = foldersRes.results.map((r) => ({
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

  const decksRes = await db
    .prepare('SELECT * FROM decks WHERE user_id = ? AND (updated_at > ? OR synced_at > ?)')
    .bind(userId, cutoffHlc, cutoffHlc)
    .all<{
      id: string;
      folder_id: string | null;
      folder_id_updated_at: string | null;
      name: string;
      name_updated_at: string;
      title: string | null;
      description: string | null;
      settings_json: string;
      updated_at: string;
      deleted: number;
      deleted_at: string | null;
    }>();

  const deltaDecks: SyncDeckRecord[] = decksRes.results.map((r) => ({
    id: r.id,
    name: r.name,
    nameUpdatedAt: r.name_updated_at,
    title: r.title ?? undefined,
    description: r.description ?? undefined,
    folderId: r.folder_id ?? undefined,
    folderIdUpdatedAt: r.folder_id_updated_at ?? r.updated_at,
    settings: JSON.parse(r.settings_json),
    matchScores: (r as any).match_scores_json ? JSON.parse((r as any).match_scores_json) : undefined,
    updatedAt: r.updated_at,
    deleted: r.deleted === 1,
    deletedAt: r.deleted_at ?? undefined,
  }));

  const cardsRes = await db
    .prepare('SELECT * FROM cards WHERE user_id = ? AND (updated_at > ? OR synced_at > ?)')
    .bind(userId, cutoffHlc, cutoffHlc)
    .all<{
      id: string;
      deck_id: string;
      front: string;
      back: string;
      tags_json: string | null;
      image_url?: string | null;
      answer_image_url?: string | null;
      question_image_url?: string | null;
      content_updated_at: string;
      starred: number;
      hidden: number;
      flags_updated_at: string;
      test_misses?: number | null;
      game_misses?: number | null;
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
      last_replayed_review_id: string | null;
      updated_at: string;
      deleted: number;
      deleted_at: string | null;
    }>();

  const deltaCards: SyncCardRecord[] = cardsRes.results.map((r) => ({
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
    lastReplayedReviewId: r.last_replayed_review_id ?? undefined,
    updatedAt: r.updated_at,
    deleted: r.deleted === 1,
    deletedAt: r.deleted_at ?? undefined,
  }));

  const logsRes = await db
    .prepare('SELECT * FROM review_logs WHERE user_id = ? AND (hlc > ? OR synced_at > ?)')
    .bind(userId, cutoffHlc, cutoffHlc)
    .all<{
      id: string;
      card_id: string;
      reviewed_at: number;
      rating: number;
      interval: number;
      ease_factor: number;
      state_before: string;
      hlc: string;
    }>();

  const deltaLogs: SyncReviewLogRecord[] = logsRes.results.map((r) => ({
    id: r.id,
    cardId: r.card_id,
    reviewedAt: r.reviewed_at,
    rating: r.rating as any,
    interval: r.interval,
    easeFactor: r.ease_factor,
    stateBefore: r.state_before as any,
    hlc: r.hlc,
  }));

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

  const serverCursor: SyncCursor = {
    hlc: formatHLC(clock),
    wallTime,
  };

  return {
    serverCursor,
    changeset: {
      schemaVersion: 1,
      clientCursor: incoming.clientCursor,
      serverCursor,
      folders: deltaFolders,
      decks: deltaDecks,
      cards: deltaCards,
      reviewLogs: deltaLogs,
    },
  };
}
