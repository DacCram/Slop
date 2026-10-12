/**
 * src/lib/backup/destinations/localFolderDestination.ts
 *
 * Destination: Optional local folder sync using File System Access API.
 * Available only in desktop Chromium browsers; hidden elsewhere.
 */
import { getStoredDirectoryHandle, isFileSystemAccessSupported, verifyPermission } from '../../fsSync';
import { serializeSnapshot } from '../snapshot';
import type { BackupDestination, BackupPayload, BackupWriteResult } from '../types';

export class LocalFolderBackupDestination implements BackupDestination {
  readonly id = 'local-folder';
  readonly name = 'Local Folder Sync (File System Access)';

  isAvailable(): boolean {
    return isFileSystemAccessSupported();
  }

  async writeBackup(data: BackupPayload): Promise<BackupWriteResult> {
    if (!this.isAvailable()) {
      return {
        success: false,
        id: data.snapshot.id,
        error: 'File System Access API is not supported in this browser',
      };
    }

    try {
      const handle = await getStoredDirectoryHandle();
      if (!handle) {
        return {
          success: false,
          id: data.snapshot.id,
          error: 'No local backup folder configured',
        };
      }

      const hasPerm = await verifyPermission(handle);
      if (!hasPerm) {
        return {
          success: false,
          id: data.snapshot.id,
          error: 'Permission to access local folder was not granted',
        };
      }

      const snap = data.snapshot;
      const dateStr = new Date(snap.createdAt).toISOString().slice(0, 10);
      const jsonFilename = `recall-backup-${dateStr}.json`;

      // 1. Write snapshot JSON
      const dirHandle = handle as any;
      const jsonFileHandle = await dirHandle.getFileHandle(jsonFilename, { create: true });
      const writableJson = await jsonFileHandle.createWritable();
      await writableJson.write(serializeSnapshot(snap));
      await writableJson.close();

      // 2. Write CSVs per deck
      for (const item of data.deckCsvs) {
        const csvFileHandle = await dirHandle.getFileHandle(item.filename, { create: true });
        const writableCsv = await csvFileHandle.createWritable();
        await writableCsv.write(item.csv);
        await writableCsv.close();
      }

      return { success: true, id: snap.id };
    } catch (err: unknown) {
      return {
        success: false,
        id: data.snapshot.id,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
