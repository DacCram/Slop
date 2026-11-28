import { pruneDriveBackupFolder } from '../src/lib/backup/driveApi';
import { srsToday } from '../src/lib/date';
import { buildNotesBackupSnapshot, verifyNotesBackupSnapshot } from '../src/notes/backup/snapshot';
import type {
  CustomPageTemplate,
  NoteNotebook,
  NotePage,
  NoteSection,
  NotesDatabaseState,
} from '../src/notes/data/types';
import { getNotesUserMeta, setNotesUserMetaBatch } from './d1Store';
import type { D1Database, NotesWorkerEnv } from './types';

const DRIVE_FOLDER_NAME = 'Slopnotes Backups';
const DRIVE_API_ROOT = 'https://www.googleapis.com';
const lastDriveBackupDayByDb = new WeakMap<D1Database, Map<string, string>>();

function getDriveDayCache(db: D1Database): Map<string, string> {
  let map = lastDriveBackupDayByDb.get(db);
  if (!map) {
    map = new Map<string, string>();
    lastDriveBackupDayByDb.set(db, map);
  }
  return map;
}

async function refreshAccessTokenFromDb(
  db: D1Database,
  userId: string,
  clientId: string | undefined,
  clientSecret: string | undefined,
  fetchFn: typeof fetch = fetch,
): Promise<{ accessToken: string; expiresIn: number } | null> {
  if (!clientId || !clientSecret) return null;
  const refreshToken = await getNotesUserMeta(db, userId, 'google_refresh_token');
  if (!refreshToken) return null;

  const res = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) return null;
  return { accessToken: data.access_token, expiresIn: data.expires_in ?? 3600 };
}

export async function getFreshNotesDriveToken(
  env: NotesWorkerEnv,
  userId: string,
  fetchFn: typeof fetch = fetch,
  authHeader?: string,
): Promise<{ accessToken: string; expiresIn: number } | null> {
  if (env.DB && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    const localToken = await refreshAccessTokenFromDb(
      env.DB,
      userId,
      env.GOOGLE_CLIENT_ID,
      env.GOOGLE_CLIENT_SECRET,
      fetchFn,
    );
    if (localToken) return localToken;
  }

  if (env.AUTH_WORKER && authHeader) {
    try {
      const res = await env.AUTH_WORKER.fetch('https://recall.internal/api/auth/drive-token', {
        headers: { Authorization: authHeader },
      });
      if (res.ok) {
        const data = (await res.json()) as { accessToken?: string; expiresIn?: number };
        if (data.accessToken) {
          return { accessToken: data.accessToken, expiresIn: data.expiresIn ?? 3600 };
        }
      }
    } catch {
      // ignore service binding failure
    }
  }

  return null;
}

async function getOrCreateNotesDriveFolder(
  accessToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<string> {
  const searchRes = await fetchFn(
    `${DRIVE_API_ROOT}/drive/v3/files?q=${encodeURIComponent(
      `name = '${DRIVE_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
    )}&fields=files(id)`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (searchRes.ok) {
    const sJson = (await searchRes.json()) as { files?: Array<{ id: string }> };
    if (sJson.files?.[0]?.id) return sJson.files[0].id;
  }

  const createRes = await fetchFn(`${DRIVE_API_ROOT}/drive/v3/files`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: DRIVE_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (!createRes.ok) {
    throw new Error(`Failed to create Drive folder (${createRes.status})`);
  }
  return ((await createRes.json()) as { id: string }).id;
}

export async function runNotesDriveBackupWithAccessToken(
  notesDb: D1Database,
  userId: string,
  accessToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ success: boolean; fileId?: string; createdAt?: number; error?: string }> {
  try {
    const [nb, sec, pg, tpl, st] = await Promise.all([
      notesDb.prepare('SELECT data_json FROM notebooks WHERE user_id = ? AND deleted = 0').bind(userId).all<{ data_json: string }>(),
      notesDb.prepare('SELECT data_json FROM sections WHERE user_id = ? AND deleted = 0').bind(userId).all<{ data_json: string }>(),
      notesDb.prepare('SELECT data_json FROM pages WHERE user_id = ? AND deleted = 0').bind(userId).all<{ data_json: string }>(),
      notesDb.prepare('SELECT data_json FROM templates WHERE user_id = ? AND deleted = 0').bind(userId).all<{ data_json: string }>(),
      notesDb.prepare('SELECT day, count FROM stats WHERE user_id = ?').bind(userId).all<{ day: string; count: number }>(),
    ]);

    const state: NotesDatabaseState = {
      notebooks: (nb.results ?? []).map((r) => JSON.parse(r.data_json) as NoteNotebook),
      sections: (sec.results ?? []).map((r) => JSON.parse(r.data_json) as NoteSection),
      pages: (pg.results ?? []).map((r) => JSON.parse(r.data_json) as NotePage),
      templates: (tpl.results ?? []).map((r) => JSON.parse(r.data_json) as CustomPageTemplate),
      stats: Object.fromEntries((st.results ?? []).map((s) => [s.day, s.count])),
    };

    const snapshot = buildNotesBackupSnapshot(state);
    if (!verifyNotesBackupSnapshot(snapshot)) {
      return { success: false, error: 'Snapshot checksum verification failed' };
    }

    const folderId = await getOrCreateNotesDriveFolder(accessToken, fetchFn);
    const boundary = `-------SlopnotesBoundary${Date.now()}`;
    const dateStr = new Date(snapshot.createdAt).toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const fileName = `slopnotes-backup-${dateStr}.json`;
    const metadata = JSON.stringify({
      name: fileName,
      mimeType: 'application/json',
      parents: [folderId],
      appProperties: {
        app: 'slopnotes',
        snapshotId: snapshot.id,
        checksum: snapshot.checksum,
        notebookCount: String(snapshot.notebookCount),
        pageCount: String(snapshot.pageCount),
        createdAt: String(snapshot.createdAt),
      },
    });
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(snapshot)}\r\n--${boundary}--`;

    const upRes = await fetchFn(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      },
    );
    if (!upRes.ok) {
      return { success: false, error: `Drive upload failed (${upRes.status})` };
    }
    const upJson = (await upRes.json()) as { id: string };

    // 10-day rolling retention pruning (non-fatal)
    await pruneDriveBackupFolder(fetchFn, DRIVE_API_ROOT, accessToken, folderId, {
      now: snapshot.createdAt,
    }).catch(() => 0);

    const backupDay = srsToday(snapshot.createdAt);
    await setNotesUserMetaBatch(
      notesDb,
      userId,
      {
        last_drive_backup_day: backupDay,
        last_drive_backup_at: String(snapshot.createdAt),
      },
      snapshot.createdAt,
    ).catch(() => {});
    getDriveDayCache(notesDb).set(userId, backupDay);

    return { success: true, fileId: upJson.id, createdAt: snapshot.createdAt };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function runNotesDriveBackupForUser(
  env: NotesWorkerEnv,
  userId: string,
  fetchFn: typeof fetch = fetch,
  authHeader?: string,
): Promise<{ success: boolean; fileId?: string; createdAt?: number; error?: string }> {
  if (!env.DB) return { success: false, error: 'Database unavailable' };
  const token = await getFreshNotesDriveToken(env, userId, fetchFn, authHeader);
  if (!token) return { success: false, error: 'No Google Drive refresh token' };
  return runNotesDriveBackupWithAccessToken(env.DB, userId, token.accessToken, fetchFn);
}

export async function maybeRunDailyNotesDriveBackupForUser(
  env: NotesWorkerEnv,
  userId: string,
  fetchFn: typeof fetch = fetch,
  authHeader?: string,
): Promise<void> {
  if (!env.DB) return;
  try {
    const today = srsToday();
    const dayCache = getDriveDayCache(env.DB);
    if (dayCache.get(userId) === today) return;
    const lastDay = await getNotesUserMeta(env.DB, userId, 'last_drive_backup_day');
    if (lastDay === today) {
      dayCache.set(userId, today);
      return;
    }
    await runNotesDriveBackupForUser(env, userId, fetchFn, authHeader);
  } catch {
    // Non-fatal background hook
  }
}

export async function runScheduledNotesDriveBackups(
  env: NotesWorkerEnv,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  if (!env.DB) return;
  const res = await env.DB.prepare(
    "SELECT DISTINCT user_id FROM user_meta WHERE key = 'google_refresh_token'",
  ).all<{ user_id: string }>();
  for (const row of res.results ?? []) {
    await runNotesDriveBackupForUser(env, row.user_id, fetchFn).catch(() => {});
  }
}

export async function runScheduledNotesDriveBackupsWithTokenSource(
  notesDb: D1Database,
  tokenDb: D1Database,
  oauth: { clientId?: string; clientSecret?: string },
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  if (!oauth.clientId || !oauth.clientSecret) return;
  const res = await tokenDb
    .prepare("SELECT DISTINCT user_id FROM user_meta WHERE key = 'google_refresh_token'")
    .all<{ user_id: string }>();
  for (const row of res.results ?? []) {
    const [nbRow, pgRow] = await Promise.all([
      notesDb
        .prepare('SELECT id FROM notebooks WHERE user_id = ? AND deleted = 0 LIMIT 1')
        .bind(row.user_id)
        .first<{ id: string }>(),
      notesDb
        .prepare('SELECT id FROM pages WHERE user_id = ? AND deleted = 0 LIMIT 1')
        .bind(row.user_id)
        .first<{ id: string }>(),
    ]);
    if (!nbRow && !pgRow) continue;
    const token = await refreshAccessTokenFromDb(
      tokenDb,
      row.user_id,
      oauth.clientId,
      oauth.clientSecret,
      fetchFn,
    );
    if (!token) continue;
    await runNotesDriveBackupWithAccessToken(notesDb, row.user_id, token.accessToken, fetchFn).catch(
      () => {},
    );
  }
}
