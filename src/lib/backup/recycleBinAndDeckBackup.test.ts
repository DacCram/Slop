import { describe, expect, it, beforeEach } from 'vitest';
import { setRepository } from '../repo';
import { createMemoryRepository } from '../repo/memoryRepository';
import {
  RECYCLE_BIN_RETENTION_MS,
  emptyRecycleBin,
  getRecycleBinDaysRemaining,
  loadRecycleBin,
  moveDeckToRecycleBin,
  permanentlyDeleteFromRecycleBin,
  takeDeckFromRecycleBin,
} from './recycleBin';
import {
  MAX_SAVED_PER_DECK_BACKUPS,
  buildDeckBackupSnapshot,
  deleteDeckBackupPoint,
  listDeckBackupPoints,
  saveDeckBackupPoint,
} from './deckBackup';
import { verifySnapshot } from './snapshot';
import type { Deck, Folder } from '../../types';

function makeDeck(id: string, name: string, folderId?: string): Deck {
  return {
    id,
    name,
    folderId,
    createdAt: 1000,
    updatedAt: 2000,
    cards: [
      {
        id: `${id}-c1`,
        front: 'Question 1',
        back: 'Answer 1',
        reps: 4,
        interval: 15,
        easeFactor: 2.5,
        dueDate: '2026-11-20',
        state: 'review',
        lapses: 1,
      },
    ],
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-11-16', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
  };
}

describe('30-day Recycle Bin', () => {
  beforeEach(() => {
    setRepository(createMemoryRepository());
  });

  it('moves deleted deck to recycle bin with card progress and restores it before 30 days', () => {
    const deck = makeDeck('deck-w2', 'Chapter 3/4 (Week 2)', 'folder-ac116');
    const now = 1_700_000_000_000;

    moveDeckToRecycleBin(deck, 'AC116', now);
    const items = loadRecycleBin(now + 5 * 24 * 60 * 60 * 1000);
    expect(items).toHaveLength(1);
    expect(items[0].deck.id).toBe('deck-w2');
    expect(items[0].deck.cards[0].reps).toBe(4);
    expect(items[0].originalFolderName).toBe('AC116');
    expect(getRecycleBinDaysRemaining(items[0].expiresAt, now + 5 * 24 * 60 * 60 * 1000)).toBe(25);

    const taken = takeDeckFromRecycleBin('deck-w2', now + 5 * 24 * 60 * 60 * 1000);
    expect(taken?.deck.cards[0].dueDate).toBe('2026-11-20');
    expect(loadRecycleBin(now + 5 * 24 * 60 * 60 * 1000)).toHaveLength(0);
  });

  it('automatically expires items after 30 days', () => {
    const deck = makeDeck('deck-old', 'Old Deck');
    const now = 1_700_000_000_000;
    moveDeckToRecycleBin(deck, undefined, now);

    expect(loadRecycleBin(now + RECYCLE_BIN_RETENTION_MS - 1000)).toHaveLength(1);
    expect(loadRecycleBin(now + RECYCLE_BIN_RETENTION_MS)).toHaveLength(0);
  });

  it('supports permanent single delete and emptyRecycleBin', () => {
    const now = 1_700_000_000_000;
    moveDeckToRecycleBin(makeDeck('d1', 'Deck 1'), undefined, now);
    moveDeckToRecycleBin(makeDeck('d2', 'Deck 2'), undefined, now + 1000);

    permanentlyDeleteFromRecycleBin('d1', now + 2000);
    expect(loadRecycleBin(now + 2000).map((x) => x.deck.id)).toEqual(['d2']);

    emptyRecycleBin();
    expect(loadRecycleBin(now + 2000)).toHaveLength(0);
  });
});

describe('Specific Deck Backups', () => {
  beforeEach(() => {
    setRepository(createMemoryRepository());
  });

  it('builds a valid checksummed single-deck snapshot', () => {
    const deck = makeDeck('deck-1', 'AC116 Week 2', 'folder-ac116');
    const folder: Folder = {
      id: 'folder-ac116',
      name: 'AC116',
      deckIds: ['deck-1', 'deck-other'],
      createdAt: '2026-11-01',
    };

    const snap = buildDeckBackupSnapshot(deck, folder, 1_700_000_000_000);
    expect(verifySnapshot(snap)).toBe(true);
    expect(snap.data.decks).toHaveLength(1);
    expect(snap.data.decks[0].id).toBe('deck-1');
    expect(snap.data.decks[0].cards[0].reps).toBe(4);
    expect(snap.data.folders[0].deckIds).toEqual(['deck-1']);
  });

  it('saves up to MAX_SAVED_PER_DECK_BACKUPS per deck without affecting other decks', () => {
    const d1 = makeDeck('d1', 'Deck 1');
    const d2 = makeDeck('d2', 'Deck 2');
    const base = 1_700_000_000_000;

    for (let i = 0; i < MAX_SAVED_PER_DECK_BACKUPS + 2; i++) {
      saveDeckBackupPoint(d1, undefined, base + i * 1000);
    }
    const b2 = saveDeckBackupPoint(d2, undefined, base + 99_000);

    const d1Backups = listDeckBackupPoints('d1');
    const d2Backups = listDeckBackupPoints('d2');
    expect(d1Backups).toHaveLength(MAX_SAVED_PER_DECK_BACKUPS);
    expect(d2Backups).toHaveLength(1);
    expect(d2Backups[0].id).toBe(b2.id);

    deleteDeckBackupPoint(b2.id);
    expect(listDeckBackupPoints('d2')).toHaveLength(0);
    expect(listDeckBackupPoints('d1')).toHaveLength(MAX_SAVED_PER_DECK_BACKUPS);
  });
});
