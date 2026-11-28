/**
 * worker/backupRunner.ts
 *
 * Implements Google Drive automated backup pipelines for Cloudflare Workers:
 * 1. Exchanges stored refresh token in D1 for fresh ephemeral Google Drive access tokens.
 * 2. Assembles canonical JSON snapshot + per-deck Question,Answer CSV files.
 * 3. Dispatches multipart uploads directly to the user's "Flashcard Backups" folder.
 * 4. Prunes backups beyond 7 days to maintain a rolling 7-day backup loop.
 */

import { buildSnapshot, serializeSnapshot, verifySnapshot } from '../src/lib/backup/snapshot';
import { pruneDriveBackupFolder } from '../src/lib/backup/driveApi';
import { srsToday } from '../src/lib/date';
import { exportToCsv } from '../src/lib/import';
import type { WorkerEnv } from './types';
import { getUserMeta, setUserMetaBatch } from './d1Store';

const DRIVE_FOLDER_NAME = 'Flashcard Backups';
const DRIVE_API_ROOT = 'https://www.googleapis.com';

export interface DriveTokenResult {
  accessToken: string;
  expiresIn: number;
}

/**
 * Obtains a fresh 1-hour Google Drive access token using the stored refresh token.
 */
export async function getFreshDriveAccessToken(
  env: WorkerEnv,
  userId: string,
  fetchFn: typeof fetch = fetch,
): Promise<DriveTokenResult | null> {
  const refreshToken = await getUserMeta(env.DB, userId, 'google_refresh_token');
  if (!refreshToken) return null;

  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    return null;
  }

  const tokenRes = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });

  if (!tokenRes.ok) {
    return null;
  }

  const data = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) return null;

  return {
    accessToken: data.access_token,
    expiresIn: data.expires_in ?? 3600,
  };
}

/**
 * Finds or creates the "Flashcard Backups" folder in Google Drive.
 */
async function getOrCreateDriveFolder(
  accessToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<string> {
  const searchUrl = `${DRIVE_API_ROOT}/drive/v3/files?q=${encodeURIComponent(
    `name = '${DRIVE_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
  )}&fields=files(id,name)`;

  const searchRes = await fetchFn(searchUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (searchRes.ok) {
    const data = (await searchRes.json()) as { files?: Array<{ id: string; name: string }> };
    if (data.files && data.files.length > 0) {
      return data.files[0].id;
    }
  }

  // Create folder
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
    throw new Error(`Failed to create Google Drive folder: ${createRes.statusText}`);
  }

  const created = (await createRes.json()) as { id: string };
  return created.id;
}

/**
 * Uploads a file to Google Drive using multipart upload.
 */
async function uploadToDrive(
  accessToken: string,
  folderId: string,
  fileName: string,
  mimeType: string,
  content: string,
  fetchFn: typeof fetch = fetch,
  appProperties?: Record<string, string>,
): Promise<string> {
  const boundary = `-------RecallBoundary${Date.now()}`;
  const metadata = JSON.stringify({
    name: fileName,
    mimeType,
    parents: [folderId],
    appProperties: appProperties ?? {},
  });

  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mimeType}; charset=UTF-8\r\n\r\n` +
    `${content}\r\n` +
    `--${boundary}--`;

  const res = await fetchFn(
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

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to upload ${fileName} to Drive: ${res.status} ${errText}`);
  }

  const json = (await res.json()) as { id: string };
  return json.id;
}

/**
 * Applies the 10-day rolling retention policy to Google Drive backups:
 * retains the 10 most recent daily backups, deleting older snapshots, their
 * associated deck CSVs, and orphaned CSVs (paginating across all files).
 */
export async function pruneWorkerDriveRetention(
  accessToken: string,
  folderId: string,
  now: number,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  try {
    await pruneDriveBackupFolder(fetchFn, DRIVE_API_ROOT, accessToken, folderId, { now });
  } catch {
    // Non-fatal: pruning failure must never fail the completed backup write
  }
}

/**
 * Runs a complete Google Drive backup for a given user from their D1 records.
 */
export async function runGoogleDriveBackupForUser(
  env: WorkerEnv,
  userId: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ success: boolean; snapshotId?: string; error?: string }> {
  try {
    const tokenInfo = await getFreshDriveAccessToken(env, userId, fetchFn);
    if (!tokenInfo) {
      return { success: false, error: 'No valid Google Drive refresh token' };
    }

    // Read full active user records from D1
    const foldersRes = await env.DB.prepare(
      'SELECT id, name, description, color, settings_json, created_at, updated_at, deleted FROM folders WHERE user_id = ? AND deleted = 0',
    )
      .bind(userId)
      .all<any>();

    const decksRes = await env.DB.prepare(
      'SELECT id, folder_id, name, description, settings_json, created_at, updated_at, deleted FROM decks WHERE user_id = ? AND deleted = 0',
    )
      .bind(userId)
      .all<any>();

    const cardsRes = await env.DB.prepare(
      'SELECT id, deck_id, front, back, tags_json, reps, interval, ease_factor, due_date, state, lapses, starred, hidden, created_at, updated_at, deleted FROM cards WHERE user_id = ? AND deleted = 0',
    )
      .bind(userId)
      .all<any>();

    const folders = (foldersRes.results || []).map((f) => ({
      id: f.id,
      name: f.name,
      description: f.description ?? undefined,
      color: f.color ?? undefined,
      settings: f.settings_json ? JSON.parse(f.settings_json) : {},
      createdAt: f.created_at,
      updatedAt: f.updated_at,
    }));

    const cards = (cardsRes.results || []).map((c) => ({
      id: c.id,
      deckId: c.deck_id,
      front: c.front,
      back: c.back,
      tags: c.tags_json ? JSON.parse(c.tags_json) : [],
      reps: c.reps,
      interval: c.interval,
      easeFactor: c.ease_factor,
      dueDate: c.due_date,
      state: c.state,
      lapses: c.lapses,
      starred: Boolean(c.starred),
      hidden: Boolean(c.hidden),
      createdAt: Number(c.created_at) || Date.now(),
      updatedAt: c.updated_at,
    }));

    const decks = (decksRes.results || []).map((d) => {
      const deckCards = cards.filter((c) => c.deckId === d.id);
      return {
        id: d.id,
        folderId: d.folder_id ?? undefined,
        name: d.name,
        description: d.description ?? undefined,
        cards: deckCards,
        matchScores: [],
        settings: d.settings_json ? JSON.parse(d.settings_json) : { newPerDay: 20, reviewsPerDay: 50 },
        createdAt: Number(d.created_at) || Date.now(),
        updatedAt: d.updated_at,
      };
    });

    const foldersWithDecks = folders.map((f) => ({
      ...f,
      deckIds: decks.filter((d) => d.folderId === f.id).map((d) => d.id),
    }));

    const appData = {
      version: 1,
      decks,
      folders: foldersWithDecks,
      cards,
      stats: { days: {} },
      settings: {},
    };

    const snapshot = buildSnapshot(appData as any);
    if (!verifySnapshot(snapshot)) {
      return { success: false, error: 'Snapshot integrity validation failed' };
    }

    const folderId = await getOrCreateDriveFolder(tokenInfo.accessToken, fetchFn);
    const dateStr = new Date(snapshot.createdAt).toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const snapFileName = `recall-backup-${dateStr}.json`;

    // Upload canonical JSON snapshot
    const fileId = await uploadToDrive(
      tokenInfo.accessToken,
      folderId,
      snapFileName,
      'application/json',
      serializeSnapshot(snapshot),
      fetchFn,
      {
        snapshotId: snapshot.id,
        checksum: snapshot.checksum,
        deckCount: String(decks.length),
        cardCount: String(cards.length),
        createdAt: String(snapshot.createdAt),
      },
    );

    // Upload CSV for each deck
    for (const deck of decks) {
      if (deck.cards.length > 0) {
        const csvContent = exportToCsv(deck.cards as any);
        const safeName = deck.name.replace(/[/\\?%*:|"<>]/g, '_');
        await uploadToDrive(
          tokenInfo.accessToken,
          folderId,
          `${safeName}_${dateStr}.csv`,
          'text/csv',
          csvContent,
          fetchFn,
          {
            deckId: deck.id,
            snapshotId: snapshot.id,
          },
        ).catch(() => {});
      }
    }

    // 10-day rolling retention pruning:
    // Retains the 10 most recent daily backups, deleting older days in a rolling loop.
    await pruneWorkerDriveRetention(
      tokenInfo.accessToken,
      folderId,
      snapshot.createdAt,
      fetchFn,
    );

    await setUserMetaBatch(
      env.DB,
      userId,
      {
        last_drive_backup_day: srsToday(snapshot.createdAt),
        last_drive_backup_at: String(snapshot.createdAt),
      },
      snapshot.createdAt,
    ).catch(() => {});

    return { success: true, snapshotId: fileId };
  } catch (err: unknown) {
    return { success: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Runs a Google Drive backup for `userId` only if today's study-day backup
 * has not yet been written (and the user has a stored refresh token).
 */
export async function maybeRunDailyDriveBackupForUser(
  env: WorkerEnv,
  userId: string,
  fetchFn: typeof fetch = fetch,
  preloadedMeta?: Map<string, string>,
): Promise<void> {
  try {
    if (preloadedMeta && !preloadedMeta.has('google_refresh_token')) return;
    const today = srsToday();
    const lastDay = preloadedMeta
      ? (preloadedMeta.get('last_drive_backup_day') ?? null)
      : await getUserMeta(env.DB, userId, 'last_drive_backup_day');
    if (lastDay === today) return;
    await runGoogleDriveBackupForUser(env, userId, fetchFn);
  } catch {
    // Non-fatal background hook
  }
}

/**
 * Runs scheduled daily Google Drive backups across all registered users with refresh tokens.
 */
export async function runScheduledGoogleDriveBackups(
  env: WorkerEnv,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  const usersRes = await env.DB.prepare(
    "SELECT DISTINCT user_id FROM user_meta WHERE key = 'google_refresh_token'",
  ).all<{ user_id: string }>();

  if (!usersRes.results) return;

  for (const row of usersRes.results) {
    await runGoogleDriveBackupForUser(env, row.user_id, fetchFn).catch(() => {});
  }
}
