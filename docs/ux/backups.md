# Recall Backup Subsystem Reference

> **Session 5 Reference**: Architecture, triggers, storage destinations, integrity verification, sandbox dry-run restoration, and UI components for the backup subsystem.

---

## 1. Architectural Overview

The Recall backup subsystem is built on a resilient, multi-destination orchestrator (`BackupManager`) situated on top of the repository layer (`src/lib/repo`). It guarantees that student content is never lost, even across catastrophic browser storage evictions, corruptions, or accidental deletions.

```
┌─────────────────────────────────────────────────────────────┐
│                    Store / UI Layer                         │
│  (SettingsModal, RestoreModal, Sidebar footer, ImportModal) │
└──────────────────────────────┬──────────────────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────┐
│                     BackupManager                           │
│  - Scheduled timer (15m change, hourly, daily)              │
│  - Pagehide / visibility change triggers                    │
│  - Risky operation hooks                                    │
│  - Grandfather-Father-Son (GFS) retention engine            │
│  - Secret stripping (assertNoSecrets)                       │
│  - Storage persistence guard (navigator.storage.persist)    │
└──────┬──────────────────┬─────────────────┬─────────────────┘
       │                  │                 │
       ▼                  ▼                 ▼
┌──────────────┐   ┌──────────────┐   ┌──────────────┐   ┌──────────────┐
│  IndexedDB   │   │ Google Drive │   │ Manual Export│   │ Local Folder │
│  Snapshots   │   │  (Off-site)  │   │  (JSON+CSV)  │   │ (Chromium)   │
└──────────────┘   └──────────────┘   └──────────────┘   └──────────────┘
```

---

## 2. Triggers & Scheduling

Backups are executed autonomously across three distinct lifecycle triggers:

1. **Configurable Schedule (`src/lib/backup/scheduler.ts`)**:
   - **15 Minutes after change**: Backs up promptly 15m after modifications.
   - **Hourly (Default)**: Backs up every 60 minutes if unsaved modifications have occurred.
   - **Daily**: Backs up every 24 hours.
   - **Staleness Tracking**: Emits a warning status whenever time elapsed exceeds $2 \times \text{interval}$.

2. **Page Lifecycle (`pagehide` / `visibilitychange`)**:
   - When the user switches browser tabs, locks their phone, or navigates away while changes are pending, an immediate flush backup is scheduled.

3. **Risky Operation Safety Hooks**:
   - Every potentially destructive or state-altering operation triggers `notifyBeforeRiskyOperation()`:
     - CSV & NotebookLM imports (`ImportModal.tsx`)
     - Deck deletions (`deleteDeck`)
     - Folder deletions (`deleteFolder`)
     - Card bulk deletions (`deleteCards`)
     - Card study resets (`resetCards`)
     - Database restores (`manager.restore`)
     - Schema & cloud migrations (`migrateToCloud`)

---

## 3. Storage Destinations

All destinations implement the common `BackupDestination` interface (`src/lib/backup/types.ts`), permitting clean addition of future cloud storage providers (e.g., OneDrive, Dropbox) without touching core logic.

### A. Google Drive Primary (Off-Site) (`src/lib/backup/destinations/driveDestination.ts`)
- **Least-Privilege Authorization**: Utilizes Google OAuth 2.0 with scope `https://www.googleapis.com/auth/drive.file` (access confined exclusively to files and folders created by Recall).
- **Directory**: Autonomous discovery and creation of the dedicated `"Flashcard Backups"` folder.
- **Multipart Upload**: Transmits canonical JSON snapshot (`snap_<id>.json`) alongside individual CSV files per deck (`<DeckName>.csv`).
- **One-Tap Reconnect**: Intercepts 401/expired access tokens, surfaces a sticky reconnect banner in the sidebar and settings, and queues pending backups instead of failing silently.

### B. On-Device IndexedDB Snapshots (`src/lib/repo/idb/backupSnapshots.ts`)
- Database: `recall_backups_db` (independent from primary `recall-db` and `recall.data.v1`).
- **GFS Retention Policy**:
  - 24 hourly snapshots
  - 7 daily snapshots
  - 4 weekly snapshots
  - 12 monthly snapshots
- Automatically prunes obsolete snapshots on write while protecting manual and pre-operation safety snapshots.

### C. Universal File Export (`src/lib/backup/destinations/exportDestination.ts`)
- Generates downloadable UTF-8 JSON snapshots and Question,Answer CSV files formatted for NotebookLM and Excel.
- Fully compatible with iOS Safari and Android Chrome via standard blob anchor downloads.

### D. Local Folder Sync (`src/lib/backup/destinations/localFolderDestination.ts`)
- Leverages File System Access API (`window.showDirectoryPicker`).
- Automatically hidden on mobile browsers, Firefox, and WebKit where the API is unavailable.

---

## 4. Integrity & Sandbox Verification

1. **Cryptographic Checksums**:
   - Every snapshot embeds an ISO 10118-3 / FIPS 180-4 SHA-256 digest (`src/lib/backup/snapshot.ts`) computed over normalized JSON content.
   - Checksums are verified before every read, preview, and restore operation. Any mismatch rejects the operation immediately.

2. **Dry-Run Sandbox Testing (`testRestore`)**:
   - Parses the snapshot candidate, recalculates the SHA-256 digest, checks JSON schema integrity, tests deck and card structure, and asserts parity between card counts and deck totals.
   - An interactive "Test Restore" button in both `SettingsModal` and `RestoreModal` allows users to verify backup health without touching production state.

3. **Secret & Token Shield (`assertNoSecrets`)**:
   - Sanitizes and enforces zero presence of Google OAuth tokens, `APP_MASTER_KEY` secrets, API keys, or session tokens in backup payloads.

---

## 5. Restore Workflow

1. **Snapshot List**: Displays creation timestamp, deck count, card count, SHA-256 checksum, and source destination.
2. **Core Diff Inspection**: Previews added decks, removed decks, modified decks, and individual added/removed cards using `diffSnapshot`.
3. **Pre-Restore Safety Snapshot**: Always takes an automatic snapshot of the active state before executing any restore. Silent overwrites are strictly impossible.
4. **Targeted or Full Restore**: Supports restoring an individual deck into the current collection or performing a complete library restore onto a fresh, empty device.

---

## 6. Storage Quota & Persistence

- Requests persistent storage via `navigator.storage.persist()`.
- Surfaces storage quota estimates via `navigator.storage.estimate()` in the Settings dialog (`X MB used of Y MB`).
- Warns the user if storage persistence is denied by the host browser or operating system.
