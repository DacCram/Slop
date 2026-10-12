import { describe, expect, it } from 'vitest';
import { createHLC, formatHLC } from './hlc';
import type {
  SyncCardRecord,
  SyncDeckRecord,
  SyncFolderRecord,
  SyncReviewLogRecord,
  SyncChangeset,
} from './types';
import {
  mergeCard,
  mergeDeck,
  mergeFolder,
  mergeChangesets,
  computeChangeset,
  applyChangeset,
  createEmptyState,
} from './merge';

function mockHLC(millis: number, counter: number = 0, nodeId: string = 'dev-1'): string {
  return formatHLC(createHLC(nodeId, millis, counter));
}

function mockCard(id: string = 'card-1', deckId: string = 'deck-1'): SyncCardRecord {
  return {
    id,
    deckId,
    updatedAt: mockHLC(1000),
    deleted: false,
    front: 'Original Front',
    back: 'Original Back',
    tags: ['tag1'],
    contentUpdatedAt: mockHLC(1000),
    starred: false,
    hidden: false,
    flagsUpdatedAt: mockHLC(1000),
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-10-12',
    state: 'new',
    lapses: 0,
  };
}

function mockDeck(id: string = 'deck-1'): SyncDeckRecord {
  return {
    id,
    updatedAt: mockHLC(1000),
    deleted: false,
    name: 'Accounting 101',
    nameUpdatedAt: mockHLC(1000),
    folderIdUpdatedAt: mockHLC(1000),
    settings: {
      newPerDay: 20,
      newPerDayUpdatedAt: mockHLC(1000),
      reviewsPerDay: 50,
      reviewsPerDayUpdatedAt: mockHLC(1000),
    },
  };
}

function mockFolder(id: string = 'folder-1'): SyncFolderRecord {
  return {
    id,
    updatedAt: mockHLC(1000),
    deleted: false,
    name: 'Finance Course',
    nameUpdatedAt: mockHLC(1000),
    settings: {
      newPerDay: 30,
      newPerDayUpdatedAt: mockHLC(1000),
    },
  };
}

describe('Sync Core Merge Engine', () => {
  describe('mergeCard (Domain Decoupling & LWW)', () => {
    it('preserves concurrent content edit and star flag toggle', () => {
      const base = mockCard('card-1');

      // Device A edits question and answer at t=1500
      const deviceA: SyncCardRecord = {
        ...base,
        front: 'Updated Question A',
        back: 'Updated Answer A',
        contentUpdatedAt: mockHLC(1500, 0, 'dev-a'),
        updatedAt: mockHLC(1500, 0, 'dev-a'),
      };

      // Device B stars the card at t=1600 without touching text
      const deviceB: SyncCardRecord = {
        ...base,
        starred: true,
        flagsUpdatedAt: mockHLC(1600, 0, 'dev-b'),
        updatedAt: mockHLC(1600, 0, 'dev-b'),
      };

      const mergedAB = mergeCard(deviceA, deviceB);
      const mergedBA = mergeCard(deviceB, deviceA);

      // Both must converge to the exact same record
      expect(mergedAB).toEqual(mergedBA);
      // Device A won the content update
      expect(mergedAB.front).toBe('Updated Question A');
      expect(mergedAB.back).toBe('Updated Answer A');
      // Device B won the flags update
      expect(mergedAB.starred).toBe(true);
    });

    it('resolves edit vs delete races correctly', () => {
      const base = mockCard('card-1');

      // Case 1: Edit happens AFTER delete -> Edit resurrects
      const deletedEarly: SyncCardRecord = {
        ...base,
        deleted: true,
        deletedAt: mockHLC(1200, 0, 'dev-a'),
        updatedAt: mockHLC(1200, 0, 'dev-a'),
      };
      const editedLater: SyncCardRecord = {
        ...base,
        front: 'Revived question',
        contentUpdatedAt: mockHLC(1500, 0, 'dev-b'),
        updatedAt: mockHLC(1500, 0, 'dev-b'),
      };

      const res1 = mergeCard(deletedEarly, editedLater);
      expect(res1.deleted).toBe(false);
      expect(res1.front).toBe('Revived question');

      // Case 2: Delete happens AFTER edit -> Delete wins
      const editedEarly: SyncCardRecord = {
        ...base,
        front: 'Early question',
        contentUpdatedAt: mockHLC(1100, 0, 'dev-b'),
        updatedAt: mockHLC(1100, 0, 'dev-b'),
      };
      const deletedLater: SyncCardRecord = {
        ...base,
        deleted: true,
        deletedAt: mockHLC(1300, 0, 'dev-a'),
        updatedAt: mockHLC(1300, 0, 'dev-a'),
      };

      const res2 = mergeCard(editedEarly, deletedLater);
      expect(res2.deleted).toBe(true);
    });

    it('honors explicit undelete / restoration', () => {
      const base = mockCard('card-1');
      const deleted: SyncCardRecord = {
        ...base,
        deleted: true,
        deletedAt: mockHLC(1200, 0, 'dev-a'),
        updatedAt: mockHLC(1200, 0, 'dev-a'),
      };

      // User clicked Undelete at t=1400
      const restored: SyncCardRecord = {
        ...base,
        deleted: false,
        updatedAt: mockHLC(1400, 0, 'dev-a'),
      };

      const res = mergeCard(deleted, restored);
      expect(res.deleted).toBe(false);
    });
  });

  describe('mergeDeck & mergeFolder (Hierarchy & Per-Key Settings)', () => {
    it('merges deck settings with per-key LWW', () => {
      const base = mockDeck('deck-1');

      // Device A changes newPerDay at t=1200
      const devA: SyncDeckRecord = {
        ...base,
        settings: {
          ...base.settings,
          newPerDay: 50,
          newPerDayUpdatedAt: mockHLC(1200, 0, 'dev-a'),
        },
        updatedAt: mockHLC(1200, 0, 'dev-a'),
      };

      // Device B changes reviewsPerDay at t=1300
      const devB: SyncDeckRecord = {
        ...base,
        settings: {
          ...base.settings,
          reviewsPerDay: 150,
          reviewsPerDayUpdatedAt: mockHLC(1300, 0, 'dev-b'),
        },
        updatedAt: mockHLC(1300, 0, 'dev-b'),
      };

      const merged = mergeDeck(devA, devB);
      expect(merged.settings.newPerDay).toBe(50);
      expect(merged.settings.reviewsPerDay).toBe(150);
    });

    it('resolves deck folder move with LWW', () => {
      const base = mockDeck('deck-1');

      const moveA: SyncDeckRecord = {
        ...base,
        folderId: 'folder-a',
        folderIdUpdatedAt: mockHLC(1100, 0, 'dev-a'),
        updatedAt: mockHLC(1100, 0, 'dev-a'),
      };

      const moveB: SyncDeckRecord = {
        ...base,
        folderId: 'folder-b',
        folderIdUpdatedAt: mockHLC(1400, 0, 'dev-b'),
        updatedAt: mockHLC(1400, 0, 'dev-b'),
      };

      const merged = mergeDeck(moveA, moveB);
      expect(merged.folderId).toBe('folder-b');
    });

    it('merges folder name and settings with LWW', () => {
      const base = mockFolder('folder-1');
      const folderA: SyncFolderRecord = {
        ...base,
        name: 'Updated Name A',
        nameUpdatedAt: mockHLC(1300, 0, 'dev-a'),
        updatedAt: mockHLC(1300, 0, 'dev-a'),
      };
      const folderB: SyncFolderRecord = {
        ...base,
        settings: {
          newPerDay: 40,
          newPerDayUpdatedAt: mockHLC(1400, 0, 'dev-b'),
        },
        updatedAt: mockHLC(1400, 0, 'dev-b'),
      };

      const merged = mergeFolder(folderA, folderB);
      expect(merged.name).toBe('Updated Name A');
      expect(merged.settings?.newPerDay).toBe(40);
    });
  });

  describe('applyChangeset (State Application, Review Replay & Deck Resurrection)', () => {
    it('resurrects deck if active cards were added after deck deletion', () => {
      const state = createEmptyState('dev-local');

      // Add a deleted deck at t=1000
      const deletedDeck: SyncDeckRecord = {
        ...mockDeck('deck-x'),
        deleted: true,
        deletedAt: mockHLC(1000, 0, 'dev-remote'),
        updatedAt: mockHLC(1000, 0, 'dev-remote'),
      };
      state.decks.set(deletedDeck.id, deletedDeck);

      // Incoming changeset has a card created in deck-x at t=1500
      const activeCard: SyncCardRecord = {
        ...mockCard('card-x', 'deck-x'),
        contentUpdatedAt: mockHLC(1500, 0, 'dev-remote'),
        updatedAt: mockHLC(1500, 0, 'dev-remote'),
      };

      const changeset: SyncChangeset = {
        schemaVersion: 1,
        clientCursor: { hlc: mockHLC(1500, 0, 'dev-remote'), wallTime: 1500 },
        folders: [],
        decks: [],
        cards: [activeCard],
        reviewLogs: [],
      };

      const result = applyChangeset(state, changeset);
      const deckAfter = result.state.decks.get('deck-x');

      // Non-negotiable: Deck is resurrected so user card is never lost!
      expect(deckAfter?.deleted).toBe(false);
      expect(result.appliedCounts.resurrectedDecks).toBe(1);
    });

    it('applies changeset idempotently', () => {
      const state = createEmptyState('dev-local');
      const card = mockCard('card-1');
      const changeset: SyncChangeset = {
        schemaVersion: 1,
        clientCursor: { hlc: mockHLC(1200, 0, 'dev-a'), wallTime: 1200 },
        folders: [],
        decks: [mockDeck('deck-1')],
        cards: [card],
        reviewLogs: [],
      };

      const firstPass = applyChangeset(state, changeset);
      const secondPass = applyChangeset(firstPass.state, changeset);

      expect(secondPass.state.cards.get('card-1')).toEqual(firstPass.state.cards.get('card-1'));
      expect(secondPass.state.decks.get('deck-1')).toEqual(firstPass.state.decks.get('deck-1'));
    });

    it('computes delta changeset accurately based on cursor', () => {
      const state = createEmptyState('dev-local');
      const oldCard = { ...mockCard('c1'), updatedAt: mockHLC(1000) };
      const newCard = { ...mockCard('c2'), updatedAt: mockHLC(2000) };

      state.cards.set('c1', oldCard);
      state.cards.set('c2', newCard);

      const delta = computeChangeset(state, { hlc: mockHLC(1500), wallTime: 1500 });
      expect(delta.cards.map((c) => c.id)).toEqual(['c2']);
    });

    it('re-projects card scheduling when incoming changeset includes new review logs', () => {
      const state = createEmptyState('dev-local');
      const card = mockCard('card-1');
      state.cards.set('card-1', card);

      const t1 = 1791802800000;
      const reviewLog: SyncReviewLogRecord = {
        id: 'log-1',
        cardId: 'card-1',
        reviewedAt: t1,
        rating: 3, // Good
        interval: 1,
        easeFactor: 2.5,
        stateBefore: 'new',
        hlc: mockHLC(1200),
      };

      const changeset: SyncChangeset = {
        schemaVersion: 1,
        clientCursor: { hlc: mockHLC(1200), wallTime: 1200 },
        folders: [],
        decks: [],
        cards: [],
        reviewLogs: [reviewLog],
      };

      const result = applyChangeset(state, changeset);
      const cardAfter = result.state.cards.get('card-1');

      expect(cardAfter?.reps).toBe(1);
      expect(cardAfter?.interval).toBe(1);
      expect(cardAfter?.state).toBe('review');
      expect(cardAfter?.lastReplayedReviewId).toBe('log-1');
      expect(result.appliedCounts.cardsReplayed).toBe(1);
    });

    it('mergeChangesets is commutative (A ⊕ B === B ⊕ A)', () => {
      const cardA = { ...mockCard('c1'), front: 'Question A', contentUpdatedAt: mockHLC(1100, 0, 'a') };
      const cardB = { ...mockCard('c1'), front: 'Question B', contentUpdatedAt: mockHLC(1200, 0, 'b') };

      const csA: SyncChangeset = {
        schemaVersion: 1,
        clientCursor: { hlc: mockHLC(1100, 0, 'a'), wallTime: 1100 },
        folders: [],
        decks: [],
        cards: [cardA],
        reviewLogs: [],
      };

      const csB: SyncChangeset = {
        schemaVersion: 1,
        clientCursor: { hlc: mockHLC(1200, 0, 'b'), wallTime: 1200 },
        folders: [],
        decks: [],
        cards: [cardB],
        reviewLogs: [],
      };

      const mergedAB = mergeChangesets(csA, csB);
      const mergedBA = mergeChangesets(csB, csA);

      expect(mergedAB.cards).toEqual(mergedBA.cards);
      expect(mergedAB.clientCursor).toEqual(mergedBA.clientCursor);
    });
  });
});
