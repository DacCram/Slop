import { describe, it, expect, beforeEach } from 'vitest';
import {
  recordImport,
  getImportHistory,
  undoImport,
  clearImportHistory,
  getImportEntry,
  type ImportHistoryEntry,
} from './history';
import type { Deck, SRSCard } from '../../types';

function createMockCard(id: string, front: string, back: string): SRSCard {
  return {
    id,
    front,
    back,
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-10-12',
    state: 'new',
  };
}

function createMockDeck(id: string, name: string, cards: SRSCard[]): Deck {
  return {
    id,
    name,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    cards,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-12', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
  };
}

import { setRepository, writeSetting } from '../repo';
import { createMemoryRepository } from '../repo/memoryRepository';
import { IMPORT_HISTORY_SETTING_KEY } from './history';

describe('Import History & 30-Day Undo Engine (history.ts)', () => {
  beforeEach(() => {
    setRepository(createMemoryRepository());
    clearImportHistory();
  });

  it('records a new deck import with byte-for-byte raw text and metadata', () => {
    const raw = 'What is IAS 38?,"Expense £1,200 immediately"\n';
    const entry = recordImport({
      rawText: raw,
      sourceName: 'accounting-sample.csv',
      delimiter: ',',
      deckId: 'deck-1',
      deckName: 'Accounting Basics',
      isNewDeck: true,
      addedCardIds: ['c1'],
      cardCount: 1,
    });

    expect(entry.id).toBeDefined();
    expect(entry.rawText).toBe(raw);
    expect(entry.isNewDeck).toBe(true);
    expect(entry.addedCardIds).toEqual(['c1']);

    const history = getImportHistory();
    expect(history).toHaveLength(1);
    expect(history[0].id).toBe(entry.id);
    expect(history[0].rawText).toBe(raw);
  });

  it('records an appended import with snapshot of previous cards', () => {
    const prevCards = [createMockCard('c0', 'Old Q', 'Old A')];
    const raw = 'New Q,"Dr Cash £100 | Cr Sales £100"\n';

    const entry = recordImport({
      rawText: raw,
      sourceName: 'pasted text',
      delimiter: ',',
      deckId: 'deck-existing',
      deckName: 'Existing Set',
      isNewDeck: false,
      addedCardIds: ['c1'],
      cardCount: 1,
      previousDeckState: {
        cards: prevCards,
      },
    });

    expect(entry.isNewDeck).toBe(false);
    expect(entry.previousDeckState?.cards).toEqual(prevCards);

    const fetched = getImportEntry(entry.id);
    expect(fetched?.previousDeckState?.cards).toHaveLength(1);
    expect(fetched?.previousDeckState?.cards[0].id).toBe('c0');
  });

  it('one-click undo restores previous state when import created a new deck', () => {
    let deletedDeckId: string | null = null;
    const mockStore = {
      deleteDeck: (id: string) => {
        deletedDeckId = id;
      },
      getDeck: (_id: string) => undefined,
      replaceDeckCards: (_deckId: string, _cards: SRSCard[]) => {},
    };

    const entry = recordImport({
      rawText: 'Q1,A1\n',
      sourceName: 'test.csv',
      delimiter: ',',
      deckId: 'deck-to-delete',
      deckName: 'New Set',
      isNewDeck: true,
      addedCardIds: ['c1'],
      cardCount: 1,
    });

    const success = undoImport(entry.id, mockStore as any);
    expect(success).toBe(true);
    expect(deletedDeckId).toBe('deck-to-delete');

    const updated = getImportEntry(entry.id);
    expect(updated?.undone).toBe(true);
    expect(updated?.undoneAt).toBeDefined();

    // Double undo should be rejected
    expect(undoImport(entry.id, mockStore as any)).toBe(false);
  });

  it('one-click undo restores previous cards exactly when import was appended', () => {
    const originalCards = [
      createMockCard('c1', 'Original 1', 'Answer 1'),
      createMockCard('c2', 'Original 2', 'Answer 2'),
    ];
    let replacedCards: SRSCard[] | null = null;

    const mockStore = {
      deleteDeck: (_id: string) => {},
      getDeck: (id: string) => {
        if (id === 'deck-append') {
          return createMockDeck('deck-append', 'Test Deck', [
            ...originalCards,
            createMockCard('c3', 'Added 3', 'Answer 3'),
          ]);
        }
        return undefined;
      },
      replaceDeckCards: (_deckId: string, cards: SRSCard[]) => {
        replacedCards = cards;
      },
    };

    const entry = recordImport({
      rawText: 'Added 3,Answer 3\n',
      sourceName: 'pasted text',
      delimiter: ',',
      deckId: 'deck-append',
      deckName: 'Test Deck',
      isNewDeck: false,
      addedCardIds: ['c3'],
      cardCount: 1,
      previousDeckState: {
        cards: originalCards,
      },
    });

    const success = undoImport(entry.id, mockStore as any);
    expect(success).toBe(true);
    expect(replacedCards).toEqual(originalCards);

    const updated = getImportEntry(entry.id);
    expect(updated?.undone).toBe(true);
  });

  it('automatically prunes entries older than 30 days while keeping valid ones', () => {
    const now = Date.now();
    const DAY_MS = 24 * 60 * 60 * 1000;

    // Entry 35 days ago (should be pruned)
    const oldEntry: ImportHistoryEntry = {
      id: 'old-1',
      timestamp: now - 35 * DAY_MS,
      rawText: 'Old,Text',
      sourceName: 'old.csv',
      delimiter: ',',
      deckId: 'd-old',
      deckName: 'Old Deck',
      isNewDeck: true,
      addedCardIds: ['c-old'],
      cardCount: 1,
    };

    // Entry 10 days ago (should be kept)
    const recentEntry: ImportHistoryEntry = {
      id: 'recent-1',
      timestamp: now - 10 * DAY_MS,
      rawText: 'Recent,Text',
      sourceName: 'recent.csv',
      delimiter: ',',
      deckId: 'd-recent',
      deckName: 'Recent Deck',
      isNewDeck: true,
      addedCardIds: ['c-recent'],
      cardCount: 1,
    };

    writeSetting(IMPORT_HISTORY_SETTING_KEY, JSON.stringify([oldEntry, recentEntry]));

    const history = getImportHistory(now);
    expect(history).toHaveLength(1);
    expect(history[0].id).toBe('recent-1');
  });

  it('handles corrupted localStorage payload gracefully without throwing', () => {
    writeSetting(IMPORT_HISTORY_SETTING_KEY, 'corrupted-json{invalid');
    const history = getImportHistory();
    expect(history).toEqual([]);

    // Recording new import after corruption succeeds
    recordImport({
      rawText: 'Q,A',
      sourceName: 'valid.csv',
      delimiter: ',',
      deckId: 'd1',
      deckName: 'Valid',
      isNewDeck: true,
      addedCardIds: ['c1'],
      cardCount: 1,
    });
    expect(getImportHistory()).toHaveLength(1);
  });
});
