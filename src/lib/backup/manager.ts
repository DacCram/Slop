/**
 * src/lib/backup/manager.ts
 *
 * Process-wide Backup Manager:
 * Coordinates triggers, interval scheduling, storage destinations,
 * cryptographic verification, dry-run sandbox test restores, and safe recoveries.
 */
import type { AppData, Deck, Folder } from '../../types';
import type { Repository } from '../repo/types';
import { exportDeckToCsv, getDeckCsvFilename } from './export';
import { isBackupStale } from './scheduler';
import { srsToday } from '../date';
import {
  buildSnapshot,
  parseSnapshot,
  serializeSnapshot,
  type Snapshot,
  type SnapshotPayload,
} from './snapshot';
import { assertNoSecrets, testRestore } from './sandbox';
import { IdbBackupDestination } from './destinations/idbDestination';
import type {
  BackupDestination,
  BackupIntervalSetting,
  BackupMeta,
  BackupPayload,
  BackupStatus,
  DeckCsvExportItem,
  RestoreOptions,
  RestoreResult,
} from './types';

const SETTING_INTERVAL = 'recall.backup.interval';
const SETTING_LAST_BACKUP = 'recall.backup.last_at';
const SETTING_LAST_STATUS = 'recall.backup.last_status';
const SETTING_LAST_ERROR = 'recall.backup.last_error';
const SETTING_DEST_LAST = 'recall.backup.dest_last';
const SAFETY_SNAPSHOT_KEY = 'recall.safety_snapshot';

const INTERVAL_MS_MAP: Record<BackupIntervalSetting, number> = {
  '15min': 15 * 60 * 1000,
  hourly: 60 * 60 * 1000,
  daily: 24 * 60 * 60 * 1000,
};

/** Daily destinations refresh at most this often within a day when data changed. */
const DAILY_REFRESH_MS = 6 * 60 * 60 * 1000;
/** After a failed/unavailable daily attempt, wait this long before auto-retrying. */
const DAILY_RETRY_BACKOFF_MS = 15 * 60 * 1000;

export interface BackupManagerOptions {
  repository: Repository;
  destinations?: BackupDestination[];
  now?: () => number;
  interval?: BackupIntervalSetting;
}

/**
 * Pure helper to guarantee bidirectional consistency between folders and decks:
 * 1. Clears deck.folderId if the target folder does not exist.
 * 2. Prunes any ghost deck IDs from folder.deckIds that do not exist in decks.
 * 3. Removes a deck ID from folder.deckIds if deck.folderId points to a different folder.
 * 4. Ensures folder.deckIds includes every deck whose deck.folderId === folder.id.
 */
export function reconcileReferences(folders: Folder[], decks: Deck[]): { folders: Folder[]; decks: Deck[] } {
  const folderMap = new Map<string, Folder>();
  for (const f of folders) {
    folderMap.set(f.id, f);
  }

  // 1. Sanitize decks: clear folderId if referenced folder does not exist
  const reconciledDecks = decks.map((deck) => {
    if (deck.folderId && !folderMap.has(deck.folderId)) {
      const copy = { ...deck };
      delete copy.folderId;
      return copy;
    }
    return deck;
  });

  const validDeckFolder = new Map<string, string | undefined>();
  for (const d of reconciledDecks) {
    validDeckFolder.set(d.id, d.folderId);
  }

  // 2. Sanitize folders:
  // - Drop any deckId that does not exist in reconciledDecks or whose folderId !== folder.id
  // - Add any deckId where deck.folderId === folder.id
  const reconciledFolders = folders.map((folder) => {
    const assignedDeckIds = new Set<string>();
    for (const d of reconciledDecks) {
      if (d.folderId === folder.id) {
        assignedDeckIds.add(d.id);
      }
    }

    const filteredIds = folder.deckIds.filter(
      (id) => validDeckFolder.get(id) === folder.id
    );
    for (const id of assignedDeckIds) {
      if (!filteredIds.includes(id)) {
        filteredIds.push(id);
      }
    }

    return {
      ...folder,
      deckIds: filteredIds,
    };
  });

  return { folders: reconciledFolders, decks: reconciledDecks };
}

export class BackupManager {
  private repository: Repository;
  private destinations: BackupDestination[];
  private getNow: () => number;
  private intervalSetting: BackupIntervalSetting;

  private lastChangeAt: number | null = null;
  private lastBackupAt: number | null = null;
  private lastBackupStatus: 'ok' | 'failed' | 'in-progress' | 'idle' = 'idle';
  private lastError?: string;
  private reconnectNeeded = false;
  private pendingQueue: BackupPayload[] = [];
  private storagePersisted: boolean | null = null;
  private storageUsedBytes?: number;
  private storageTotalBytes?: number;

  private listeners = new Set<(status: BackupStatus) => void>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private isBackingUp = false;
  private repoUnsubscribe?: () => void;

  /** Per-destination last successful write timestamps (persisted). */
  private destLastSuccess: Record<string, number> = {};
  /** Per-destination last error (in-memory). */
  private destLastError: Record<string, string | undefined> = {};
  /** Per-destination last automatic attempt that did not succeed (in-memory). */
  private destLastFailedAttempt: Record<string, number> = {};

  constructor(opts: BackupManagerOptions) {
    this.repository = opts.repository;
    this.getNow = opts.now ?? (() => Date.now());

    // Default interval: hourly when something changed
    const savedInterval = this.repository.getSetting(SETTING_INTERVAL) as BackupIntervalSetting | null;
    this.intervalSetting = opts.interval ?? savedInterval ?? 'hourly';

    const savedLast = this.repository.getSetting(SETTING_LAST_BACKUP);
    this.lastBackupAt = savedLast ? parseInt(savedLast, 10) || null : null;

    try {
      const rawDest = this.repository.getSetting(SETTING_DEST_LAST);
      if (rawDest) {
        const parsed = JSON.parse(rawDest) as Record<string, unknown>;
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === 'number' && Number.isFinite(v)) this.destLastSuccess[k] = v;
        }
      }
    } catch {
      // Corrupt setting: treat as never backed up per destination
    }

    const savedStatus = this.repository.getSetting(SETTING_LAST_STATUS) as any;
    if (savedStatus) this.lastBackupStatus = savedStatus;

    this.lastError = this.repository.getSetting(SETTING_LAST_ERROR) || undefined;

    // Default destinations: On-device IndexedDB rolling snapshots
    if (opts.destinations && opts.destinations.length > 0) {
      this.destinations = [...opts.destinations];
    } else {
      this.destinations = [new IdbBackupDestination()];
    }

    // Subscribe to repository modifications
    this.repoUnsubscribe = this.repository.subscribe((e) => {
      if (e.type !== 'status') {
        this.recordChange();
      }
    });

    // Check & request persistent storage
    this.initStoragePersistence();

    // Start background check loop (also catches the daily off-site backup
    // shortly after launch, even when nothing has changed today)
    this.timer = setInterval(() => this.checkScheduledBackup(), 30_000);
    this.startupTimer = setTimeout(() => this.checkScheduledBackup(), 4_000);
  }

  private startupTimer: ReturnType<typeof setTimeout> | null = null;

  getRepository(): Repository {
    return this.repository;
  }

  getInterval(): BackupIntervalSetting {
    return this.intervalSetting;
  }

  setInterval(setting: BackupIntervalSetting): void {
    this.intervalSetting = setting;
    this.repository.setSetting(SETTING_INTERVAL, setting);
    this.emitStatus();
  }

  addDestination(destination: BackupDestination): void {
    if (!this.destinations.some((d) => d.id === destination.id)) {
      this.destinations.push(destination);
    }
  }

  setDestinations(destinations: BackupDestination[]): void {
    this.destinations = [...destinations];
  }

  getDestinations(): BackupDestination[] {
    return [...this.destinations];
  }

  recordChange(): void {
    this.lastChangeAt = this.getNow();
    this.emitStatus();
    if (!this.lastBackupAt) {
      this.runBackup().catch(() => {});
    }
  }

  getStatus(): BackupStatus {
    const now = this.getNow();
    const intervalMs = INTERVAL_MS_MAP[this.intervalSetting];
    const hasDrive = this.destinations.some((d) => d.id === 'drive');
    const driveLast = this.destLastSuccess['drive'] ?? null;
    // A backup is only stale when there is something unprotected: data changed after the last
    // successful backup and that backup is overdue (or no backup has ever been made). Quiet
    // periods with no changes used to flag "Stale" forever even with Drive connected.
    const lastProtectedAt = Math.max(this.lastBackupAt ?? 0, driveLast ?? 0) || null;
    const hasUnsavedChanges =
      this.lastChangeAt !== null && (lastProtectedAt === null || this.lastChangeAt > lastProtectedAt);
    const isStale =
      lastProtectedAt === null
        ? true
        : hasUnsavedChanges && isBackupStale(lastProtectedAt, intervalMs, now);

    return {
      lastBackupAt: this.lastBackupAt,
      lastBackupStatus: this.lastBackupStatus,
      lastError: this.lastError,
      isStale,
      reconnectNeeded: this.reconnectNeeded,
      pendingQueueCount: this.pendingQueue.length,
      storagePersisted: this.storagePersisted,
      storageUsedBytes: this.storageUsedBytes,
      storageTotalBytes: this.storageTotalBytes,
      driveLastBackupAt: driveLast,
      driveBackupDue: hasDrive && (driveLast === null || srsToday(driveLast) !== srsToday(now)),
      driveLastError: this.destLastError['drive'],
    };
  }

  /** Last successful write timestamp for a destination id, or null. */
  getDestinationLastSuccess(id: string): number | null {
    return this.destLastSuccess[id] ?? null;
  }

  /**
   * Whether a 'daily' cadence destination should be written automatically now:
   * - never written, or not yet written this study day, or
   * - data changed since its last write and that write is >= 6h old.
   */
  private isDailyDestinationDue(id: string, now: number): boolean {
    const last = this.destLastSuccess[id];
    if (!last) return true;
    if (srsToday(last) !== srsToday(now)) return true;
    const changedSince = this.lastChangeAt !== null && this.lastChangeAt > last;
    return changedSince && now - last >= DAILY_REFRESH_MS;
  }

  private anyDailyDestinationDue(now: number): boolean {
    return this.destinations.some((d) => {
      if (d.cadence !== 'daily') return false;
      if (!this.isDailyDestinationDue(d.id, now)) return false;
      const lastFail = this.destLastFailedAttempt[d.id] ?? 0;
      return now - lastFail >= DAILY_RETRY_BACKOFF_MS;
    });
  }

  private persistDestLastSuccess(): void {
    this.repository.setSetting(SETTING_DEST_LAST, JSON.stringify(this.destLastSuccess));
  }

  subscribe(listener: (status: BackupStatus) => void): () => void {
    this.listeners.add(listener);
    listener(this.getStatus());
    return () => this.listeners.delete(listener);
  }

  private emitStatus(): void {
    const s = this.getStatus();
    this.listeners.forEach((l) => l(s));
  }

  private async initStoragePersistence(): Promise<void> {
    if (typeof navigator !== 'undefined' && navigator.storage) {
      try {
        if (navigator.storage.persist) {
          const isPersisted = await navigator.storage.persist();
          this.storagePersisted = isPersisted;
        } else if (navigator.storage.persisted) {
          this.storagePersisted = await navigator.storage.persisted();
        }

        if (navigator.storage.estimate) {
          const estimate = await navigator.storage.estimate();
          this.storageUsedBytes = estimate.usage;
          this.storageTotalBytes = estimate.quota;
        }
        this.emitStatus();
      } catch {
        // Storage APIs not fully supported or restricted
      }
    }
  }

  /**
   * Builds a safe backup payload containing a canonical SHA-256 JSON snapshot
   * and RFC 4180 Question,Answer CSVs for every deck.
   * Strips all secrets and auth tokens.
   */
  private buildCurrentPayload(): BackupPayload {
    const data = this.repository.getData();

    // Safe non-sensitive settings (zero secrets/tokens)
    const safeSettings: Record<string, unknown> = {
      backupInterval: this.intervalSetting,
    };

    const payloadData: SnapshotPayload = {
      version: 1,
      folders: data.folders ?? [],
      decks: data.decks ?? [],
      stats: data.stats ?? { days: {} },
      settings: safeSettings,
    };

    const now = this.getNow();
    const snapshot = buildSnapshot(payloadData, { createdAt: now });

    // Validate that no secrets exist
    assertNoSecrets(snapshot);

    // Build per-deck Question,Answer CSVs
    const deckCsvs: DeckCsvExportItem[] = [];
    for (const deck of data.decks ?? []) {
      const csv = exportDeckToCsv(deck);
      const filename = getDeckCsvFilename(deck.name);
      deckCsvs.push({
        deckId: deck.id,
        deckName: deck.name,
        filename,
        csv,
      });
    }

    return { snapshot, deckCsvs };
  }

  /**
   * Executes a backup across all available destinations.
   * `force` (manual "Back up now") also writes 'daily' destinations even if
   * they already have today's backup.
   */
  async runBackup(
    options?: { force?: boolean; onlyDaily?: boolean }
  ): Promise<{
    success: boolean;
    snapshot?: Snapshot;
    error?: string;
    /** Destination ids written successfully in this run. */
    written?: string[];
    /** Per-destination failures in this run (not masked by other successes). */
    destinationErrors?: Record<string, string>;
  }> {
    if (this.isBackingUp) {
      return { success: false, error: 'Backup already in progress' };
    }

    this.isBackingUp = true;
    const previousStatus = this.lastBackupStatus;
    this.lastBackupStatus = 'in-progress';
    this.emitStatus();

    const force = options?.force ?? false;
    const onlyDaily = options?.onlyDaily ?? false;
    const written: string[] = [];
    const destinationErrors: Record<string, string> = {};
    let attempted = 0;

    try {
      const payload = this.buildCurrentPayload();
      const startedAt = this.getNow();
      let anySuccess = false;
      let failureError: string | undefined;
      let destSuccessChanged = false;

      for (const dest of this.destinations) {
        const isDaily = dest.cadence === 'daily';
        if (onlyDaily && !isDaily) continue;
        if (isDaily && !force && !this.isDailyDestinationDue(dest.id, startedAt)) continue;

        try {
          const available = await dest.isAvailable();
          if (!available) {
            if (isDaily) this.destLastFailedAttempt[dest.id] = startedAt;
            continue;
          }

          const res = await dest.writeBackup(payload);
          attempted++;
          if (res.success) {
            anySuccess = true;
            written.push(dest.id);
            this.destLastSuccess[dest.id] = payload.snapshot.createdAt;
            this.destLastError[dest.id] = undefined;
            delete this.destLastFailedAttempt[dest.id];
            destSuccessChanged = true;
            if (dest.id === 'drive') {
              this.reconnectNeeded = false;
              this.pendingQueue = [];
            }
          } else {
            failureError = res.error;
            destinationErrors[dest.id] = res.error ?? 'Unknown error';
            this.destLastError[dest.id] = res.error;
            this.destLastFailedAttempt[dest.id] = startedAt;
            if (/401|token expired|unauthorized/i.test(res.error ?? '')) {
              this.reconnectNeeded = true;
              if (this.pendingQueue.length === 0) this.pendingQueue.push(payload);
            }
          }
        } catch (destErr: unknown) {
          const errMsg = destErr instanceof Error ? destErr.message : String(destErr);
          attempted++;
          failureError = errMsg;
          destinationErrors[dest.id] = errMsg;
          this.destLastError[dest.id] = errMsg;
          this.destLastFailedAttempt[dest.id] = startedAt;
          if (/401|token expired|unauthorized/i.test(errMsg)) {
            this.reconnectNeeded = true;
            if (this.pendingQueue.length === 0) this.pendingQueue.push(payload);
          }
        }
      }

      if (destSuccessChanged) this.persistDestLastSuccess();

      if (!anySuccess && attempted === 0) {
        // Nothing was due/available (e.g. Drive not connected on a daily-only
        // pass). That is not a failure: restore the previous status.
        this.lastBackupStatus = previousStatus === 'in-progress' ? 'idle' : previousStatus;
        this.emitStatus();
        return { success: false, error: 'No backup destination was due or available', written };
      }

      if (anySuccess) {
        this.lastBackupAt = payload.snapshot.createdAt;
        this.lastBackupStatus = 'ok';
        this.lastError = undefined;
        this.repository.setSetting(SETTING_LAST_BACKUP, String(this.lastBackupAt));
        this.repository.setSetting(SETTING_LAST_STATUS, 'ok');
        this.repository.setSetting(SETTING_LAST_ERROR, null);
        this.emitStatus();
        return {
          success: true,
          snapshot: payload.snapshot,
          written,
          destinationErrors,
        };
      } else {
        this.lastBackupStatus = 'failed';
        this.lastError = failureError ?? 'No backup destination succeeded';
        this.repository.setSetting(SETTING_LAST_STATUS, 'failed');
        this.repository.setSetting(SETTING_LAST_ERROR, this.lastError);
        this.emitStatus();
        return { success: false, error: this.lastError, written, destinationErrors };
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      this.lastBackupStatus = 'failed';
      this.lastError = errMsg;
      this.repository.setSetting(SETTING_LAST_STATUS, 'failed');
      this.repository.setSetting(SETTING_LAST_ERROR, errMsg);
      this.emitStatus();
      return { success: false, error: errMsg };
    } finally {
      this.isBackingUp = false;
    }
  }

  /**
   * Lists available backup snapshots across all configured destinations.
   */
  async listSnapshots(): Promise<BackupMeta[]> {
    const allMetas: BackupMeta[] = [];
    const seenIds = new Set<string>();

    for (const dest of this.destinations) {
      if (dest.listBackups) {
        try {
          const metas = await dest.listBackups();
          for (const m of metas) {
            if (!seenIds.has(m.id)) {
              seenIds.add(m.id);
              allMetas.push(m);
            }
          }
        } catch {
          // Continue to next destination
        }
      }
    }

    allMetas.sort((a, b) => b.createdAt - a.createdAt);
    return allMetas;
  }


  /**
   * Restores data from a candidate snapshot or JSON string.
   * Invariants:
   * - Integrity verified on every read.
   * - Pre-restore safety snapshot taken and preserved.
   * - Never overwrites silently.
   * - Supports full restore or single-deck restore.
   */
  async restore(snapshotOrJson: Snapshot | string, options?: RestoreOptions): Promise<RestoreResult> {
    const testRes = testRestore(snapshotOrJson);
    if (!testRes.valid || !testRes.checksumMatch) {
      throw new Error(`Checksum mismatch or invalid snapshot: ${testRes.error}`);
    }

    const candidate: Snapshot =
      typeof snapshotOrJson === 'string' ? parseSnapshot(snapshotOrJson) : snapshotOrJson;

    // 1. Take safety snapshot before restore (NON-NEGOTIABLE RULE)
    const currentData = this.repository.getData();
    const safetySnapshot = buildSnapshot(currentData, { createdAt: this.getNow() });
    this.repository.setSetting(SAFETY_SNAPSHOT_KEY, serializeSnapshot(safetySnapshot));

    // Also persist safety snapshot to IDB if available
    const idbDest = this.destinations.find((d) => d.id === 'idb');
    if (idbDest) {
      try {
        await idbDest.writeBackup({ snapshot: safetySnapshot, deckCsvs: [] });
      } catch {
        // Non-blocking
      }
    }

    // 2. Perform restore
    if (options?.deckId) {
      // Single-deck restore
      const targetDeck = candidate.data.decks?.find((d) => d.id === options.deckId);
      if (!targetDeck) {
        throw new Error(`Deck ${options.deckId} not found in candidate backup`);
      }

      // Check if folder needs restoring
      const folders = [...(currentData.folders ?? [])];
      if (targetDeck.folderId) {
        const hasFolder = folders.some((f) => f.id === targetDeck.folderId);
        if (!hasFolder) {
          const snapFolder = candidate.data.folders?.find((f) => f.id === targetDeck.folderId);
          if (snapFolder) {
            folders.push({ ...snapFolder });
          }
        }
      }

      const existingDecks = currentData.decks ?? [];
      const deckIndex = existingDecks.findIndex((d) => d.id === targetDeck.id);
      let updatedDecks: Deck[];
      if (deckIndex >= 0) {
        updatedDecks = existingDecks.map((d, i) => (i === deckIndex ? { ...targetDeck } : d));
      } else {
        updatedDecks = [...existingDecks, { ...targetDeck }];
      }

      const reconciled = reconcileReferences(folders, updatedDecks);

      const nextData: AppData = {
        ...currentData,
        folders: reconciled.folders,
        decks: reconciled.decks,
      };

      const committed = this.repository.commit(nextData);
      if (!committed) {
        throw new Error('Repository is read-only; restore refused');
      }

      return {
        success: true,
        safetySnapshotId: safetySnapshot.id,
        restoredDeckCount: 1,
        restoredCardCount: targetDeck.cards?.length ?? 0,
      };
    } else {
      // Full restore (works on brand new empty device or replacement)
      const reconciled = reconcileReferences(
        (candidate.data.folders ?? []).map((f) => ({ ...f })),
        (candidate.data.decks ?? []).map((d) => ({ ...d }))
      );

      const nextData: AppData = {
        version: 1,
        folders: reconciled.folders,
        decks: reconciled.decks,
        stats: candidate.data.stats ?? { days: {} },
      };

      const committed = this.repository.commit(nextData);
      if (!committed) {
        throw new Error('Repository is read-only; restore refused');
      }

      let restoredCards = 0;
      for (const d of nextData.decks) {
        restoredCards += d.cards?.length ?? 0;
      }

      return {
        success: true,
        safetySnapshotId: safetySnapshot.id,
        restoredDeckCount: nextData.decks.length,
        restoredCardCount: restoredCards,
      };
    }
  }

  /**
   * Periodic interval check
   */
  private checkScheduledBackup(): void {
    if (this.isBackingUp) return;
    const now = this.getNow();
    const intervalMs = INTERVAL_MS_MAP[this.intervalSetting];

    const hasUnsavedChanges = Boolean(this.lastChangeAt && (!this.lastBackupAt || this.lastChangeAt > this.lastBackupAt));
    const intervalDue = hasUnsavedChanges && (!this.lastBackupAt || now - this.lastBackupAt >= intervalMs);

    if (intervalDue) {
      this.runBackup().catch(() => {});
      return;
    }

    // Daily off-site backup (Google Drive) runs once per day even when nothing
    // changed, independently of the on-device interval.
    if (this.anyDailyDestinationDue(now)) {
      this.runBackup({ onlyDaily: true }).catch(() => {});
    }
  }

  /**
   * Trigger: app became visible / regained focus / came back online.
   * Lets a due daily backup run right away instead of waiting for the timer.
   */
  notifyVisible(): void {
    this.checkScheduledBackup();
  }

  /**
   * Trigger: On app hide or close when changed
   */
  async notifyVisibilityHidden(): Promise<void> {
    if (this.lastChangeAt && (!this.lastBackupAt || this.lastChangeAt > this.lastBackupAt)) {
      await this.runBackup();
    }
  }

  /**
   * Trigger: Immediately before any risky operation (import, delete, merge, migration, restore)
   */
  async notifyBeforeRiskyOperation(): Promise<void> {
    await this.runBackup();
  }

  /**
   * Clears reconnect banner state when user reconnects account
   */
  markReconnected(): void {
    this.reconnectNeeded = false;
    delete this.destLastFailedAttempt['drive'];
    this.destLastError['drive'] = undefined;
    this.emitStatus();
    // Flush queued pending backups (and any due daily Drive backup)
    this.pendingQueue = [];
    this.runBackup({ onlyDaily: true }).catch(() => {});
  }

  dispose(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.repoUnsubscribe) {
      this.repoUnsubscribe();
    }
    this.listeners.clear();
  }
}
