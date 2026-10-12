# Backup Core API & Integration Guide

`src/lib/backup/` provides pure-logic functions for snapshot creation, cryptographic tamper verification, GFS retention pruning, restore diff previews, RFC 4180 CSV export, and interval scheduling.

Zero external dependencies, worker-safe, and compatible across browsers, Cloudflare Workers, and Node.js.

---

## 1. Module APIs

### 1.1 Snapshot & Tamper Detection (`snapshot.ts`)
Creates deterministic snapshots from app state and verifies integrity with self-contained FIPS 180-4 SHA-256.

```ts
import {
  buildSnapshot,
  verifySnapshot,
  serializeSnapshot,
  parseSnapshot,
  CURRENT_SCHEMA_VERSION,
  type Snapshot,
  type SnapshotPayload,
} from './snapshot';

// 1. Build snapshot from app data (canonical sorted JSON + SHA-256 checksum)
const snapshot: Snapshot = buildSnapshot(appData, {
  id?: string;        // optional custom id (defaults to crypto.randomUUID or timestamp)
  createdAt?: number; // optional timestamp (defaults to Date.now())
  schemaVersion?: number; // defaults to CURRENT_SCHEMA_VERSION (1)
});

// 2. Verify integrity (detects modification of even a single character in a card)
const isValid: boolean = verifySnapshot(snapshot);

// 3. Serialize to canonical JSON string
const jsonString: string = serializeSnapshot(snapshot);

// 4. Parse from JSON string with strict schema-version guard
const restoredSnapshot: Snapshot = parseSnapshot(jsonString);
```

### 1.2 Retention Pruning Policy (`retention.ts`)
Implements Grandfather-Father-Son (GFS) retention pruning with study day-rollover support from `src/lib/date.ts`.

```ts
import { evaluateRetention, type SnapshotMeta, type RetentionPolicy, type RetentionPlan } from './retention';

const plan: RetentionPlan = evaluateRetention(snapshots, {
  keepLastN: 20,   // Keep last N snapshots (default: 20)
  keepDaysD: 14,   // Keep one snapshot per day for last D days (default: 14)
  keepWeeksW: 8,   // Keep one snapshot per week for last W weeks (default: 8)
  cutoffHour: 4,   // 4 AM SRS day-rollover cutoff (default: 4)
  now: Date.now(), // Reference time
});

// Returns:
// plan.keep: SnapshotMeta[] (snapshots to retain)
// plan.delete: SnapshotMeta[] (snapshots to prune)
// plan.keepIds: string[]
// plan.deleteIds: string[]
// Invariant: Newest snapshot is NEVER deleted.
```

### 1.3 Restore Diff Preview (`diff.ts`)
Compares a candidate backup snapshot with live app data before restore.

```ts
import { diffSnapshot, type RestoreDiff } from './diff';

const diff: RestoreDiff = diffSnapshot(snapshot, currentData);

// Summary counts
diff.counts.addedCards;     // Cards added in current since backup
diff.counts.removedCards;   // Cards in backup missing from current (to be restored)
diff.counts.changedCards;   // Cards with modified front, back, ease, interval, or tags
diff.counts.unchangedCards; // Cards identical in both
diff.counts.movedDecks;     // Decks whose folderId changed
diff.counts.deletedDecks;   // Decks present in backup but deleted from live app
diff.counts.emptyDecks;     // Decks with 0 cards

// Per-deck breakdowns
for (const deck of diff.decks) {
  deck.deckId;
  deck.deckName;
  deck.addedCardIds;    // [id, ...]
  deck.removedCardIds;  // [id, ...]
  deck.changedCardIds;  // [id, ...]
  deck.toRestoreCardIds; // alias to removedCardIds
  deck.counts;
}

// Global lists of IDs
diff.cardsToRestore;          // All card IDs that will be restored
diff.cardsAddedSinceBackup;   // All card IDs added since snapshot
```

### 1.4 Deck CSV Export (`export.ts`)
Exports decks to standard Question,Answer CSV with RFC 4180 quoting, reusing `src/lib/import/roundtrip.ts`.

```ts
import { exportDeckToCsv, exportAllDecksToCsv, getDeckCsvFilename } from './export';

// 1. Single deck export
const csvString: string = exportDeckToCsv(deck, {
  includeTags?: boolean; // When true, includes Tags, Hint, Notes columns
  delimiter?: string;   // Defaults to ','
});

// 2. Batch export for all decks
const batchExports = exportAllDecksToCsv(decks);
// Each item: { deckId, deckName, filename: 'Taxation - UK.csv', csv }

// 3. Filesystem-safe name sanitisation
const filename = getDeckCsvFilename('Financial Accounting / Intro'); // "Financial Accounting - Intro.csv"
```

### 1.5 Interval Scheduler & Staleness Checker (`scheduler.ts`)
Pure timing calculation for automated periodic and on-change backups.

```ts
import { nextBackupDue, isBackupStale, type BackupScheduleResult } from './scheduler';

const status: BackupScheduleResult = nextBackupDue(
  lastBackupAt,  // number | null
  lastChangeAt,  // number | null
  'after-changes' | 'hourly' | 'daily' | number,
  now            // Date.now()
);

status.dueAt;   // Next due timestamp (ms) or null if no pending changes
status.isDue;   // true if now >= dueAt
status.isStale; // true if last backup is older than 2x the interval
status.delayMs; // Milliseconds until due (0 if due now, null if not scheduled)

// Standalone staleness check:
const stale = isBackupStale(lastBackupAt, 'hourly', now);
```

---

## 2. Wiring to Storage, Google Drive & UI

### 2.1 Local Storage & Restore Flow
1. **Pre-Restore Safety Snapshot**: Before overwriting live state in `src/lib/storage.ts`:
   ```ts
   const safetyCheckpoint = buildSnapshot(currentAppData);
   localStorage.setItem('recall.safety_snapshot', serializeSnapshot(safetyCheckpoint));
   ```
2. **User Diff Preview**: When user uploads or selects a backup:
   ```ts
   const candidate = parseSnapshot(uploadedText);
   if (!verifySnapshot(candidate)) {
     throw new Error('Corrupted or tampered snapshot: checksum mismatch');
   }
   const preview = diffSnapshot(candidate, currentAppData);
   // Render preview modal:
   // - "X cards will be restored" (preview.cardsToRestore.length)
   // - "Y cards created since backup will be overwritten/discarded"
   // - "Z decks were deleted and will be re-created" (preview.deletedDecks)
   ```
3. **Execution**: On confirm, replace repository contents with `candidate.data`.

### 2.2 Google Drive Backup Integration
- **OAuth Scope**: `https://www.googleapis.com/auth/drive.file` (access only to files created by Recall).
- **Target Folder**: `Recall Backups` in user's root Drive.
- **Upload Protocol**:
  ```ts
  const snapshot = buildSnapshot(currentAppData);
  const body = serializeSnapshot(snapshot);
  const metadata = {
    name: `recall-backup-${new Date(snapshot.createdAt).toISOString().slice(0, 10)}.json`,
    mimeType: 'application/json',
    parents: [recallFolderId],
  };
  // Multipart POST to https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart
  ```
- **Remote Rotation (GFS Pruning)**:
  ```ts
  const driveFiles = await listBackupFilesFromDrive();
  const plan = evaluateRetention(driveFiles.map(f => ({ id: f.id, createdAt: f.createdTime })));
  for (const id of plan.deleteIds) {
    await deleteDriveFile(id);
  }
  ```

### 2.3 Background Scheduler Wiring
```ts
function scheduleNextBackupCheck(repo: IRepository, userSetting: 'after-changes' | 'hourly' | 'daily') {
  const now = Date.now();
  const schedule = nextBackupDue(repo.getLastBackupAt(), repo.getLastChangeAt(), userSetting, now);

  if (schedule.isDue) {
    performDriveBackup();
  } else if (schedule.delayMs !== null) {
    setTimeout(() => scheduleNextBackupCheck(repo, userSetting), Math.min(schedule.delayMs, 60_000));
  }
}
```
