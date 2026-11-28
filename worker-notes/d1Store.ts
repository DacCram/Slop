import { createHLC, formatHLC, parseHLC, receiveHLC, tickHLC } from '../src/lib/sync-core/hlc';
import type {
  D1Database,
  D1PreparedStatement,
  NotesSyncChangeset,
  NotesSyncEntity,
} from './types';

interface StoredRow {
  id: string;
  data_json: string;
  updated_at: string;
  deleted: number;
  deleted_at: string | null;
  synced_at: string | null;
  notebook_id?: string;
  section_id?: string;
  title?: string;
  ocr_text?: string;
}

const serverClockByDb = new WeakMap<D1Database, Map<string, string>>();
const ID_LOOKUP_CHUNK_SIZE = 90;
const BATCH_WRITE_CHUNK_SIZE = 100;

function getServerClockCache(db: D1Database): Map<string, string> {
  let map = serverClockByDb.get(db);
  if (!map) {
    map = new Map<string, string>();
    serverClockByDb.set(db, map);
  }
  return map;
}

export const MAX_NOTES_BLOB_BYTES = 20 * 1024 * 1024;
const BLOB_CHUNK_BYTES = 180 * 1024;

export async function getNotesUserMeta(
  db: D1Database,
  userId: string,
  key: string,
): Promise<string | null> {
  const row = await db
    .prepare('SELECT value FROM user_meta WHERE user_id = ? AND key = ?')
    .bind(userId, key)
    .first<{ value: string }>();
  return row?.value ?? null;
}

export async function setNotesUserMeta(
  db: D1Database,
  userId: string,
  key: string,
  value: string,
  updatedAt = Date.now(),
): Promise<void> {
  await db
    .prepare('INSERT OR REPLACE INTO user_meta (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)')
    .bind(userId, key, value, updatedAt)
    .run();
}

export async function setNotesUserMetaBatch(
  db: D1Database,
  userId: string,
  entries: Record<string, string>,
  updatedAt = Date.now(),
): Promise<void> {
  const stmts = Object.entries(entries).map(([k, v]) =>
    db
      .prepare('INSERT OR REPLACE INTO user_meta (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)')
      .bind(userId, k, v, updatedAt),
  );
  if (stmts.length > 0) {
    await db.batch(stmts);
  }
}

export async function nextNotesServerHlc(
  db: D1Database,
  userId: string,
  incomingHint?: string,
  nowWall = Date.now(),
  options?: { persist?: boolean },
): Promise<string> {
  const cache = getServerClockCache(db);
  let prevStr = cache.get(userId) ?? null;
  if (!prevStr) {
    prevStr = await getNotesUserMeta(db, userId, 'server_clock_hlc');
  }
  let clock = prevStr ? parseHLC(prevStr) : createHLC('notes-server-1', nowWall, 0);
  if (incomingHint && incomingHint !== '0') {
    try {
      clock = receiveHLC(clock, parseHLC(incomingHint), nowWall);
    } catch {
      clock = tickHLC(clock, nowWall);
    }
  } else {
    clock = tickHLC(clock, nowWall);
  }
  const nextStr = formatHLC(clock);
  cache.set(userId, nextStr);
  if (options?.persist !== false) {
    await setNotesUserMeta(db, userId, 'server_clock_hlc', nextStr, nowWall).catch(() => {});
  }
  return nextStr;
}

async function fetchExistingUpdatedAtByIds(
  db: D1Database,
  table: 'notebooks' | 'sections' | 'pages' | 'templates',
  userId: string,
  ids: string[],
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (ids.length === 0) return map;
  const uniqueIds = Array.from(new Set(ids));
  for (let i = 0; i < uniqueIds.length; i += ID_LOOKUP_CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + ID_LOOKUP_CHUNK_SIZE);
    const placeholders = chunk.map(() => '?').join(', ');
    const res = await db
      .prepare(`SELECT id, updated_at FROM ${table} WHERE user_id = ? AND id IN (${placeholders})`)
      .bind(userId, ...chunk)
      .all<{ id: string; updated_at: string }>();
    for (const r of res.results ?? []) {
      map.set(r.id, r.updated_at);
    }
  }
  return map;
}

async function execNotesBatch(
  db: D1Database,
  statements: D1PreparedStatement[],
): Promise<void> {
  for (let i = 0; i < statements.length; i += BATCH_WRITE_CHUNK_SIZE) {
    await db.batch(statements.slice(i, i + BATCH_WRITE_CHUNK_SIZE));
  }
}

export async function syncNotesWithD1(
  db: D1Database,
  userId: string,
  clientCursorHlc: string,
  incoming: NotesSyncChangeset,
  serverHlcOverride?: string,
): Promise<{
  serverCursor: { hlc: string; wallTime: number };
  changeset: NotesSyncChangeset;
  appliedCounts: { notebooks: number; sections: number; pages: number; templates: number; stats: number };
}> {
  const nowWall = Date.now();
  const incomingNotebooks = incoming.notebooks ?? [];
  const incomingSections = incoming.sections ?? [];
  const incomingPages = incoming.pages ?? [];
  const incomingTemplates = incoming.templates ?? [];
  const incomingStatEntries = Object.entries(incoming.stats ?? {});
  const isInitial =
    !clientCursorHlc || clientCursorHlc === '0' || clientCursorHlc.startsWith('0000000000000');
  const hasIncoming =
    incomingNotebooks.length > 0 ||
    incomingSections.length > 0 ||
    incomingPages.length > 0 ||
    incomingTemplates.length > 0 ||
    incomingStatEntries.length > 0;

  let lastWriteHlc: string | null | undefined;
  if (!isInitial && !hasIncoming && !serverHlcOverride) {
    lastWriteHlc = await getNotesUserMeta(db, userId, 'last_write_hlc');
    if (lastWriteHlc && clientCursorHlc >= lastWriteHlc) {
      return {
        serverCursor: { hlc: lastWriteHlc, wallTime: nowWall },
        changeset: {
          notebooks: [],
          sections: [],
          pages: [],
          templates: [],
          stats: {},
        },
        appliedCounts: {
          notebooks: 0,
          sections: 0,
          pages: 0,
          templates: 0,
          stats: 0,
        },
      };
    }
  }

  const serverHlc =
    serverHlcOverride ??
    (await nextNotesServerHlc(db, userId, clientCursorHlc, nowWall, { persist: false }));
  let appliedNotebooks = 0;
  let appliedSections = 0;
  let appliedPages = 0;
  let appliedTemplates = 0;
  let appliedStats = 0;
  const statements: D1PreparedStatement[] = [];

  // 1. Notebooks (only query existing rows for incoming IDs)
  if (incomingNotebooks.length > 0) {
    const nbMap = await fetchExistingUpdatedAtByIds(
      db,
      'notebooks',
      userId,
      incomingNotebooks.map((n) => n.id),
    );
    for (const item of incomingNotebooks) {
      const prevUpdated = nbMap.get(item.id);
      if (!prevUpdated || item.updatedAt > prevUpdated) {
        statements.push(
          db
            .prepare(
              `INSERT OR REPLACE INTO notebooks (id, user_id, data_json, updated_at, deleted, deleted_at, synced_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(
              item.id,
              userId,
              item.dataJson,
              item.updatedAt,
              item.deleted ? 1 : 0,
              item.deletedAt ?? null,
              serverHlc,
            ),
        );
        appliedNotebooks++;
      }
    }
  }

  // 2. Sections
  if (incomingSections.length > 0) {
    const secMap = await fetchExistingUpdatedAtByIds(
      db,
      'sections',
      userId,
      incomingSections.map((s) => s.id),
    );
    for (const item of incomingSections) {
      const prevUpdated = secMap.get(item.id);
      if (!prevUpdated || item.updatedAt > prevUpdated) {
        statements.push(
          db
            .prepare(
              `INSERT OR REPLACE INTO sections (id, user_id, notebook_id, data_json, updated_at, deleted, deleted_at, synced_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(
              item.id,
              userId,
              item.notebookId ?? '',
              item.dataJson,
              item.updatedAt,
              item.deleted ? 1 : 0,
              item.deletedAt ?? null,
              serverHlc,
            ),
        );
        appliedSections++;
      }
    }
  }

  // 3. Pages
  if (incomingPages.length > 0) {
    const pgMap = await fetchExistingUpdatedAtByIds(
      db,
      'pages',
      userId,
      incomingPages.map((p) => p.id),
    );
    for (const item of incomingPages) {
      const prevUpdated = pgMap.get(item.id);
      if (!prevUpdated || item.updatedAt > prevUpdated) {
        statements.push(
          db
            .prepare(
              `INSERT OR REPLACE INTO pages (id, user_id, section_id, notebook_id, title, ocr_text, data_json, updated_at, deleted, deleted_at, synced_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(
              item.id,
              userId,
              item.sectionId ?? '',
              item.notebookId ?? '',
              item.title ?? 'Untitled',
              item.ocrText ?? '',
              item.dataJson,
              item.updatedAt,
              item.deleted ? 1 : 0,
              item.deletedAt ?? null,
              serverHlc,
            ),
        );
        appliedPages++;
      }
    }
  }

  // 4. Templates
  if (incomingTemplates.length > 0) {
    const tplMap = await fetchExistingUpdatedAtByIds(
      db,
      'templates',
      userId,
      incomingTemplates.map((t) => t.id),
    );
    for (const item of incomingTemplates) {
      const prevUpdated = tplMap.get(item.id);
      if (!prevUpdated || item.updatedAt > prevUpdated) {
        statements.push(
          db
            .prepare(
              `INSERT OR REPLACE INTO templates (id, user_id, data_json, updated_at, deleted, synced_at)
               VALUES (?, ?, ?, ?, ?, ?)`,
            )
            .bind(
              item.id,
              userId,
              item.dataJson,
              item.updatedAt,
              item.deleted ? 1 : 0,
              serverHlc,
            ),
        );
        appliedTemplates++;
      }
    }
  }

  // 5. Stats (max count per day; only query incoming days)
  if (incomingStatEntries.length > 0) {
    const incomingDays = incomingStatEntries.map(([day]) => day);
    const statsMap = new Map<string, { day: string; count: number; updated_at: string }>();
    for (let i = 0; i < incomingDays.length; i += ID_LOOKUP_CHUNK_SIZE) {
      const chunk = incomingDays.slice(i, i + ID_LOOKUP_CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(', ');
      const existingStats = await db
        .prepare(`SELECT day, count, updated_at FROM stats WHERE user_id = ? AND day IN (${placeholders})`)
        .bind(userId, ...chunk)
        .all<{ day: string; count: number; updated_at: string }>();
      for (const r of existingStats.results ?? []) {
        statsMap.set(r.day, r);
      }
    }
    for (const [day, entry] of incomingStatEntries) {
      const prev = statsMap.get(day);
      if (!prev || entry.count > prev.count) {
        const persistedStatHlc =
          entry.updatedAt && entry.updatedAt > serverHlc ? entry.updatedAt : serverHlc;
        statements.push(
          db
            .prepare('INSERT OR REPLACE INTO stats (user_id, day, count, updated_at) VALUES (?, ?, ?, ?)')
            .bind(userId, day, entry.count, persistedStatHlc),
        );
        appliedStats++;
      }
    }
  }

  const totalApplied =
    appliedNotebooks + appliedSections + appliedPages + appliedTemplates + appliedStats;

  if (totalApplied > 0) {
    statements.push(
      db
        .prepare('INSERT OR REPLACE INTO user_meta (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)')
        .bind(userId, 'server_clock_hlc', serverHlc, nowWall),
      db
        .prepare('INSERT OR REPLACE INTO user_meta (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)')
        .bind(userId, 'last_write_hlc', serverHlc, nowWall),
    );
    await execNotesBatch(db, statements);
  }

  // 6. Query delta since clientCursorHlc in parallel (and avoid full stats scan when incremental)
  const queryDelta = async (table: string): Promise<NotesSyncEntity[]> => {
    const sql = isInitial
      ? `SELECT * FROM ${table} WHERE user_id = ?`
      : `SELECT * FROM ${table} WHERE user_id = ? AND synced_at > ?`;
    const stmt = isInitial ? db.prepare(sql).bind(userId) : db.prepare(sql).bind(userId, clientCursorHlc);
    const res = await stmt.all<StoredRow>();
    return (res.results ?? []).map((r) => ({
      id: r.id,
      dataJson: r.data_json,
      updatedAt: r.updated_at,
      deleted: r.deleted === 1,
      deletedAt: r.deleted_at ?? undefined,
      notebookId: r.notebook_id,
      sectionId: r.section_id,
      title: r.title,
      ocrText: r.ocr_text,
    }));
  };

  const queryStatsDelta = async (): Promise<Record<string, { count: number; updatedAt: string }>> => {
    const res = isInitial
      ? await db
          .prepare('SELECT day, count, updated_at FROM stats WHERE user_id = ?')
          .bind(userId)
          .all<{ day: string; count: number; updated_at: string }>()
      : await db
          .prepare('SELECT day, count, updated_at FROM stats WHERE user_id = ? AND updated_at > ?')
          .bind(userId, clientCursorHlc)
          .all<{ day: string; count: number; updated_at: string }>();
    const out: Record<string, { count: number; updatedAt: string }> = {};
    for (const s of res.results ?? []) {
      out[s.day] = { count: s.count, updatedAt: s.updated_at };
    }
    return out;
  };

  const [notebooks, sections, pages, templates, outStats] = await Promise.all([
    queryDelta('notebooks'),
    queryDelta('sections'),
    queryDelta('pages'),
    queryDelta('templates'),
    queryStatsDelta(),
  ]);

  // Seed last_write_hlc once when migrating existing DBs so subsequent unchanged pulls hit the 1-read fast path
  if (totalApplied === 0 && !serverHlcOverride) {
    const existingLastWrite =
      lastWriteHlc !== undefined
        ? lastWriteHlc
        : await getNotesUserMeta(db, userId, 'last_write_hlc');
    if (!existingLastWrite) {
      await setNotesUserMeta(db, userId, 'last_write_hlc', serverHlc, nowWall).catch(() => {});
    }
  }

  return {
    serverCursor: { hlc: serverHlc, wallTime: nowWall },
    changeset: {
      notebooks,
      sections,
      pages,
      templates,
      stats: outStats,
    },
    appliedCounts: {
      notebooks: appliedNotebooks,
      sections: appliedSections,
      pages: appliedPages,
      templates: appliedTemplates,
      stats: appliedStats,
    },
  };
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const sliceSize = 8192;
  for (let i = 0; i < bytes.length; i += sliceSize) {
    const slice = bytes.subarray(i, Math.min(i + sliceSize, bytes.length));
    let chunkStr = '';
    for (let j = 0; j < slice.length; j++) {
      chunkStr += String.fromCharCode(slice[j]);
    }
    binary += chunkStr;
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export async function blobExistsInD1(
  db: D1Database,
  userId: string,
  blobId: string,
): Promise<boolean> {
  const row = await db
    .prepare('SELECT id FROM blobs WHERE user_id = ? AND id = ?')
    .bind(userId, blobId)
    .first<{ id: string }>();
  return Boolean(row?.id);
}

export async function saveBlobInD1(
  db: D1Database,
  userId: string,
  blobId: string,
  name: string,
  mimeType: string,
  bytes: ArrayBuffer,
): Promise<{ chunkCount: number; byteSize: number }> {
  const u8 = new Uint8Array(bytes);
  const byteSize = u8.byteLength;
  const chunkCount = Math.max(1, Math.ceil(byteSize / BLOB_CHUNK_BYTES));
  const now = Date.now();

  await db
    .prepare('DELETE FROM blob_chunks WHERE user_id = ? AND blob_id = ?')
    .bind(userId, blobId)
    .run();

  const stmts = [
    db
      .prepare(
        'INSERT OR REPLACE INTO blobs (id, user_id, name, mime_type, byte_size, chunk_count, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(blobId, userId, name, mimeType, byteSize, chunkCount, now, now),
  ];

  for (let idx = 0; idx < chunkCount; idx++) {
    const start = idx * BLOB_CHUNK_BYTES;
    const end = Math.min(start + BLOB_CHUNK_BYTES, byteSize);
    const b64 = byteSize === 0 ? '' : uint8ToBase64(u8.subarray(start, end));
    stmts.push(
      db
        .prepare(
          'INSERT OR REPLACE INTO blob_chunks (user_id, blob_id, chunk_index, data_b64) VALUES (?, ?, ?, ?)',
        )
        .bind(userId, blobId, idx, b64),
    );
  }

  for (let i = 0; i < stmts.length; i += 20) {
    await db.batch(stmts.slice(i, i + 20));
  }

  return { chunkCount, byteSize };
}

export async function loadBlobFromD1(
  db: D1Database,
  userId: string,
  blobId: string,
): Promise<{ name: string; mimeType: string; bytes: Uint8Array } | null> {
  const meta = await db
    .prepare('SELECT name, mime_type, byte_size, chunk_count FROM blobs WHERE user_id = ? AND id = ?')
    .bind(userId, blobId)
    .first<{ name: string; mime_type: string; byte_size: number; chunk_count: number }>();
  if (!meta) return null;

  const chunksRes = await db
    .prepare('SELECT chunk_index, data_b64 FROM blob_chunks WHERE user_id = ? AND blob_id = ? ORDER BY chunk_index ASC')
    .bind(userId, blobId)
    .all<{ chunk_index: number; data_b64: string }>();

  const chunks = chunksRes.results ?? [];
  if (chunks.length !== meta.chunk_count) return null;

  const out = new Uint8Array(meta.byte_size);
  let offset = 0;
  for (const ch of chunks) {
    if (!ch.data_b64) continue;
    const part = base64ToUint8(ch.data_b64);
    out.set(part, offset);
    offset += part.byteLength;
  }

  return {
    name: meta.name,
    mimeType: meta.mime_type,
    bytes: out,
  };
}
