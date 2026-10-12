/**
 * tests/backup/boundary-edge-cases.test.ts
 *
 * EDGE-CASE RULE Boundary Tests:
 * 1. An empty database
 * 2. Exactly 20 and 21 snapshots
 * 3. A backup at exactly the interval
 * 4. A checksum mismatch
 * 5. An interrupted write
 * 6. An expired Drive token
 * 7. A deck with zero cards
 * 8. A restore onto an empty device
 *
 * Rule: Written first and run red before logic implementation.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { createMemoryRepository } from '../../src/lib/repo/memoryRepository';
import { buildSnapshot, verifySnapshot, type Snapshot } from '../../src/lib/backup/snapshot';
import { nextBackupDue } from '../../src/lib/backup/scheduler';
import { diffSnapshot } from '../../src/lib/backup/diff';
import { exportDeckToCsv } from '../../src/lib/backup/export';
import { BackupManager } from '../../src/lib/backup/manager';
import { testRestore, assertNoSecrets } from '../../src/lib/backup/sandbox';
import type { BackupDestination, BackupPayload, BackupWriteResult } from '../../src/lib/backup/types';
import type { Deck, Folder } from '../../src/types';

describe('Backup Subsystem Boundary Edge-Cases (EDGE-CASE RULE)', () => {
  let fakeIdb: IDBFactory;

  beforeEach(() => {
    fakeIdb = new IDBFactory();
    (globalThis as any).indexedDB = fakeIdb;
  });

  // --------------------------------------------------------------------------
  // Boundary 1: An empty database
  // --------------------------------------------------------------------------
  it('1. Empty database: builds, verifies, sandboxes, and restores without rejecting legitimate empty values', async () => {
    const emptyRepo = createMemoryRepository({
      version: 1,
      folders: [],
      decks: [],
      stats: { days: {} },
    });

    const manager = new BackupManager({ repository: emptyRepo });
    const result = await manager.runBackup();

    expect(result.success).toBe(true);
    expect(result.snapshot).toBeDefined();
    const snap = result.snapshot!;

    expect(snap.data.decks).toEqual([]);
    expect(snap.data.folders).toEqual([]);
    expect(verifySnapshot(snap)).toBe(true);

    // Sandbox test restore
    const testResult = testRestore(snap);
    expect(testResult.valid).toBe(true);
    expect(testResult.checksumMatch).toBe(true);
    expect(testResult.decksCount).toBe(0);
    expect(testResult.cardsCount).toBe(0);

    // Ensure secrets check passes
    expect(() => assertNoSecrets(snap)).not.toThrow();

    // Restoring empty state into repo works cleanly
    const restoreRes = await manager.restore(snap);
    expect(restoreRes.success).toBe(true);
    expect(emptyRepo.getDecks()).toEqual([]);
  });

  // --------------------------------------------------------------------------
  // Boundary 2: Exactly 20 and 21 snapshots
  // --------------------------------------------------------------------------
  it('2. Retention boundary: keeps all 20 snapshots; prunes oldest at 21 without deleting newest', async () => {
    const repo = createMemoryRepository({
      version: 1,
      folders: [],
      decks: [
        {
          id: 'deck-1',
          name: 'Accounting 101',
          cards: [],
          matchScores: [],
          createdAt: Date.now(),
          updatedAt: Date.now(),
          daily: { date: '2026-10-12', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
        },
      ],
      stats: { days: {} },
    });

    let mockTime = 1700000000000;
    const manager = new BackupManager({
      repository: repo,
      now: () => mockTime,
    });

    // Create exactly 20 snapshots
    for (let i = 1; i <= 20; i++) {
      mockTime += 3600000; // 1 hour steps
      await manager.runBackup();
    }

    let snapshots = await manager.listSnapshots();
    expect(snapshots.length).toBe(20);

    // 21st snapshot triggers retention pruning
    mockTime += 3600000;
    const snap21Result = await manager.runBackup();
    expect(snap21Result.success).toBe(true);

    snapshots = await manager.listSnapshots();
    expect(snapshots.length).toBe(20);

    // Invariant: newest snapshot is never deleted
    const newest = snapshots[0];
    expect(newest.id).toBe(snap21Result.snapshot!.id);
  });

  // --------------------------------------------------------------------------
  // Boundary 3: A backup at exactly the interval
  // --------------------------------------------------------------------------
  it('3. Interval boundary: triggers backup when now is exactly at due timestamp', () => {
    const intervalMs = 15 * 60 * 1000; // 15 mins
    const lastBackupAt = 1000000;
    const lastChangeAt = 1000001;
    const exactDueNow = lastBackupAt + intervalMs; // exactly on boundary

    const schedule = nextBackupDue(lastBackupAt, lastChangeAt, intervalMs, exactDueNow);
    expect(schedule.dueAt).toBe(exactDueNow);
    expect(schedule.isDue).toBe(true);
    expect(schedule.delayMs).toBe(0);

    // One millisecond before: not due
    const beforeSchedule = nextBackupDue(lastBackupAt, lastChangeAt, intervalMs, exactDueNow - 1);
    expect(beforeSchedule.isDue).toBe(false);
    expect(beforeSchedule.delayMs).toBe(1);
  });

  // --------------------------------------------------------------------------
  // Boundary 4: A checksum mismatch
  // --------------------------------------------------------------------------
  it('4. Checksum mismatch: rejects tampered snapshot and refuses to restore corrupt data', async () => {
    const repo = createMemoryRepository({
      version: 1,
      folders: [],
      decks: [
        {
          id: 'deck-safe',
          name: 'Original Safe Deck',
          cards: [],
          matchScores: [],
          createdAt: Date.now(),
          updatedAt: Date.now(),
          daily: { date: '2026-10-12', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
        },
      ],
      stats: { days: {} },
    });

    const manager = new BackupManager({ repository: repo });
    const originalSnap = buildSnapshot(repo.getData());

    // Tamper with payload while keeping original checksum
    const tamperedSnap: Snapshot = {
      ...originalSnap,
      data: {
        ...originalSnap.data,
        decks: [
          {
            ...originalSnap.data.decks[0],
            name: 'HACKED / CORRUPTED DECK',
          },
        ],
      },
    };

    expect(verifySnapshot(tamperedSnap)).toBe(false);

    // Sandbox test restore reports failure
    const testRes = testRestore(tamperedSnap);
    expect(testRes.valid).toBe(false);
    expect(testRes.checksumMatch).toBe(false);

    // Manager restore throws / rejects with checksum mismatch error
    await expect(manager.restore(tamperedSnap)).rejects.toThrow(/checksum mismatch/i);

    // Live repository was NOT corrupted
    expect(repo.getDecks()[0].name).toBe('Original Safe Deck');
  });

  // --------------------------------------------------------------------------
  // Boundary 5: An interrupted write
  // --------------------------------------------------------------------------
  it('5. Interrupted write: handles storage failure gracefully without corrupting existing backups', async () => {
    const repo = createMemoryRepository();
    let writeAttempts = 0;

    const faultyDestination: BackupDestination = {
      id: 'faulty-dest',
      name: 'Faulty Destination',
      isAvailable: () => true,
      async writeBackup() {
        writeAttempts++;
        throw new Error('Simulated disk full / aborted write stream');
      },
      async listBackups() {
        return [];
      },
    };

    const manager = new BackupManager({
      repository: repo,
      destinations: [faultyDestination],
    });

    const res = await manager.runBackup();
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/aborted|disk full/i);

    const status = manager.getStatus();
    expect(status.lastBackupStatus).toBe('failed');
    expect(status.lastError).toBeDefined();
    expect(writeAttempts).toBe(1);
  });

  // --------------------------------------------------------------------------
  // Boundary 6: An expired Drive token
  // --------------------------------------------------------------------------
  it('6. Expired Drive token: sets reconnect-needed banner and queues backup instead of failing silently', async () => {
    const repo = createMemoryRepository({
      version: 1,
      folders: [],
      decks: [
        {
          id: 'deck-1',
          name: 'Fixed Assets Accounting',
          cards: [],
          matchScores: [],
          createdAt: Date.now(),
          updatedAt: Date.now(),
          daily: { date: '2026-10-12', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
        },
      ],
      stats: { days: {} },
    });

    let reconnectTriggered = false;
    const expiredDriveDestination: BackupDestination = {
      id: 'drive',
      name: 'Google Drive',
      isAvailable: () => true,
      async writeBackup(): Promise<BackupWriteResult> {
        reconnectTriggered = true;
        return {
          success: false,
          id: '',
          error: 'Drive token expired (HTTP 401)',
        };
      },
    };

    const manager = new BackupManager({
      repository: repo,
      destinations: [expiredDriveDestination],
    });

    const backupResult = await manager.runBackup();
    expect(backupResult.success).toBe(false);

    const status = manager.getStatus();
    // One-tap reconnect banner flag must be set
    expect(status.reconnectNeeded).toBe(true);
    // Backups must be queued instead of failing silently
    expect(status.pendingQueueCount).toBeGreaterThan(0);
    expect(reconnectTriggered).toBe(true);
  });

  // --------------------------------------------------------------------------
  // Boundary 7: A deck with zero cards
  // --------------------------------------------------------------------------
  it('7. Deck with zero cards: exports valid CSV, creates valid snapshot, and restores intact', async () => {
    const emptyDeck: Deck = {
      id: 'deck-empty-1',
      name: 'Leases - IFRS 16 (Empty)',
      cards: [],
      matchScores: [],
      folderId: 'folder-fin',
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
      settings: { newPerDay: 25, reviewsPerDay: 60 },
      daily: { date: '2026-10-12', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    };

    const folder: Folder = {
      id: 'folder-fin',
      name: 'Financial Reporting',
      deckIds: ['deck-empty-1'],
      createdAt: new Date().toISOString(),
    };

    const repo = createMemoryRepository({
      version: 1,
      folders: [folder],
      decks: [emptyDeck],
      stats: { days: {} },
    });

    // CSV export of 0 cards generates standard header without error
    const csv = exportDeckToCsv(emptyDeck);
    expect(csv).toContain('Question,Answer');

    const manager = new BackupManager({ repository: repo });
    const backupRes = await manager.runBackup();
    expect(backupRes.success).toBe(true);

    const snapshot = backupRes.snapshot!;
    expect(snapshot.data.decks[0].cards.length).toBe(0);
    expect(snapshot.data.decks[0].name).toBe('Leases - IFRS 16 (Empty)');

    // Restore into a fresh repo
    const targetRepo = createMemoryRepository();
    const targetManager = new BackupManager({ repository: targetRepo });
    const restoreRes = await targetManager.restore(snapshot);

    expect(restoreRes.success).toBe(true);
    expect(targetRepo.getDecks().length).toBe(1);
    const restoredDeck = targetRepo.getDecks()[0];
    expect(restoredDeck.id).toBe('deck-empty-1');
    expect(restoredDeck.name).toBe('Leases - IFRS 16 (Empty)');
    expect(restoredDeck.cards.length).toBe(0);
    expect(restoredDeck.settings?.newPerDay).toBe(25);
    expect(restoredDeck.folderId).toBe('folder-fin');
  });

  // --------------------------------------------------------------------------
  // Boundary 8: A restore onto an empty device
  // --------------------------------------------------------------------------
  it('8. Restore onto an empty device: hydrates all decks, folders, cards and counters from Drive snapshot', async () => {
    // Brand new empty device repository
    const emptyDeviceRepo = createMemoryRepository({
      version: 1,
      folders: [],
      decks: [],
      stats: { days: {} },
    });

    // Cloud snapshot to restore
    const cloudSnapshot = buildSnapshot({
      version: 1,
      folders: [
        { id: 'f-tax', name: 'Taxation UK', deckIds: ['d-vat', 'd-ct'], createdAt: '2026-01-01' },
      ],
      decks: [
        {
          id: 'd-vat',
          folderId: 'f-tax',
          name: 'VAT & Output Tax',
          createdAt: 1700000000000,
          updatedAt: 1700000000000,
          matchScores: [],
          daily: { date: '2026-10-12', newDone: 5, reviewDone: 10, newBonus: 0, reviewBonus: 0 },
          cards: [
            {
              id: 'c-1',
              front: 'Standard rate of VAT in UK?',
              back: '20%',
              reps: 4,
              interval: 14,
              easeFactor: 2.5,
              state: 'learned',
              dueDate: '2026-10-26',
            },
          ],
        },
        {
          id: 'd-ct',
          folderId: 'f-tax',
          name: 'Corporation Tax',
          createdAt: 1700000000000,
          updatedAt: 1700000000000,
          matchScores: [],
          daily: { date: '2026-10-12', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
          cards: [],
        },
      ],
      stats: { days: { '2026-10-12': 15 } },
    });

    const manager = new BackupManager({ repository: emptyDeviceRepo });
    const restoreRes = await manager.restore(cloudSnapshot);

    expect(restoreRes.success).toBe(true);
    expect(restoreRes.restoredDeckCount).toBe(2);
    expect(restoreRes.restoredCardCount).toBe(1);

    // Repository now has full data
    expect(emptyDeviceRepo.getFolders().length).toBe(1);
    expect(emptyDeviceRepo.getFolders()[0].name).toBe('Taxation UK');
    expect(emptyDeviceRepo.getDecks().length).toBe(2);
    expect(emptyDeviceRepo.getCards('d-vat').length).toBe(1);
    expect(emptyDeviceRepo.getCards('d-vat')[0].front).toBe('Standard rate of VAT in UK?');
    expect(emptyDeviceRepo.getCards('d-vat')[0].back).toBe('20%');
    expect(emptyDeviceRepo.getStatsDays()['2026-10-12']).toBe(15);
  });
});
