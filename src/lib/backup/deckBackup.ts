/**
 * src/lib/backup/deckBackup.ts
 * Specific per-deck backup snapshots (local restore points + downloadable checksummed JSON).
 * Compatible with RestoreModal and BackupManager.restore(..., { deckId }).
 */
import type { Deck, Folder } from '../../types';
import { getRepository } from '../repo';
import { buildSnapshot, serializeSnapshot, type Snapshot } from './snapshot';

export const DECK_BACKUP_STORAGE_KEY = 'recall.deck_backups.v1';
export const MAX_SAVED_PER_DECK_BACKUPS = 5;

export interface DeckBackupEntry {
  id: string;
  deckId: string;
  deckName: string;
  cardCount: number;
  createdAt: number;
  snapshotJson: string;
}

function loadAllDeckBackups(): DeckBackupEntry[] {
  const raw = getRepository().getSetting(DECK_BACKUP_STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as DeckBackupEntry[]).filter(
      (e) => e && typeof e.id === 'string' && typeof e.deckId === 'string' && typeof e.snapshotJson === 'string',
    );
  } catch {
    return [];
  }
}

function saveAllDeckBackups(entries: DeckBackupEntry[]): void {
  const repo = getRepository();
  if (entries.length === 0) {
    repo.setSetting(DECK_BACKUP_STORAGE_KEY, null);
    return;
  }
  repo.setSetting(DECK_BACKUP_STORAGE_KEY, JSON.stringify(entries));
}

/**
 * Builds a checksummed Snapshot containing only the specified deck (and its folder if provided).
 */
export function buildDeckBackupSnapshot(deck: Deck, folder?: Folder, now: number = Date.now()): Snapshot {
  const folderEntry: Folder[] = folder
    ? [{ ...folder, deckIds: [deck.id] }]
    : [];
  return buildSnapshot(
    {
      version: 1,
      folders: folderEntry,
      decks: [JSON.parse(JSON.stringify(deck)) as Deck],
      stats: { days: {} },
    },
    { createdAt: now },
  );
}

/**
 * Lists saved local restore points, optionally filtered to a specific deck, newest first.
 */
export function listDeckBackupPoints(deckId?: string): DeckBackupEntry[] {
  const all = loadAllDeckBackups().sort((a, b) => b.createdAt - a.createdAt);
  return deckId ? all.filter((e) => e.deckId === deckId) : all;
}

/**
 * Saves an instant local restore point for a specific deck (up to MAX_SAVED_PER_DECK_BACKUPS per deck).
 */
export function saveDeckBackupPoint(deck: Deck, folder?: Folder, now: number = Date.now()): DeckBackupEntry {
  const snapshot = buildDeckBackupSnapshot(deck, folder, now);
  const entry: DeckBackupEntry = {
    id: snapshot.id,
    deckId: deck.id,
    deckName: deck.name,
    cardCount: deck.cards.length,
    createdAt: snapshot.createdAt,
    snapshotJson: serializeSnapshot(snapshot),
  };

  const all = loadAllDeckBackups();
  const forThisDeck = [entry, ...all.filter((e) => e.deckId === deck.id)].slice(0, MAX_SAVED_PER_DECK_BACKUPS);
  const others = all.filter((e) => e.deckId !== deck.id);
  saveAllDeckBackups([...forThisDeck, ...others]);
  return entry;
}

/**
 * Deletes a saved local restore point by its backup ID.
 */
export function deleteDeckBackupPoint(backupId: string): void {
  const all = loadAllDeckBackups();
  saveAllDeckBackups(all.filter((e) => e.id !== backupId));
}

/**
 * Triggers a browser download of a checksummed single-deck JSON backup (including full SRS progress).
 */
export function downloadDeckBackupJson(deck: Deck, folder?: Folder, now: number = Date.now()): void {
  const snapshot = buildDeckBackupSnapshot(deck, folder, now);
  const json = serializeSnapshot(snapshot);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const safeName = deck.name.replace(/[/\\?%*:|"<> ]+/g, '_').replace(/^_+|_+$/g, '') || 'deck';
  const dateStr = new Date(now).toISOString().slice(0, 10);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName}_backup_${dateStr}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
