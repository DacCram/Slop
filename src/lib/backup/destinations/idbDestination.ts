/**
 * src/lib/backup/destinations/idbDestination.ts
 *
 * Destination: On-device rolling IndexedDB snapshots.
 * Delegates durable persistence to the repository layer (src/lib/repo/idb/backupSnapshots).
 */
import {
  deleteIdbSnapshot,
  isIdbStorageAvailable,
  listIdbSnapshots,
  readIdbSnapshot,
  saveIdbSnapshot,
} from '../../repo/idb/backupSnapshots';
import type { Snapshot } from '../snapshot';
import type { BackupDestination, BackupMeta, BackupPayload, BackupWriteResult } from '../types';

export class IdbBackupDestination implements BackupDestination {
  readonly id = 'idb';
  readonly name = 'On-Device Storage (IndexedDB)';
  private customFactory?: IDBFactory;

  constructor(customFactory?: IDBFactory) {
    this.customFactory = customFactory;
  }

  async isAvailable(): Promise<boolean> {
    return isIdbStorageAvailable(this.customFactory);
  }

  async writeBackup(data: BackupPayload): Promise<BackupWriteResult> {
    return saveIdbSnapshot(data, this.customFactory);
  }

  async listBackups(): Promise<BackupMeta[]> {
    return listIdbSnapshots(this.customFactory);
  }

  async readSnapshot(id: string): Promise<Snapshot> {
    return readIdbSnapshot(id, this.customFactory);
  }

  async deleteBackup(id: string): Promise<boolean> {
    return deleteIdbSnapshot(id, this.customFactory);
  }
}
