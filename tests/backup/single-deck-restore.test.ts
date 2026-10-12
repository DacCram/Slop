/**
 * tests/backup/single-deck-restore.test.ts
 *
 * Verifies reference integrity when restoring a single deck from a snapshot:
 * 1. Bidirectional reference consistency: folder.deckIds and deck.folderId stay in sync.
 * 2. Old folder must remove the restored deck ID if the deck changed folders.
 * 3. Target folder must add the restored deck ID.
 * 4. Restored folders from candidate must NEVER contain ghost deck IDs (decks not present in repo).
 * 5. Restoring a deck referencing a non-existent folder must not create a dangling reference.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { createMemoryRepository } from '../../src/lib/repo/memoryRepository';
import { buildSnapshot } from '../../src/lib/backup/snapshot';
import { BackupManager } from '../../src/lib/backup/manager';
import type { Deck, Folder } from '../../src/types';

describe('Single-Deck Restore Reference Integrity', () => {
  beforeEach(() => {
    (globalThis as any).indexedDB = new IDBFactory();
  });

  it('restoring one deck reconciles folder.deckIds and removes deck from old folder', async () => {
    // Live app state:
    // Deck d1 is currently in Folder f1.
    // Folder f2 exists with no decks.
    const liveFolder1: Folder = { id: 'f1', name: 'Taxation UK', deckIds: ['d1'], createdAt: '2026-01-01' };
    const liveFolder2: Folder = { id: 'f2', name: 'Auditing', deckIds: [], createdAt: '2026-01-01' };

    const liveDeck1: Deck = {
      id: 'd1',
      name: 'VAT & Output Tax',
      folderId: 'f1',
      cards: [],
      matchScores: [],
      createdAt: 1000,
      updatedAt: 1000,
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: '2026-10-12', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    };

    const liveDeck2: Deck = {
      id: 'd2',
      name: 'Corporation Tax',
      folderId: 'f1',
      cards: [],
      matchScores: [],
      createdAt: 1000,
      updatedAt: 1000,
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: '2026-10-12', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    };
    liveFolder1.deckIds = ['d1', 'd2'];

    const repo = createMemoryRepository({
      version: 1,
      folders: [liveFolder1, liveFolder2],
      decks: [liveDeck1, liveDeck2],
      stats: { days: {} },
    });

    // In the candidate backup:
    // d1 was in Folder f2 (Auditing), not f1!
    // And candidate f2 had d1 and ghost decks ('d-ghost-1', 'd-ghost-2').
    const candidateSnapshot = buildSnapshot({
      version: 1,
      folders: [
        { id: 'f1', name: 'Taxation UK', deckIds: ['d2'], createdAt: '2026-01-01' },
        { id: 'f2', name: 'Auditing', deckIds: ['d1', 'd-ghost-1', 'd-ghost-2'], createdAt: '2026-01-01' },
      ],
      decks: [
        {
          ...liveDeck1,
          folderId: 'f2',
          cards: [{ id: 'c1', front: 'Audit risk model?', back: 'IR x CR x DR', reps: 1, interval: 1, easeFactor: 2.5, state: 'learning', dueDate: '2026-10-13' }],
        },
      ],
      stats: { days: {} },
    });

    const manager = new BackupManager({ repository: repo });
    const restoreRes = await manager.restore(candidateSnapshot, { deckId: 'd1' });

    expect(restoreRes.success).toBe(true);

    const updatedFolders = repo.getFolders();
    const updatedDecks = repo.getDecks();

    const f1 = updatedFolders.find((f) => f.id === 'f1')!;
    const f2 = updatedFolders.find((f) => f.id === 'f2')!;
    const d1 = updatedDecks.find((d) => d.id === 'd1')!;

    // Invariant 1: d1 is now in f2
    expect(d1.folderId).toBe('f2');

    // Invariant 2: Old folder f1 must no longer contain d1 in its deckIds
    expect(f1.deckIds).not.toContain('d1');
    expect(f1.deckIds).toContain('d2');

    // Invariant 3: Target folder f2 must contain d1 in its deckIds
    expect(f2.deckIds).toContain('d1');

    // Invariant 4: No folder may contain ghost deck IDs that do not exist in repo.getDecks()
    const allDeckIds = new Set(updatedDecks.map((d) => d.id));
    for (const folder of updatedFolders) {
      for (const id of folder.deckIds) {
        expect(allDeckIds.has(id)).toBe(true);
      }
    }
  });

  it('restoring a deck when its folder does not exist in live repo cleans ghost deckIds and avoids dangling references', async () => {
    const liveDeck: Deck = {
      id: 'd-live',
      name: 'Financial Accounting',
      cards: [],
      matchScores: [],
      createdAt: 1000,
      updatedAt: 1000,
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: '2026-10-12', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    };

    const repo = createMemoryRepository({
      version: 1,
      folders: [],
      decks: [liveDeck],
      stats: { days: {} },
    });

    // Candidate has a new folder f-new with d-target and ghost deck 'd-not-restored'
    const candidateSnapshot = buildSnapshot({
      version: 1,
      folders: [
        { id: 'f-new', name: 'New Course', deckIds: ['d-target', 'd-not-restored'], createdAt: '2026-01-01' },
      ],
      decks: [
        {
          id: 'd-target',
          name: 'Target Deck',
          folderId: 'f-new',
          cards: [],
          matchScores: [],
          createdAt: 1000,
          updatedAt: 1000,
          settings: { newPerDay: 20, reviewsPerDay: 50 },
          daily: { date: '2026-10-12', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
        },
      ],
      stats: { days: {} },
    });

    const manager = new BackupManager({ repository: repo });
    const restoreRes = await manager.restore(candidateSnapshot, { deckId: 'd-target' });

    expect(restoreRes.success).toBe(true);

    const updatedFolders = repo.getFolders();
    const updatedDecks = repo.getDecks();

    const fNew = updatedFolders.find((f) => f.id === 'f-new');
    expect(fNew).toBeDefined();

    // Must contain d-target
    expect(fNew!.deckIds).toContain('d-target');
    // Must NOT contain d-not-restored because it does not exist in the database!
    expect(fNew!.deckIds).not.toContain('d-not-restored');

    // Reference consistency across all folders
    const allDeckIds = new Set(updatedDecks.map((d) => d.id));
    for (const folder of updatedFolders) {
      for (const id of folder.deckIds) {
        expect(allDeckIds.has(id)).toBe(true);
      }
    }
  });

  it('restoring a deck whose folder was deleted everywhere clears dangling folderId instead of creating orphan reference', async () => {
    const liveDeck: Deck = {
      id: 'd1',
      name: 'Standalone Deck',
      cards: [],
      matchScores: [],
      createdAt: 1000,
      updatedAt: 1000,
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: '2026-10-12', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    };

    const repo = createMemoryRepository({
      version: 1,
      folders: [],
      decks: [liveDeck],
      stats: { days: {} },
    });

    // Candidate has target deck pointing to folder 'f-deleted' which is NOT in candidate folders
    const candidateSnapshot = buildSnapshot({
      version: 1,
      folders: [], // empty folders
      decks: [
        {
          id: 'd1',
          name: 'Standalone Deck',
          folderId: 'f-deleted', // non-existent folder
          cards: [],
          matchScores: [],
          createdAt: 1000,
          updatedAt: 1000,
          settings: { newPerDay: 20, reviewsPerDay: 50 },
          daily: { date: '2026-10-12', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
        },
      ],
      stats: { days: {} },
    });

    const manager = new BackupManager({ repository: repo });
    const restoreRes = await manager.restore(candidateSnapshot, { deckId: 'd1' });

    expect(restoreRes.success).toBe(true);

    const restoredDeck = repo.getDecks().find((d) => d.id === 'd1')!;
    // Must not have dangling folderId pointing to a non-existent folder
    expect(restoredDeck.folderId).toBeUndefined();
  });
});
