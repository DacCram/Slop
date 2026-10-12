/**
 * src/lib/backup/destinations/exportDestination.ts
 *
 * Destination: Manual and scheduled file export download.
 * Compatible with all devices including mobile phones (Android, iOS Safari).
 */
import { serializeSnapshot } from '../snapshot';
import type { BackupDestination, BackupPayload, BackupWriteResult } from '../types';

export function triggerDownload(filename: string, content: string, mimeType: string): void {
  if (typeof document === 'undefined') return;

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export class ExportBackupDestination implements BackupDestination {
  readonly id = 'export';
  readonly name = 'Manual & Scheduled File Export';

  isAvailable(): boolean {
    return typeof document !== 'undefined';
  }

  async writeBackup(data: BackupPayload): Promise<BackupWriteResult> {
    try {
      const snap = data.snapshot;
      const dateStr = new Date(snap.createdAt).toISOString().slice(0, 10);
      const jsonFilename = `recall-backup-${dateStr}.json`;

      // 1. Download snapshot JSON
      triggerDownload(jsonFilename, serializeSnapshot(snap), 'application/json');

      // 2. Download per-deck CSVs
      for (const item of data.deckCsvs) {
        triggerDownload(item.filename, item.csv, 'text/csv');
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
