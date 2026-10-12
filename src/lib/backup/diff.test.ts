import { describe, it, expect } from 'vitest';
import type { Deck, Folder, SRSCard } from '../../types';
import { diffSnapshot, type SnapshotDataInput } from './diff';

function makeCard(id: string, front: string = 'Q', back: string = 'A', overrides: Partial<SRSCard> = {}): SRSCard {
  return {
    id,
    front,
    back,
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-10-12',
    state: 'new',
    ...overrides,
  };
}

function makeDeck(id: string, name: string, cards: SRSCard[] = [], folderId?: string): Deck {
  return {
    id,
    name,
    folderId,
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    cards,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-12', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
  };
}

describe('Snapshot Diff Preview (diff.ts)', () => {
  describe('Identical Data Baseline', () => {
    it('returns zero differences when snapshot and current data are identical', () => {
      const cards = [makeCard('c1'), makeCard('c2')];
      const decks = [makeDeck('d1', 'Accounting 101', cards)];
      const folders: Folder[] = [{ id: 'f1', name: 'Finance', deckIds: ['d1'], createdAt: '2026-10-12' }];

      const diff = diffSnapshot({ decks, folders }, { decks, folders });

      expect(diff.counts.addedCards).toBe(0);
      expect(diff.counts.removedCards).toBe(0);
      expect(diff.counts.changedCards).toBe(0);
      expect(diff.counts.unchangedCards).toBe(2);
      expect(diff.counts.movedDecks).toBe(0);
      expect(diff.counts.deletedDecks).toBe(0);
      expect(diff.counts.emptyDecks).toBe(0);

      expect(diff.decks).toHaveLength(1);
      expect(diff.decks[0].addedCardIds).toEqual([]);
      expect(diff.decks[0].removedCardIds).toEqual([]);
      expect(diff.decks[0].changedCardIds).toEqual([]);
      expect(diff.decks[0].unchangedCardIds).toEqual(['c1', 'c2']);
    });
  });

  describe('Card Additions, Removals, and Changes', () => {
    it('detects added cards in current data that were not in snapshot', () => {
      const snapDecks = [makeDeck('d1', 'Taxation', [makeCard('c1')])];
      const curDecks = [makeDeck('d1', 'Taxation', [makeCard('c1'), makeCard('c2'), makeCard('c3')])];

      const diff = diffSnapshot({ decks: snapDecks }, { decks: curDecks });

      expect(diff.counts.addedCards).toBe(2);
      expect(diff.counts.unchangedCards).toBe(1);
      expect(diff.decks[0].addedCardIds).toEqual(['c2', 'c3']);
      expect(diff.decks[0].counts.added).toBe(2);
      expect(diff.decks[0].counts.unchanged).toBe(1);
    });

    it('detects removed cards in current data that exist in snapshot', () => {
      const snapDecks = [makeDeck('d1', 'Auditing', [makeCard('c1'), makeCard('c2')])];
      const curDecks = [makeDeck('d1', 'Auditing', [makeCard('c1')])];

      const diff = diffSnapshot({ decks: snapDecks }, { decks: curDecks });

      expect(diff.counts.removedCards).toBe(1);
      expect(diff.counts.unchangedCards).toBe(1);
      expect(diff.decks[0].removedCardIds).toEqual(['c2']);
      expect(diff.decks[0].counts.removed).toBe(1);
    });

    it('detects changed cards when front, back, scheduling or tags are modified', () => {
      const cardSnap = makeCard('c1', 'Dr Cash £100', 'Cr Capital £100', { interval: 1, easeFactor: 2.5 });
      const cardCur = makeCard('c1', 'Dr Cash £150', 'Cr Capital £150', { interval: 5, easeFactor: 2.6 });

      const snapDecks = [makeDeck('d1', 'Journals', [cardSnap])];
      const curDecks = [makeDeck('d1', 'Journals', [cardCur])];

      const diff = diffSnapshot({ decks: snapDecks }, { decks: curDecks });

      expect(diff.counts.changedCards).toBe(1);
      expect(diff.counts.unchangedCards).toBe(0);
      expect(diff.decks[0].changedCardIds).toEqual(['c1']);
      expect(diff.decks[0].counts.changed).toBe(1);
    });
  });

  describe('Moved Decks', () => {
    it('detects when a deck has been moved to a different folder', () => {
      const snapDecks = [makeDeck('d1', 'Cost Accounting', [], 'f-old')];
      const curDecks = [makeDeck('d1', 'Cost Accounting', [], 'f-new')];

      const diff = diffSnapshot({ decks: snapDecks }, { decks: curDecks });

      expect(diff.counts.movedDecks).toBe(1);
      expect(diff.movedDecks).toEqual([
        {
          deckId: 'd1',
          deckName: 'Cost Accounting',
          snapshotFolderId: 'f-old',
          currentFolderId: 'f-new',
        },
      ]);
    });

    it('detects when a deck is moved from a folder to root or vice-versa', () => {
      const snapDecks = [makeDeck('d1', 'Deck Root', [], undefined), makeDeck('d2', 'Deck In Folder', [], 'f1')];
      const curDecks = [makeDeck('d1', 'Deck Root', [], 'f2'), makeDeck('d2', 'Deck In Folder', [], undefined)];

      const diff = diffSnapshot({ decks: snapDecks }, { decks: curDecks });

      expect(diff.counts.movedDecks).toBe(2);
      expect(diff.movedDecks).toContainEqual({
        deckId: 'd1',
        deckName: 'Deck Root',
        snapshotFolderId: undefined,
        currentFolderId: 'f2',
      });
      expect(diff.movedDecks).toContainEqual({
        deckId: 'd2',
        deckName: 'Deck In Folder',
        snapshotFolderId: 'f1',
        currentFolderId: undefined,
      });
    });
  });

  describe('Deleted and Added Decks', () => {
    it('detects deleted decks present in snapshot but missing from current data', () => {
      const snapDecks = [
        makeDeck('d1', 'Kept Deck', [makeCard('c1')]),
        makeDeck('d2', 'Deleted Deck', [makeCard('c2'), makeCard('c3')], 'f1'),
      ];
      const curDecks = [makeDeck('d1', 'Kept Deck', [makeCard('c1')])];

      const diff = diffSnapshot({ decks: snapDecks }, { decks: curDecks });

      expect(diff.counts.deletedDecks).toBe(1);
      expect(diff.deletedDecks).toEqual([
        {
          deckId: 'd2',
          deckName: 'Deleted Deck',
          cardCount: 2,
          folderId: 'f1',
        },
      ]);
      // Cards in deleted deck are counted as removed overall and listed under deck
      expect(diff.counts.removedCards).toBe(2);
      const d2Diff = diff.decks.find((d) => d.deckId === 'd2');
      expect(d2Diff?.removedCardIds).toEqual(['c2', 'c3']);
    });

    it('detects added decks present in current data but missing from snapshot', () => {
      const snapDecks = [makeDeck('d1', 'Existing Deck', [makeCard('c1')])];
      const curDecks = [
        makeDeck('d1', 'Existing Deck', [makeCard('c1')]),
        makeDeck('d2', 'New Deck', [makeCard('c2')], 'f2'),
      ];

      const diff = diffSnapshot({ decks: snapDecks }, { decks: curDecks });

      expect(diff.counts.addedDecks).toBe(1);
      expect(diff.addedDecks).toEqual([
        {
          deckId: 'd2',
          deckName: 'New Deck',
          cardCount: 1,
          folderId: 'f2',
        },
      ]);
      expect(diff.counts.addedCards).toBe(1);
      const d2Diff = diff.decks.find((d) => d.deckId === 'd2');
      expect(d2Diff?.addedCardIds).toEqual(['c2']);
    });
  });

  describe('Empty Decks', () => {
    it('detects empty decks in snapshot, current, and both', () => {
      const snapDecks = [
        makeDeck('d-empty-both', 'Empty in both', []),
        makeDeck('d-empty-snap', 'Empty in snapshot', []),
        makeDeck('d-had-cards', 'Had cards in snap', [makeCard('c1')]),
      ];
      const curDecks = [
        makeDeck('d-empty-both', 'Empty in both', []),
        makeDeck('d-empty-snap', 'Empty in snapshot', [makeCard('c2')]),
        makeDeck('d-had-cards', 'Had cards in snap', []),
      ];

      const diff = diffSnapshot({ decks: snapDecks }, { decks: curDecks });

      expect(diff.counts.emptyDecks).toBe(3);
      expect(diff.emptyDecks).toContainEqual({
        deckId: 'd-empty-both',
        deckName: 'Empty in both',
        source: 'both',
      });
      expect(diff.emptyDecks).toContainEqual({
        deckId: 'd-empty-snap',
        deckName: 'Empty in snapshot',
        source: 'snapshot',
      });
      expect(diff.emptyDecks).toContainEqual({
        deckId: 'd-had-cards',
        deckName: 'Had cards in snap',
        source: 'current',
      });
    });
  });

  describe('Edge Cases and Compatibility', () => {
    it('handles completely empty datasets (zero decks, zero cards) without errors', () => {
      const diff = diffSnapshot({ decks: [] }, { decks: [] });

      expect(diff.counts).toEqual({
        addedCards: 0,
        removedCards: 0,
        changedCards: 0,
        unchangedCards: 0,
        movedDecks: 0,
        deletedDecks: 0,
        addedDecks: 0,
        emptyDecks: 0,
      });
      expect(diff.decks).toEqual([]);
      expect(diff.movedDecks).toEqual([]);
      expect(diff.deletedDecks).toEqual([]);
      expect(diff.emptyDecks).toEqual([]);
    });

    it('accepts full Snapshot objects with .data envelope as input', () => {
      const snapshot: SnapshotDataInput = {
        id: 'snap-1',
        createdAt: 1700000000000,
        schemaVersion: 1,
        checksum: 'abc123',
        data: {
          version: 1,
          folders: [],
          decks: [makeDeck('d1', 'Test', [makeCard('c1')])],
        },
      };
      const current = {
        decks: [makeDeck('d1', 'Test', [makeCard('c1')])],
      };

      const diff = diffSnapshot(snapshot, current);
      expect(diff.counts.unchangedCards).toBe(1);
    });

    it('provides restore preview aliases (cardsToRestore and cardsAddedSinceBackup)', () => {
      const snapDecks = [makeDeck('d1', 'Tax', [makeCard('c-old')])];
      const curDecks = [makeDeck('d1', 'Tax', [makeCard('c-new')])];

      const diff = diffSnapshot({ decks: snapDecks }, { decks: curDecks });

      // c-old was in snapshot, removed from current -> cards to restore
      expect(diff.decks[0].toRestoreCardIds).toEqual(['c-old']);
      expect(diff.cardsToRestore).toEqual(['c-old']);

      // c-new is in current, not in snapshot -> cards added since backup
      expect(diff.decks[0].addedSinceSnapshotCardIds).toEqual(['c-new']);
      expect(diff.cardsAddedSinceBackup).toEqual(['c-new']);
    });

    it('detects card moved across decks as removed from source and added to destination', () => {
      const cardX = makeCard('c-transfer', 'Q', 'A');
      const snapDecks = [
        makeDeck('d1', 'Source Deck', [cardX]),
        makeDeck('d2', 'Target Deck', []),
      ];
      const curDecks = [
        makeDeck('d1', 'Source Deck', []),
        makeDeck('d2', 'Target Deck', [cardX]),
      ];

      const diff = diffSnapshot({ decks: snapDecks }, { decks: curDecks });

      const d1Diff = diff.decks.find((d) => d.deckId === 'd1');
      const d2Diff = diff.decks.find((d) => d.deckId === 'd2');

      expect(d1Diff?.removedCardIds).toEqual(['c-transfer']);
      expect(d2Diff?.addedCardIds).toEqual(['c-transfer']);
      expect(diff.counts.removedCards).toBe(1);
      expect(diff.counts.addedCards).toBe(1);
    });

    it('detects subtle metadata changes (starred, lapses, history) that naive comparisons would miss', () => {
      const cardBase = makeCard('c1', 'Question', 'Answer', { starred: false, lapses: 0 });
      const cardUpdated = makeCard('c1', 'Question', 'Answer', {
        starred: true,
        lapses: 1,
        history: [{ t: 1700000000000, r: 1, ivl: 0, ef: 2.3, s: 'learning' }],
      });

      const snapDecks = [makeDeck('d1', 'Deck', [cardBase])];
      const curDecks = [makeDeck('d1', 'Deck', [cardUpdated])];

      const diff = diffSnapshot({ decks: snapDecks }, { decks: curDecks });

      expect(diff.decks[0].changedCardIds).toEqual(['c1']);
      expect(diff.counts.changedCards).toBe(1);
      expect(diff.counts.unchangedCards).toBe(0);
    });
  });
});
