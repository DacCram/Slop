import type { Deck, Folder, ParsedCard, SRSCard } from '../types';
import { createCard } from './storage';
import { writeSetting } from './repo';
import { parseCourseAndDeckName, parseFlashcards } from './csv';

const DB_NAME = 'recall_fs_sync';
const STORE_NAME = 'handles';
const HANDLE_KEY = 'watched_directory';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Check if File System Access API is supported in the current browser environment */
export function isFileSystemAccessSupported(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

/** Save directory handle to IndexedDB */
export async function saveDirectoryHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(handle, HANDLE_KEY);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

/** Retrieve stored directory handle from IndexedDB */
export async function getStoredDirectoryHandle(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(HANDLE_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

/** Remove stored directory handle from IndexedDB */
export async function clearStoredDirectoryHandle(): Promise<void> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(HANDLE_KEY);
      req.onsuccess = () => {
        writeSetting('recall.fs.folder_name', null);
        writeSetting('recall.fs.last_sync', null);
        resolve();
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Ignore error
  }
}

/** Verify or request read permission for a directory handle */
export async function verifyPermission(handle: FileSystemDirectoryHandle): Promise<boolean> {
  try {
    // @ts-expect-error File System Access API types
    const status = await handle.queryPermission({ mode: 'read' });
    if (status === 'granted') return true;

    // @ts-expect-error File System Access API types
    const requestStatus = await handle.requestPermission({ mode: 'read' });
    return requestStatus === 'granted';
  } catch {
    return false;
  }
}

export interface ScannedCsvFile {
  relativePath: string;
  file: File;
  content: string;
}

/** Recursively scan directory for all .csv files */
export async function scanDirectoryFiles(
  dirHandle: FileSystemDirectoryHandle,
  basePath = '',
): Promise<ScannedCsvFile[]> {
  const results: ScannedCsvFile[] = [];

  // @ts-expect-error File System Access API async iterator
  for await (const entry of dirHandle.values()) {
    if (entry.kind === 'file') {
      if (entry.name.toLowerCase().endsWith('.csv')) {
        try {
          const file = await entry.getFile();
          const content = await file.text();
          const relativePath = basePath ? `${basePath}/${entry.name}` : entry.name;
          results.push({ relativePath, file, content });
        } catch (err) {
          console.warn(`Failed reading file: ${entry.name}`, err);
        }
      }
    } else if (entry.kind === 'directory') {
      const subPath = basePath ? `${basePath}/${entry.name}` : entry.name;
      const subResults = await scanDirectoryFiles(entry, subPath);
      results.push(...subResults);
    }
  }

  return results;
}

export interface SyncResult {
  syncedFiles: number;
  createdDecks: number;
  updatedDecks: number;
  createdFolders: number;
  totalCards: number;
  details: {
    deckName: string;
    courseFolder?: string;
    cardsCount: number;
    status: 'created' | 'updated';
  }[];
}

export interface SyncStoreInterface {
  decks: Deck[];
  folders: Folder[];
  addFolder: (name: string, color?: string, description?: string) => Folder;
  addDeck: (name: string, parsed: ParsedCard[], source?: string, folderId?: string) => Deck;
  updateDeckCards: (deckId: string, cards: SRSCard[]) => void;
}

/** Merges new parsed cards into an existing deck preserving SM-2 progress */
export function mergeDeckCards(existingCards: SRSCard[], incoming: ParsedCard[]): SRSCard[] {
  const existingMap = new Map<string, SRSCard>();
  for (const c of existingCards) {
    existingMap.set(c.front.trim().toLowerCase(), c);
  }

  const merged: SRSCard[] = [];
  const seenFronts = new Set<string>();

  for (const p of incoming) {
    const key = p.front.trim().toLowerCase();
    if (seenFronts.has(key)) continue;
    seenFronts.add(key);

    const existing = existingMap.get(key);
    if (existing) {
      // Preserve SM-2 review scheduling state, update back and tags if edited
      merged.push({
        ...existing,
        back: p.back,
        tags: p.tags && p.tags.length > 0 ? p.tags : existing.tags,
      });
    } else {
      // New card
      merged.push(createCard(p.front, p.back, p.tags));
    }
  }

  return merged;
}

/** Execute full sync against a directory handle */
export async function syncWatchedDirectory(
  handle: FileSystemDirectoryHandle,
  store: SyncStoreInterface,
): Promise<SyncResult> {
  const hasPermission = await verifyPermission(handle);
  if (!hasPermission) {
    throw new Error('Read permission not granted for folder');
  }

  const scanned = await scanDirectoryFiles(handle);
  let createdDecks = 0;
  let updatedDecks = 0;
  let createdFolders = 0;
  let totalCards = 0;
  const details: SyncResult['details'] = [];

  // Folder lookup cache
  const folderCache = new Map<string, string>(); // lowercase name -> folderId
  for (const f of store.folders) {
    folderCache.set(f.name.toLowerCase(), f.id);
  }

  for (const item of scanned) {
    const { courseFolder, deckName } = parseCourseAndDeckName(item.relativePath);
    const parsed = parseFlashcards(item.content);
    if (parsed.cards.length === 0) continue;

    totalCards += parsed.cards.length;

    // 1. Resolve or create course folder
    let targetFolderId: string | undefined;
    if (courseFolder) {
      const lower = courseFolder.toLowerCase();
      if (folderCache.has(lower)) {
        targetFolderId = folderCache.get(lower);
      } else {
        const newFolder = store.addFolder(courseFolder, 'indigo', 'Auto-created from Watched Folder Sync');
        targetFolderId = newFolder.id;
        folderCache.set(lower, newFolder.id);
        createdFolders++;
      }
    }

    // 2. Check for existing deck
    const existingDeck = store.decks.find((d) => {
      // Match by folder + deck name OR source path
      const sameFolder = targetFolderId ? d.folderId === targetFolderId : !d.folderId;
      const sameName = d.name.toLowerCase() === deckName.toLowerCase();
      const sameSource = d.source === item.relativePath;
      return (sameFolder && sameName) || sameSource;
    });

    if (existingDeck) {
      const updatedCards = mergeDeckCards(existingDeck.cards, parsed.cards);
      store.updateDeckCards(existingDeck.id, updatedCards);
      updatedDecks++;
      details.push({
        deckName,
        courseFolder,
        cardsCount: updatedCards.length,
        status: 'updated',
      });
    } else {
      store.addDeck(deckName, parsed.cards, item.relativePath, targetFolderId);
      createdDecks++;
      details.push({
        deckName,
        courseFolder,
        cardsCount: parsed.cards.length,
        status: 'created',
      });
    }
  }

  // Update storage meta
  writeSetting('recall.fs.folder_name', handle.name);
  writeSetting('recall.fs.last_sync', Date.now().toString());

  return {
    syncedFiles: scanned.length,
    createdDecks,
    updatedDecks,
    createdFolders,
    totalCards,
    details,
  };
}
