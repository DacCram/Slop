/**
 * src/lib/import/history.ts
 *
 * Import History and 30-Day Undo Engine.
 * Stores raw pasted text and import metadata so every import can be:
 * 1. Reopened (view raw input, parse options, statistics)
 * 2. Re-run (re-import into active deck or new deck)
 * 3. Undone with 1-click restoring exact previous state (pruned after 30 days)
 *
 * All data access routes through the repository interface (readSetting / writeSetting).
 */

import type { SRSCard, Deck } from '../../types';
import { readSetting, writeSetting } from '../repo';

export interface ImportHistoryEntry {
  id: string;
  timestamp: number;
  rawText: string;
  sourceName: string;
  delimiter: string;
  deckId: string;
  deckName: string;
  cardCount: number;
  isNewDeck: boolean;
  addedCardIds: string[];
  previousDeckState?: {
    cards: SRSCard[];
  };
  undone?: boolean;
  undoneAt?: number;
}

export const IMPORT_HISTORY_SETTING_KEY = 'recall.import_history.v1';
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

function generateId(): string {
  return `imp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function readStoredHistory(): ImportHistoryEntry[] {
  try {
    const raw = readSetting(IMPORT_HISTORY_SETTING_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed;
  } catch {
    return [];
  }
}

function writeStoredHistory(entries: ImportHistoryEntry[]): void {
  try {
    writeSetting(IMPORT_HISTORY_SETTING_KEY, JSON.stringify(entries));
  } catch (err) {
    console.error('Failed to save import history via repository setting:', err);
  }
}

/**
 * Prunes entries older than 30 days from history.
 */
export function pruneExpiredImportHistory(now = Date.now()): ImportHistoryEntry[] {
  const current = readStoredHistory();
  const valid = current.filter((entry) => now - entry.timestamp <= THIRTY_DAYS_MS);
  if (valid.length !== current.length) {
    writeStoredHistory(valid);
  }
  return valid;
}

/**
 * Returns full import history list, auto-pruning expired entries.
 */
export function getImportHistory(now = Date.now()): ImportHistoryEntry[] {
  return pruneExpiredImportHistory(now);
}

/**
 * Retrieves a single import history entry by ID.
 */
export function getImportEntry(id: string): ImportHistoryEntry | undefined {
  const history = getImportHistory();
  return history.find((e) => e.id === id);
}

export interface RecordImportParams {
  rawText: string;
  sourceName: string;
  delimiter: string;
  deckId: string;
  deckName: string;
  cardCount: number;
  isNewDeck: boolean;
  addedCardIds: string[];
  previousDeckState?: {
    cards: SRSCard[];
  };
}

/**
 * Records a completed import into history.
 */
export function recordImport(params: RecordImportParams): ImportHistoryEntry {
  const entry: ImportHistoryEntry = {
    id: generateId(),
    timestamp: Date.now(),
    ...params,
  };

  const history = getImportHistory();
  const updated = [entry, ...history];
  writeStoredHistory(updated);
  return entry;
}

export interface UndoStoreTarget {
  deleteDeck: (deckId: string) => void;
  getDeck?: (deckId: string) => Deck | undefined;
  updateDeckCards?: (deckId: string, cards: SRSCard[]) => void;
  replaceDeckCards?: (deckId: string, cards: SRSCard[]) => void;
  deleteCards?: (deckId: string, ids: string[]) => any;
}

/**
 * Performs a one-click undo of an import, restoring the exact previous state.
 * - If the import created a new deck: deletes that deck.
 * - If the import appended cards: restores the previous card list.
 */
export function undoImport(entryId: string, store: UndoStoreTarget): boolean {
  const history = getImportHistory();
  const entry = history.find((e) => e.id === entryId);

  if (!entry || entry.undone) {
    return false;
  }

  if (entry.isNewDeck) {
    store.deleteDeck(entry.deckId);
  } else {
    if (entry.previousDeckState?.cards) {
      if (store.replaceDeckCards) {
        store.replaceDeckCards(entry.deckId, entry.previousDeckState.cards);
      } else if (store.updateDeckCards) {
        store.updateDeckCards(entry.deckId, entry.previousDeckState.cards);
      } else if (store.deleteCards && entry.addedCardIds.length > 0) {
        store.deleteCards(entry.deckId, entry.addedCardIds);
      }
    } else if (store.deleteCards && entry.addedCardIds.length > 0) {
      store.deleteCards(entry.deckId, entry.addedCardIds);
    }
  }

  // Mark as undone
  entry.undone = true;
  entry.undoneAt = Date.now();
  writeStoredHistory(history);

  return true;
}

/**
 * Clears all import history (used primarily in tests).
 */
export function clearImportHistory(): void {
  try {
    writeSetting(IMPORT_HISTORY_SETTING_KEY, null);
  } catch {}
}
