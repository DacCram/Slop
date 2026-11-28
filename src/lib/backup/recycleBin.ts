/**
 * src/lib/backup/recycleBin.ts
 * 30-day soft-delete Recycle Bin for deleted decks (preserving all cards & SRS progress).
 * All persistence goes through the Repository interface (`getSetting` / `setSetting`).
 */
import type { Deck } from '../../types';
import { getRepository } from '../repo';

export const RECYCLE_BIN_STORAGE_KEY = 'recall.recycle_bin.v1';
export const RECYCLE_BIN_RETENTION_DAYS = 30;
export const RECYCLE_BIN_RETENTION_MS = RECYCLE_BIN_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export interface TrashedDeck {
  deck: Deck;
  deletedAt: number;
  expiresAt: number;
  originalFolderId?: string;
  originalFolderName?: string;
}

function cloneDeck(deck: Deck): Deck {
  return JSON.parse(JSON.stringify(deck)) as Deck;
}

/**
 * Filters out any trashed decks whose 30-day retention window has expired.
 */
export function pruneExpiredTrashedDecks(items: TrashedDeck[], now: number = Date.now()): TrashedDeck[] {
  return items.filter((item) => item && item.deck && typeof item.expiresAt === 'number' && item.expiresAt > now);
}

function saveRecycleBin(items: TrashedDeck[]): void {
  const repo = getRepository();
  if (items.length === 0) {
    repo.setSetting(RECYCLE_BIN_STORAGE_KEY, null);
    return;
  }
  repo.setSetting(RECYCLE_BIN_STORAGE_KEY, JSON.stringify(items));
}

/**
 * Loads active (non-expired) trashed decks, newest-deleted first.
 */
export function loadRecycleBin(now: number = Date.now()): TrashedDeck[] {
  const raw = getRepository().getSetting(RECYCLE_BIN_STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const active = pruneExpiredTrashedDecks(parsed as TrashedDeck[], now);
    if (active.length !== parsed.length) {
      saveRecycleBin(active);
    }
    return active.sort((a, b) => b.deletedAt - a.deletedAt);
  } catch {
    return [];
  }
}

/**
 * Moves a deck (with all its cards and SRS progress) into the 30-day Recycle Bin.
 */
export function moveDeckToRecycleBin(
  deck: Deck,
  originalFolderName?: string,
  now: number = Date.now(),
): TrashedDeck {
  const existing = loadRecycleBin(now).filter((item) => item.deck.id !== deck.id);
  const entry: TrashedDeck = {
    deck: cloneDeck(deck),
    deletedAt: now,
    expiresAt: now + RECYCLE_BIN_RETENTION_MS,
    originalFolderId: deck.folderId,
    originalFolderName,
  };
  saveRecycleBin([entry, ...existing]);
  return entry;
}

/**
 * Removes and returns a deck from the Recycle Bin so it can be restored.
 */
export function takeDeckFromRecycleBin(deckId: string, now: number = Date.now()): TrashedDeck | null {
  const items = loadRecycleBin(now);
  const target = items.find((item) => item.deck.id === deckId) ?? null;
  if (!target) return null;
  saveRecycleBin(items.filter((item) => item.deck.id !== deckId));
  return target;
}

/**
 * Permanently deletes a single deck from the Recycle Bin.
 */
export function permanentlyDeleteFromRecycleBin(deckId: string, now: number = Date.now()): void {
  const items = loadRecycleBin(now);
  saveRecycleBin(items.filter((item) => item.deck.id !== deckId));
}

/**
 * Empties all items from the Recycle Bin.
 */
export function emptyRecycleBin(): void {
  saveRecycleBin([]);
}

/**
 * Returns whole days remaining (minimum 0) before permanent expiration.
 */
export function getRecycleBinDaysRemaining(expiresAt: number, now: number = Date.now()): number {
  const remainingMs = Math.max(0, expiresAt - now);
  return Math.ceil(remainingMs / (24 * 60 * 60 * 1000));
}
