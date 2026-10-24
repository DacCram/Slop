/**
 * src/lib/backup/destinations/driveDestination.ts
 *
 * Destination: Google Drive (Primary, Off-site).
 *
 * Implements:
 * - Least-privilege scope: https://www.googleapis.com/auth/drive.file
 * - Dedicated "Flashcard Backups" folder
 * - Timestamped canonical JSON snapshot plus one Question,Answer CSV per deck
 * - Graceful 401 token expiry detection -> triggers reconnect banner & queues backup
 * - Strict secrets stripping & validation before any outbound transmission
 */
import { assertNoSecrets } from '../sandbox';
import { parseSnapshot, serializeSnapshot, type Snapshot } from '../snapshot';
import { evaluateDriveRetention } from '../retention';
import type { BackupDestination, BackupMeta, BackupPayload, BackupWriteResult } from '../types';

export const DRIVE_FOLDER_NAME = 'Flashcard Backups';
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

export interface DriveDestinationOptions {
  getAccessToken?: () => Promise<string | null> | (string | null);
  fetchFn?: typeof fetch;
  endpointPrefix?: string; // Optional custom endpoint for worker proxy or test mock
  onReconnectNeeded?: () => void;
}

export class DriveBackupDestination implements BackupDestination {
  readonly id = 'drive';
  readonly name = 'Google Drive';

  private getAccessToken: () => Promise<string | null> | (string | null);
  private fetchFn: typeof fetch;
  private endpointPrefix: string;
  private onReconnectNeeded?: () => void;
  private cachedFolderId: string | null = null;

  constructor(opts?: DriveDestinationOptions) {
    this.getAccessToken = opts?.getAccessToken ?? (() => null);
    this.fetchFn = opts?.fetchFn ?? ((...args: Parameters<typeof fetch>) => globalThis.fetch(...args));
    this.endpointPrefix = opts?.endpointPrefix ?? 'https://www.googleapis.com';
    this.onReconnectNeeded = opts?.onReconnectNeeded;
  }

  setAccessTokenGetter(getter: () => Promise<string | null> | (string | null)): void {
    this.getAccessToken = getter;
  }

  setOnReconnectNeeded(cb: () => void): void {
    this.onReconnectNeeded = cb;
  }

  async isAvailable(): Promise<boolean> {
    const token = await this.getAccessToken();
    return !!token;
  }

  /**
   * Finds or creates the "Flashcard Backups" folder in Google Drive.
   */
  private async getOrCreateFolder(token: string): Promise<string> {
    if (this.cachedFolderId) return this.cachedFolderId;

    // Search for existing folder
    const searchUrl = `${this.endpointPrefix}/drive/v3/files?q=${encodeURIComponent(
      `name = '${DRIVE_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
    )}&fields=files(id,name)`;

    const searchRes = await this.fetchFn(searchUrl, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (searchRes.status === 401) {
      this.onReconnectNeeded?.();
      throw new Error('Drive token expired (HTTP 401)');
    }

    if (searchRes.ok) {
      const data = (await searchRes.json()) as { files?: Array<{ id: string; name: string }> };
      if (data.files && data.files.length > 0) {
        this.cachedFolderId = data.files[0].id;
        return data.files[0].id;
      }
    }

    // Create folder
    const createUrl = `${this.endpointPrefix}/drive/v3/files`;
    const createRes = await this.fetchFn(createUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: DRIVE_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    });

    if (createRes.status === 401) {
      this.onReconnectNeeded?.();
      throw new Error('Drive token expired (HTTP 401)');
    }

    if (!createRes.ok) {
      throw new Error(`Failed to create Google Drive folder: ${createRes.statusText}`);
    }

    const created = (await createRes.json()) as { id: string };
    this.cachedFolderId = created.id;
    return created.id;
  }

  /**
   * Uploads a file (JSON or CSV) to the Drive folder using multipart upload.
   */
  private async uploadFile(
    token: string,
    folderId: string,
    filename: string,
    content: string,
    mimeType: string,
    appProperties?: Record<string, string>
  ): Promise<string> {
    const metadata = {
      name: filename,
      mimeType,
      parents: [folderId],
      appProperties: appProperties ?? {},
    };

    const boundary = '-------314159265358979323846';
    const delimiter = `\r\n--${boundary}\r\n`;
    const closeDelimiter = `\r\n--${boundary}--`;

    const multipartRequestBody =
      delimiter +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
      JSON.stringify(metadata) +
      delimiter +
      `Content-Type: ${mimeType}\r\n\r\n` +
      content +
      closeDelimiter;

    const uploadUrl = `${this.endpointPrefix}/upload/drive/v3/files?uploadType=multipart`;
    const res = await this.fetchFn(uploadUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartRequestBody,
    });

    if (res.status === 401) {
      this.onReconnectNeeded?.();
      throw new Error('Drive token expired (HTTP 401)');
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Failed uploading ${filename} to Drive: ${res.status} ${errText}`);
    }

    const uploaded = (await res.json()) as { id: string };
    return uploaded.id;
  }

  async writeBackup(data: BackupPayload): Promise<BackupWriteResult> {
    try {
      // 1. Strict security check - zero tokens or secrets permitted
      assertNoSecrets(data.snapshot);

      const token = await this.getAccessToken();
      if (!token) {
        this.onReconnectNeeded?.();
        return {
          success: false,
          id: data.snapshot.id,
          error: 'Drive token expired (HTTP 401)',
        };
      }

      const folderId = await this.getOrCreateFolder(token);
      const snap = data.snapshot;
      const dateStr = new Date(snap.createdAt).toISOString().replace(/[:.]/g, '-');
      const snapFilename = `recall-backup-${dateStr}.json`;

      let totalCards = 0;
      for (const d of snap.data.decks ?? []) {
        totalCards += d.cards?.length ?? 0;
      }

      // 2. Upload primary canonical JSON snapshot
      const snapId = await this.uploadFile(
        token,
        folderId,
        snapFilename,
        serializeSnapshot(snap),
        'application/json',
        {
          snapshotId: snap.id,
          checksum: snap.checksum,
          deckCount: String(snap.data.decks?.length ?? 0),
          cardCount: String(totalCards),
          createdAt: String(snap.createdAt),
        }
      );

      // 3. Upload one Question,Answer CSV per deck
      for (const deckCsv of data.deckCsvs) {
        const csvFilename = `${deckCsv.filename}`;
        await this.uploadFile(token, folderId, csvFilename, deckCsv.csv, 'text/csv', {
          deckId: deckCsv.deckId,
          snapshotId: snap.id,
        });
      }

      // 4. Retention Pruning: 7-day rolling window
      // After backup is complete, prune backups older than 7 days, replacing Day 1's backup in a loop.
      await this.pruneRetention(token, folderId, snap.createdAt);

      return { success: true, id: snapId };
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      if (/401|token expired|unauthorized/i.test(errMsg)) {
        this.onReconnectNeeded?.();
      }
      return {
        success: false,
        id: data.snapshot.id,
        error: errMsg,
      };
    }
  }

  async listBackups(): Promise<BackupMeta[]> {
    try {
      const token = await this.getAccessToken();
      if (!token) return [];

      const folderId = await this.getOrCreateFolder(token);
      const query = encodeURIComponent(
        `'${folderId}' in parents and mimeType = 'application/json' and trashed = false`
      );
      const url = `${this.endpointPrefix}/drive/v3/files?q=${query}&fields=files(id,name,createdTime,appProperties)&orderBy=createdTime desc`;

      const res = await this.fetchFn(url, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (res.status === 401) {
        this.onReconnectNeeded?.();
        return [];
      }

      if (!res.ok) return [];

      const data = (await res.json()) as {
        files?: Array<{
          id: string;
          name: string;
          createdTime: string;
          appProperties?: Record<string, string>;
        }>;
      };

      return (data.files ?? []).map((f) => {
        const props = f.appProperties ?? {};
        return {
          id: f.id,
          filename: f.name,
          createdAt: props.createdAt ? Number(props.createdAt) : new Date(f.createdTime).getTime(),
          deckCount: props.deckCount ? Number(props.deckCount) : 0,
          cardCount: props.cardCount ? Number(props.cardCount) : 0,
          checksum: props.checksum ?? '',
          source: 'drive',
        };
      });
    } catch {
      return [];
    }
  }

  async readSnapshot(fileId: string): Promise<Snapshot> {
    const token = await this.getAccessToken();
    if (!token) {
      this.onReconnectNeeded?.();
      throw new Error('Drive token expired (HTTP 401)');
    }

    const url = `${this.endpointPrefix}/drive/v3/files/${fileId}?alt=media`;
    const res = await this.fetchFn(url, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (res.status === 401) {
      this.onReconnectNeeded?.();
      throw new Error('Drive token expired (HTTP 401)');
    }

    if (!res.ok) {
      throw new Error(`Failed to download backup file from Drive: ${res.statusText}`);
    }

    const text = await res.text();
    return parseSnapshot(text);
  }

  /**
   * Deletes a single file from Google Drive.
   */
  private async deleteDriveFile(token: string, fileId: string): Promise<boolean> {
    const url = `${this.endpointPrefix}/drive/v3/files/${fileId}`;
    const res = await this.fetchFn(url, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });

    if (res.status === 401) {
      this.onReconnectNeeded?.();
      return false;
    }

    return res.ok || res.status === 404;
  }

  /**
   * Deletes a backup by Google Drive fileId or canonical snapshotId,
   * including any associated per-deck Question,Answer CSV files.
   */
  async deleteBackup(id: string): Promise<boolean> {
    try {
      const token = await this.getAccessToken();
      if (!token) {
        this.onReconnectNeeded?.();
        return false;
      }

      const folderId = await this.getOrCreateFolder(token);
      const query = encodeURIComponent(
        `'${folderId}' in parents and trashed = false`
      );
      const url = `${this.endpointPrefix}/drive/v3/files?q=${query}&fields=files(id,name,mimeType,appProperties)`;
      const res = await this.fetchFn(url, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (res.status === 401) {
        this.onReconnectNeeded?.();
        return false;
      }

      if (!res.ok) return false;

      const data = (await res.json()) as {
        files?: Array<{
          id: string;
          name: string;
          mimeType: string;
          appProperties?: Record<string, string>;
        }>;
      };

      const files = data.files ?? [];
      const targetFile = files.find((f) => f.id === id || f.appProperties?.snapshotId === id);
      if (!targetFile) return false;

      const targetSnapshotId = targetFile.appProperties?.snapshotId;

      // 1. Delete target file
      await this.deleteDriveFile(token, targetFile.id);

      // 2. Delete accompanying CSVs with the same snapshotId
      if (targetSnapshotId) {
        const associated = files.filter(
          (f) => f.id !== targetFile.id && f.appProperties?.snapshotId === targetSnapshotId
        );
        for (const assoc of associated) {
          await this.deleteDriveFile(token, assoc.id);
        }
      }

      return true;
    } catch {
      return false;
    }
  }

  /**
   * Applies the 7-day rolling retention policy to Google Drive backups:
   * Keeps at most 7 days of daily backups. Once a new backup is made,
   * it replaces Day 1's backup in a rolling loop, deleting both JSON snapshots
   * and associated deck CSV files.
   */
  async pruneRetention(token: string, folderId: string, now?: number): Promise<void> {
    try {
      const query = encodeURIComponent(
        `'${folderId}' in parents and trashed = false`
      );
      const url = `${this.endpointPrefix}/drive/v3/files?q=${query}&fields=files(id,name,mimeType,createdTime,appProperties)&orderBy=createdTime desc`;

      const res = await this.fetchFn(url, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (res.status === 401) {
        this.onReconnectNeeded?.();
        return;
      }

      if (!res.ok) return;

      const data = (await res.json()) as {
        files?: Array<{
          id: string;
          name: string;
          mimeType: string;
          createdTime: string;
          appProperties?: Record<string, string>;
        }>;
      };

      const allFiles = data.files ?? [];

      // Identify JSON snapshots
      const jsonFiles = allFiles.filter(
        (f) => f.mimeType === 'application/json' || f.name.endsWith('.json')
      );

      if (jsonFiles.length === 0) return;

      const snapshotMetas = jsonFiles.map((f) => {
        const props = f.appProperties ?? {};
        const createdAt = props.createdAt ? Number(props.createdAt) : new Date(f.createdTime).getTime();
        return {
          id: f.id,
          fileId: f.id,
          snapshotId: props.snapshotId,
          createdAt,
        };
      });

      const plan = evaluateDriveRetention(snapshotMetas, { now });

      for (const snap of plan.delete as typeof snapshotMetas) {
        await this.deleteDriveFile(token, snap.fileId);

        if (snap.snapshotId) {
          const associatedCsvs = allFiles.filter(
            (f) => f.id !== snap.fileId && f.appProperties?.snapshotId === snap.snapshotId
          );
          for (const csv of associatedCsvs) {
            await this.deleteDriveFile(token, csv.id);
          }
        }
      }
    } catch {
      // Non-fatal: backup write already succeeded
    }
  }
}
