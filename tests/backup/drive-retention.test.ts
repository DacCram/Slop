import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DriveBackupDestination } from '../../src/lib/backup/destinations/driveDestination';
import { buildSnapshot } from '../../src/lib/backup/snapshot';
import type { BackupPayload, DeckCsvExportItem } from '../../src/lib/backup/types';

describe('Google Drive 7-Day Rolling Retention Loop (DriveBackupDestination)', () => {
  const DAY_MS = 86_400_000;
  const baseTime = new Date('2026-10-22T12:00:00Z').getTime();

  // In-memory fake Google Drive file store for mock fetch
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
    driveFiles = [];
    folderId = 'folder-flashcard-backups-123';
    nextFileId = 1;

    // Seed "Flashcard Backups" folder
    driveFiles.push({
      id: folderId,
      name: 'Flashcard Backups',
      mimeType: 'application/vnd.google-apps.folder',
      createdTime: new Date(baseTime - 30 * DAY_MS).toISOString(),
    });

    mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method ?? 'GET';

      // 1. Search files / folder: GET /drive/v3/files?q=...
      if (urlStr.includes('/drive/v3/files') && method === 'GET') {
        const url = new URL(urlStr);
        const q = url.searchParams.get('q') ?? '';

        // If searching for folder
        if (q.includes("mimeType = 'application/vnd.google-apps.folder'")) {
          const folders = driveFiles.filter((f) => f.mimeType === 'application/vnd.google-apps.folder');
          return new Response(JSON.stringify({ files: folders }), { status: 200 });
        }

        // Return non-folder files in parents
        const files = driveFiles
          .filter((f) => f.parents?.includes(folderId))
          .sort((a, b) => new Date(b.createdTime).getTime() - new Date(a.createdTime).getTime());

        return new Response(JSON.stringify({ files }), { status: 200 });
      }

      // 2. Multipart Upload: POST /upload/drive/v3/files?uploadType=multipart
      if (urlStr.includes('/upload/drive/v3/files') && method === 'POST') {
        const bodyStr = String(init?.body ?? '');
        // Extract JSON metadata from multipart body
        const metadataMatch = bodyStr.match(/\{[\s\S]*?\}(?=\r\n--)/);
        const metadata = metadataMatch ? JSON.parse(metadataMatch[0]) : {};

        const fileId = `drive-file-${nextFileId++}`;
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

      // 3. Delete file: DELETE /drive/v3/files/{id}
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

  function makePayload(createdAt: number, snapshotId: string): BackupPayload {
    const snapshot = buildSnapshot(
      {
        version: 1,
        folders: [],
        decks: [{
          id: 'deck-acc-1',
          name: 'Accounting Principles',
          cards: [],
          matchScores: [],
          createdAt,
          updatedAt: createdAt,
          daily: { date: '2026-10-22', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
        }],
        stats: { days: {} },
        settings: {},
      },
      { createdAt, id: snapshotId }
    );

    const deckCsvs: DeckCsvExportItem[] = [
      {
        deckId: 'deck-acc-1',
        deckName: 'Accounting Principles',
        filename: 'Accounting_Principles.csv',
        csv: 'Question,Answer\r\nAsset,Resource\r\n',
      },
    ];

    return { snapshot, deckCsvs };
  }

  it('keeps all 7 daily backups across 7 consecutive days', async () => {
    const destination = new DriveBackupDestination({
      getAccessToken: () => 'valid-mock-token',
      fetchFn: mockFetch,
    });

    // Seed 6 prior days (Day 1 to Day 6)
    for (let day = 1; day <= 6; day++) {
      const snapTime = baseTime - (7 - day) * DAY_MS;
      const snapId = `snap-day-${day}`;
      const jsonFileId = `json-day-${day}`;
      const csvFileId = `csv-day-${day}`;

      driveFiles.push({
        id: jsonFileId,
        name: `recall-backup-${new Date(snapTime).toISOString()}.json`,
        mimeType: 'application/json',
        parents: [folderId],
        appProperties: { snapshotId: snapId, createdAt: String(snapTime) },
        createdTime: new Date(snapTime).toISOString(),
      });
      driveFiles.push({
        id: csvFileId,
        name: `Accounting_Principles.csv`,
        mimeType: 'text/csv',
        parents: [folderId],
        appProperties: { snapshotId: snapId, deckId: 'deck-acc-1' },
        createdTime: new Date(snapTime).toISOString(),
      });
    }

    // Now write Day 7 backup
    const day7Time = baseTime - 0 * DAY_MS;
    const payload = makePayload(day7Time, 'snap-day-7');
    const result = await destination.writeBackup(payload);

    expect(result.success).toBe(true);

    // All 7 JSON files must be present (Day 1 through Day 7)
    const jsonFiles = driveFiles.filter((f) => f.mimeType === 'application/json');
    expect(jsonFiles).toHaveLength(7);
    const jsonSnapshotIds = jsonFiles.map((f) => f.appProperties?.snapshotId);
    expect(jsonSnapshotIds).toEqual(expect.arrayContaining([
      'snap-day-1', 'snap-day-2', 'snap-day-3', 'snap-day-4', 'snap-day-5', 'snap-day-6', 'snap-day-7',
    ]));

    // All 7 CSV files must also be present
    const csvFiles = driveFiles.filter((f) => f.mimeType === 'text/csv');
    expect(csvFiles).toHaveLength(7);
  });

  it('prunes Day 1 backup (JSON and CSV) when Day 8 backup is made, maintaining 7 days', async () => {
    const destination = new DriveBackupDestination({
      getAccessToken: () => 'valid-mock-token',
      fetchFn: mockFetch,
    });

    // Seed 7 prior days (Day 1 through Day 7)
    for (let day = 1; day <= 7; day++) {
      const snapTime = baseTime - (8 - day) * DAY_MS;
      const snapId = `snap-day-${day}`;
      const jsonFileId = `json-day-${day}`;
      const csvFileId = `csv-day-${day}`;

      driveFiles.push({
        id: jsonFileId,
        name: `recall-backup-${new Date(snapTime).toISOString()}.json`,
        mimeType: 'application/json',
        parents: [folderId],
        appProperties: { snapshotId: snapId, createdAt: String(snapTime) },
        createdTime: new Date(snapTime).toISOString(),
      });
      driveFiles.push({
        id: csvFileId,
        name: `Accounting_Principles.csv`,
        mimeType: 'text/csv',
        parents: [folderId],
        appProperties: { snapshotId: snapId, deckId: 'deck-acc-1' },
        createdTime: new Date(snapTime).toISOString(),
      });
    }

    // Write Day 8 backup (today)
    const day8Time = baseTime;
    const payload = makePayload(day8Time, 'snap-day-8');
    const result = await destination.writeBackup(payload);

    expect(result.success).toBe(true);

    // Exactly 7 JSON files remain: Day 2 through Day 8
    const jsonFiles = driveFiles.filter((f) => f.mimeType === 'application/json');
    expect(jsonFiles).toHaveLength(7);

    const jsonSnapshotIds = jsonFiles.map((f) => f.appProperties?.snapshotId);
    expect(jsonSnapshotIds).not.toContain('snap-day-1');
    expect(jsonSnapshotIds).toEqual(expect.arrayContaining([
      'snap-day-2', 'snap-day-3', 'snap-day-4', 'snap-day-5', 'snap-day-6', 'snap-day-7', 'snap-day-8',
    ]));

    // Day 1 CSV must also be deleted!
    const csvFiles = driveFiles.filter((f) => f.mimeType === 'text/csv');
    expect(csvFiles).toHaveLength(7);
    const csvSnapshotIds = csvFiles.map((f) => f.appProperties?.snapshotId);
    expect(csvSnapshotIds).not.toContain('snap-day-1');
  });

  it('continues the rolling loop on Day 9, replacing Day 2 backup', async () => {
    const destination = new DriveBackupDestination({
      getAccessToken: () => 'valid-mock-token',
      fetchFn: mockFetch,
    });

    // Seed Day 2 through Day 8 (7 days)
    for (let day = 2; day <= 8; day++) {
      const snapTime = baseTime - (8 - day) * DAY_MS;
      const snapId = `snap-day-${day}`;
      const jsonFileId = `json-day-${day}`;
      const csvFileId = `csv-day-${day}`;

      driveFiles.push({
        id: jsonFileId,
        name: `recall-backup-${new Date(snapTime).toISOString()}.json`,
        mimeType: 'application/json',
        parents: [folderId],
        appProperties: { snapshotId: snapId, createdAt: String(snapTime) },
        createdTime: new Date(snapTime).toISOString(),
      });
      driveFiles.push({
        id: csvFileId,
        name: `Accounting_Principles.csv`,
        mimeType: 'text/csv',
        parents: [folderId],
        appProperties: { snapshotId: snapId, deckId: 'deck-acc-1' },
        createdTime: new Date(snapTime).toISOString(),
      });
    }

    // Write Day 9 backup
    const day9Time = baseTime + 1 * DAY_MS;
    const payload = makePayload(day9Time, 'snap-day-9');
    const result = await destination.writeBackup(payload);

    expect(result.success).toBe(true);

    const jsonFiles = driveFiles.filter((f) => f.mimeType === 'application/json');
    expect(jsonFiles).toHaveLength(7);
    const jsonSnapshotIds = jsonFiles.map((f) => f.appProperties?.snapshotId);

    // Day 2 is replaced/pruned, Day 3 to Day 9 remain
    expect(jsonSnapshotIds).not.toContain('snap-day-2');
    expect(jsonSnapshotIds).toEqual(expect.arrayContaining([
      'snap-day-3', 'snap-day-4', 'snap-day-5', 'snap-day-6', 'snap-day-7', 'snap-day-8', 'snap-day-9',
    ]));

    // Day 2 CSV is pruned
    const csvFiles = driveFiles.filter((f) => f.mimeType === 'text/csv');
    expect(csvFiles).toHaveLength(7);
    const csvSnapshotIds = csvFiles.map((f) => f.appProperties?.snapshotId);
    expect(csvSnapshotIds).not.toContain('snap-day-2');
  });

  it('replaces earlier intra-day backup when another backup is made on the same day', async () => {
    const destination = new DriveBackupDestination({
      getAccessToken: () => 'valid-mock-token',
      fetchFn: mockFetch,
    });

    // Morning backup on Day 8
    const morningTime = new Date('2026-10-22T09:00:00Z').getTime();
    const morningPayload = makePayload(morningTime, 'snap-day-8-morning');
    const res1 = await destination.writeBackup(morningPayload);
    expect(res1.success).toBe(true);

    expect(driveFiles.filter((f) => f.mimeType === 'application/json')).toHaveLength(1);

    // Afternoon backup on Day 8
    const afternoonTime = new Date('2026-10-22T16:00:00Z').getTime();
    const afternoonPayload = makePayload(afternoonTime, 'snap-day-8-afternoon');
    const res2 = await destination.writeBackup(afternoonPayload);
    expect(res2.success).toBe(true);

    // Morning backup was replaced by afternoon backup
    const jsonFiles = driveFiles.filter((f) => f.mimeType === 'application/json');
    expect(jsonFiles).toHaveLength(1);
    expect(jsonFiles[0].appProperties?.snapshotId).toBe('snap-day-8-afternoon');

    const csvFiles = driveFiles.filter((f) => f.mimeType === 'text/csv');
    expect(csvFiles).toHaveLength(1);
    expect(csvFiles[0].appProperties?.snapshotId).toBe('snap-day-8-afternoon');
  });

  it('deleteBackup explicitly deletes the JSON file and all accompanying CSV files', async () => {
    const destination = new DriveBackupDestination({
      getAccessToken: () => 'valid-mock-token',
      fetchFn: mockFetch,
    });

    const payload = makePayload(baseTime, 'snap-target');
    await destination.writeBackup(payload);

    expect(driveFiles.filter((f) => f.mimeType === 'application/json')).toHaveLength(1);
    expect(driveFiles.filter((f) => f.mimeType === 'text/csv')).toHaveLength(1);

    const deleted = await destination.deleteBackup('snap-target');
    expect(deleted).toBe(true);

    // Both JSON and CSV must be deleted
    expect(driveFiles.filter((f) => f.mimeType === 'application/json')).toHaveLength(0);
    expect(driveFiles.filter((f) => f.mimeType === 'text/csv')).toHaveLength(0);
  });

  it('handles 401 token expiry gracefully during retention without throwing unhandled rejection', async () => {
    let reconnectCalled = false;
    const destination = new DriveBackupDestination({
      getAccessToken: () => 'expired-token',
      fetchFn: vi.fn(async () => new Response(null, { status: 401 })) as any,
      onReconnectNeeded: () => {
        reconnectCalled = true;
      },
    });

    const payload = makePayload(baseTime, 'snap-401');
    const result = await destination.writeBackup(payload);

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/401|expired/i);
    expect(reconnectCalled).toBe(true);
  });
});
