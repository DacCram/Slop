/**
 * src/lib/backup/types.ts
 * Type definitions for backup manager, destinations, scheduling, and restore.
 */
import type { Snapshot } from './snapshot';

export type BackupIntervalSetting = '15min' | 'hourly' | 'daily';

export interface DeckCsvExportItem {
  deckId: string;
  deckName: string;
  filename: string;
  csv: string;
}

export interface BackupPayload {
  snapshot: Snapshot;
  deckCsvs: DeckCsvExportItem[];
}

export interface BackupMeta {
  id: string;
  createdAt: number;
  deckCount: number;
  cardCount: number;
  checksum: string;
  source: string;
  filename?: string;
}

export interface BackupWriteResult {
  success: boolean;
  id: string;
  error?: string;
}

export interface BackupDestination {
  readonly id: string;
  readonly name: string;
  /**
   * 'every' (default): written on every backup run (interval, hide, risky ops).
   * 'daily': written at most once per study day automatically, and *always*
   * once per day even if nothing changed. Manual "Back up now" forces a write.
   */
  readonly cadence?: 'every' | 'daily';
  isAvailable(): Promise<boolean> | boolean;
  writeBackup(data: BackupPayload): Promise<BackupWriteResult>;
  listBackups?(): Promise<BackupMeta[]>;
  readSnapshot?(id: string): Promise<Snapshot>;
  deleteBackup?(id: string): Promise<boolean>;
}

export interface BackupStatus {
  lastBackupAt: number | null;
  lastBackupStatus: 'ok' | 'failed' | 'in-progress' | 'idle';
  lastError?: string;
  isStale: boolean;
  reconnectNeeded: boolean;
  pendingQueueCount: number;
  storagePersisted: boolean | null;
  storageUsedBytes?: number;
  storageTotalBytes?: number;
  /** Last successful Google Drive write (ms), or null if never. */
  driveLastBackupAt?: number | null;
  /** True when today's daily Drive backup has not been written yet. */
  driveBackupDue?: boolean;
  /** Last Drive-specific error (not masked by on-device success). */
  driveLastError?: string;
}

export interface TestRestoreResult {
  valid: boolean;
  checksumMatch: boolean;
  schemaVersion: number;
  foldersCount: number;
  decksCount: number;
  cardsCount: number;
  reviewLogsCount: number;
  error?: string;
}

export interface RestoreOptions {
  /** If provided, restores ONLY this deck instead of replacing the entire dataset. */
  deckId?: string;
}

export interface RestoreResult {
  success: boolean;
  safetySnapshotId: string;
  restoredDeckCount: number;
  restoredCardCount: number;
  error?: string;
}
