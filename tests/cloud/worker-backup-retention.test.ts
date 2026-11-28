import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FakeD1Database } from '../../worker/fakeD1';
import { runGoogleDriveBackupForUser, pruneWorkerDriveRetention } from '../../worker/backupRunner';
import { setUserMeta } from '../../worker/d1Store';
import type { WorkerEnv } from '../../worker/types';

describe('Worker Google Drive 7-Day Rolling Retention Loop', () => {
  const DAY_MS = 86_400_000;
  const baseTime = new Date('2026-10-22T12:00:00Z').getTime();

  interface MockDriveFile {
    id: string;
    name: string;
    mimeType: string;
    parents?: string[];
    appProperties?: Record<string, string>;
    createdTime: string;
    content?: string;
  }

  let driveFiles: MockDriveFile[];
  let folderId: string;
  let mockFetch: typeof fetch;
  let nextFileId: number;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(baseTime);
    driveFiles = [];
    folderId = 'worker-drive-folder-456';
    nextFileId = 1;

    driveFiles.push({
      id: folderId,
      name: 'Flashcard Backups',
      mimeType: 'application/vnd.google-apps.folder',
      createdTime: new Date(baseTime - 30 * DAY_MS).toISOString(),
    });

    mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method ?? 'GET';

      // 1. Google OAuth token refresh
      if (urlStr.includes('oauth2.googleapis.com/token')) {
        return new Response(
          JSON.stringify({ access_token: 'fresh-worker-drive-token', expires_in: 3600 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      // 2. Search files / folder: GET /drive/v3/files?q=...
      if (urlStr.includes('/drive/v3/files') && method === 'GET') {
        const url = new URL(urlStr);
        const q = url.searchParams.get('q') ?? '';

        if (q.includes("mimeType = 'application/vnd.google-apps.folder'")) {
          const folders = driveFiles.filter((f) => f.mimeType === 'application/vnd.google-apps.folder');
          return new Response(JSON.stringify({ files: folders }), { status: 200 });
        }

        const files = driveFiles
          .filter((f) => f.parents?.includes(folderId))
          .sort((a, b) => new Date(b.createdTime).getTime() - new Date(a.createdTime).getTime());

        return new Response(JSON.stringify({ files }), { status: 200 });
      }

      // 3. Multipart Upload: POST /upload/drive/v3/files?uploadType=multipart
      if (urlStr.includes('/upload/drive/v3/files') && method === 'POST') {
        const bodyStr = String(init?.body ?? '');
        const metadataMatch = bodyStr.match(/\{[\s\S]*?\}(?=\r\n--)/);
        const metadata = metadataMatch ? JSON.parse(metadataMatch[0]) : {};

        const fileId = `worker-file-${nextFileId++}`;
        const newFile: MockDriveFile = {
          id: fileId,
          name: metadata.name,
          mimeType: metadata.mimeType,
          parents: metadata.parents,
          appProperties: metadata.appProperties,
          createdTime: new Date(baseTime).toISOString(),
          content: bodyStr,
        };
        driveFiles.push(newFile);
        return new Response(JSON.stringify({ id: fileId }), { status: 200 });
      }

      // 4. Delete file: DELETE /drive/v3/files/{id}
      if (urlStr.includes('/drive/v3/files/') && method === 'DELETE') {
        const parts = urlStr.split('/');
        const idToDelete = parts[parts.length - 1].split('?')[0];
        const idx = driveFiles.findIndex((f) => f.id === idToDelete);
        if (idx >= 0) {
          driveFiles.splice(idx, 1);
        }
        return new Response(null, { status: 204 });
      }

      return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
    }) as any;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function createPopulatedEnv(): Promise<{ env: WorkerEnv; userId: string }> {
    const db = new FakeD1Database();
    const env: WorkerEnv = {
      DB: db,
      STUDENT_EMAIL: 'student@example.com',
      APP_MASTER_KEY: 'master-key',
      GOOGLE_CLIENT_ID: 'google-client-id',
      GOOGLE_CLIENT_SECRET: 'google-client-secret',
    };

    const userId = 'user-1';

    // Store user refresh token
    await setUserMeta(db, userId, 'google_refresh_token', 'mock-refresh-token');

    // Store sample deck and card
    await db.prepare('INSERT INTO decks (id, user_id, name, created_at, updated_at, deleted) VALUES (?, ?, ?, ?, ?, ?)')
      .bind('deck-1', userId, 'Fixed Assets', baseTime, baseTime, 0)
      .run();

    await db.prepare('INSERT INTO cards (id, deck_id, user_id, front, back, reps, interval, ease_factor, state, lapses, starred, hidden, created_at, updated_at, deleted) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind('card-1', 'deck-1', userId, 'IFRS 16', 'Leases', 1, 1, 2.5, 'learning', 0, 0, 0, baseTime, baseTime, 0)
      .run();

    return { env, userId };
  }

  it('runs Google Drive backup and rotates Day 1 backup when Day 11 backup is completed', async () => {
    const { env, userId } = await createPopulatedEnv();

    // Seed Days 1 to 10
    for (let day = 1; day <= 10; day++) {
      const snapTime = baseTime - (11 - day) * DAY_MS;
      const snapId = `snap-worker-day-${day}`;
      const jsonFileId = `json-worker-day-${day}`;
      const csvFileId = `csv-worker-day-${day}`;

      driveFiles.push({
        id: jsonFileId,
        name: `snap_day_${day}.json`,
        mimeType: 'application/json',
        parents: [folderId],
        appProperties: { snapshotId: snapId, createdAt: String(snapTime) },
        createdTime: new Date(snapTime).toISOString(),
      });
      driveFiles.push({
        id: csvFileId,
        name: `Fixed_Assets_day_${day}.csv`,
        mimeType: 'text/csv',
        parents: [folderId],
        appProperties: { snapshotId: snapId, deckId: 'deck-1' },
        createdTime: new Date(snapTime).toISOString(),
      });
    }

    // Run Day 11 backup
    const result = await runGoogleDriveBackupForUser(env, userId, mockFetch);
    expect(result.success).toBe(true);

    // Exactly 10 daily JSON files remain: Day 2 to Day 11
    const jsonFiles = driveFiles.filter((f) => f.mimeType === 'application/json');
    expect(jsonFiles).toHaveLength(10);

    const jsonSnapshotIds = jsonFiles.map((f) => f.appProperties?.snapshotId);
    expect(jsonSnapshotIds).not.toContain('snap-worker-day-1');
    expect(jsonSnapshotIds).toEqual(expect.arrayContaining([
      'snap-worker-day-2', 'snap-worker-day-3', 'snap-worker-day-4',
      'snap-worker-day-5', 'snap-worker-day-6', 'snap-worker-day-7',
      'snap-worker-day-8', 'snap-worker-day-9', 'snap-worker-day-10',
    ]));

    // Day 1 CSV was pruned
    const csvFiles = driveFiles.filter((f) => f.mimeType === 'text/csv');
    expect(csvFiles).toHaveLength(10);
    const csvSnapshotIds = csvFiles.map((f) => f.appProperties?.snapshotId);
    expect(csvSnapshotIds).not.toContain('snap-worker-day-1');
  });
});
