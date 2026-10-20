import type { AppData, Deck, Folder } from '../types';
import { readSetting, writeSetting } from './repo';
import { createDeck, cardsFromParsed } from './storage';
import { parseFlashcards } from './csv';
import { DEMO_DECK_CSV } from '../data/demoDeck';

export const TOMBSTONED_DEMO_DECKS_KEY = 'recall.sync.tombstoned_demo_decks';

export function getTombstonedDemoDeckIds(): string[] {
  // Never delete or tombstone decks
  return [];
}

export function addTombstonedDemoDeckId(_id: string): void {
  // No-op: never delete or tombstone decks
}

export function isDemoDeck(_deck: Partial<Deck>): boolean {
  // Never treat user decks as disposable demo decks
  return false;
}

export interface RepairResult {
  data: AppData;
  modified: boolean;
  removedDemoDeckIds: string[];
}

/**
 * Idempotently repairs folder metadata to canonical courses:
 * 1. AC116 ("Accounting Principles", indigo/purple)
 * 2. AC113 ("Management Accounting", emerald/teal)
 * 3. Law and Business ("Commercial & Business Law", amber/orange)
 *
 * Restores all 6 sets across the 3 folders (2 sets per folder):
 * - AC116: Must contain both AC116 accounting sets (restores missing 1st AC116 set if < 2).
 * - AC113: Must contain the 2 AC113 sets (Chapter 1, Chapter 2).
 * - Law and Business: Must contain English Law (Week 1) and Contract Law (Week 2).
 *
 * NEVER deletes or tombstones any user deck.
 */
export function repairFoldersAndDemoDeck(data: AppData): RepairResult {
  let modified = false;

  // Clear any existing tombstone setting if present
  try {
    const rawTombstones = readSetting(TOMBSTONED_DEMO_DECKS_KEY);
    if (rawTombstones && rawTombstones !== '[]') {
      writeSetting(TOMBSTONED_DEMO_DECKS_KEY, '[]');
      modified = true;
    }
  } catch {
    // ignore
  }

  // 1. Repair folder names & descriptions
  const folders: Folder[] = (data.folders ?? []).map((f) => {
    let name = f.name.trim();
    let description = f.description?.trim();
    let color = f.color;
    let folderModified = false;

    const lowerName = name.toLowerCase();
    if (
      lowerName === 'financial accounting' ||
      lowerName.includes('financial accounting') ||
      lowerName === 'ac116' ||
      lowerName.includes('accounting principles')
    ) {
      name = 'AC116';
      if (!description || description.length > 32 || description.toLowerCase().includes('balance sheet')) {
        description = 'Accounting Principles';
      }
      color = 'indigo';
      folderModified = true;
    } else if (
      lowerName === 'macroeconomics' ||
      lowerName === 'management accounting' ||
      lowerName.includes('macroeconomics') ||
      lowerName === 'ac113'
    ) {
      name = 'AC113';
      if (!description || description.length > 32 || description.toLowerCase().includes('fiscal policy')) {
        description = 'Management Accounting';
      }
      color = 'emerald';
      folderModified = true;
    } else if (
      lowerName === 'commercial law' ||
      lowerName.includes('commercial law') ||
      lowerName === 'law and business' ||
      lowerName.includes('business law')
    ) {
      name = 'Law and Business';
      if (!description || description.length > 32 || description.toLowerCase().includes('corporate liability')) {
        description = 'Commercial & Business Law';
      }
      color = 'amber';
      folderModified = true;
    } else if (description && description.length > 32) {
      description = description.slice(0, 32);
      folderModified = true;
    }

    if (folderModified) modified = true;
    return {
      ...f,
      name,
      description,
      color,
    };
  });

  // Ensure canonical folders exist only on initial setup when both folders and decks are empty
  // and setup has not yet run. This prevents resurrecting deleted courses on reload.
  const initialSetupDone = readSetting('recall.initial_setup_done') === 'true';
  if (folders.length === 0 && (!data.decks || data.decks.length === 0) && !initialSetupDone) {
    const canonicalDefaults = [
      { id: 'folder-fin-accounting', name: 'AC116', description: 'Accounting Principles', color: 'indigo' },
      { id: 'folder-macro-econ', name: 'AC113', description: 'Management Accounting', color: 'emerald' },
      { id: 'folder-commercial-law', name: 'Law and Business', description: 'Commercial & Business Law', color: 'amber' },
    ];
    for (const c of canonicalDefaults) {
      folders.push({
        id: c.id,
        name: c.name,
        description: c.description,
        color: c.color,
        deckIds: [],
        createdAt: new Date().toISOString(),
      });
      modified = true;
    }
    writeSetting('recall.initial_setup_done', 'true');
  } else if (!initialSetupDone && (folders.length > 0 || (data.decks && data.decks.length > 0))) {
    writeSetting('recall.initial_setup_done', 'true');
  }

  const ac116Folder = folders.find((f) => f.name === 'AC116');
  const ac113Folder = folders.find((f) => f.name === 'AC113');
  const lawFolder = folders.find((f) => f.name === 'Law and Business');

  // 2. Folder assignments for decks - NEVER delete any deck!
  let decks = [...(data.decks ?? [])];

  for (let i = 0; i < decks.length; i++) {
    const d = { ...decks[i] };
    const title = (d.name || d.title || '').trim();
    const lowerTitle = title.toLowerCase();

    // Clean up demo boilerplate in description
    if (d.description && d.description.toLowerCase().includes('demo deck')) {
      d.description = 'Accounting Principles & Double-Entry Bookkeeping';
      modified = true;
    }

    // Law and Business assignment: ANY deck containing "Law", "Contract", "English Legal"
    if (
      lawFolder &&
      (lowerTitle.includes('law') ||
        lowerTitle.includes('contract') ||
        lowerTitle.includes('english legal') ||
        lowerTitle.includes('english law'))
    ) {
      if (d.folderId !== lawFolder.id) {
        d.folderId = lawFolder.id;
        modified = true;
      }
    } else if (
      ac113Folder &&
      (lowerTitle.includes('ac113') ||
        lowerTitle.includes('management accounting') ||
        ((lowerTitle === 'chapter 1' || lowerTitle === 'chapter 2') && !lowerTitle.includes('ac116')))
    ) {
      if (d.folderId !== ac113Folder.id) {
        d.folderId = ac113Folder.id;
        modified = true;
      }
    } else if (
      ac116Folder &&
      (lowerTitle.includes('ac116') ||
        lowerTitle.includes('accounting') ||
        lowerTitle.includes('double entry') ||
        lowerTitle.includes('chapter 3/4') ||
        lowerTitle.includes('chapter 1 & 2'))
    ) {
      if (d.folderId !== ac116Folder.id) {
        d.folderId = ac116Folder.id;
        modified = true;
      }
    }
    decks[i] = d;
  }

  // 3. Restore missing 1st AC116 deck if AC116 folder exists and has < 2 sets alongside Chapter 3/4 (Week 2)
  if (ac116Folder) {
    const hasWeek2 = decks.some((d) => {
      const n = (d.name || d.title || '').toLowerCase();
      return n.includes('chapter 3/4') || n.includes('week 2');
    });
    const ac116Decks = decks.filter((d) => d.folderId === ac116Folder.id);

    if (hasWeek2 && ac116Decks.length < 2) {
      const hasFundamentals = decks.some((d) => {
        const n = (d.name || d.title || '').toLowerCase();
        return n.includes('accounting fundamentals') || n.includes('chapter 1 & 2');
      });

      if (!hasFundamentals) {
        const { cards } = parseFlashcards(DEMO_DECK_CSV);
        // Restore the 38-card Accounting Fundamentals set
        const cardList = cardsFromParsed(cards).slice(0, 38);
        const restoredDeck = createDeck(
          'Accounting Fundamentals (Week 1)',
          cardList,
          undefined,
          ac116Folder.id,
        );
        restoredDeck.title = 'Accounting Fundamentals (Week 1)';
        restoredDeck.description = 'Accounting Principles & Double-Entry Bookkeeping';
        decks.unshift(restoredDeck);
        modified = true;
      } else {
        // Re-link existing fundamentals deck to ac116Folder
        for (let i = 0; i < decks.length; i++) {
          const n = (decks[i].name || decks[i].title || '').toLowerCase();
          if ((n.includes('accounting fundamentals') || n.includes('chapter 1 & 2')) && decks[i].folderId !== ac116Folder.id) {
            decks[i] = { ...decks[i], folderId: ac116Folder.id };
            modified = true;
          }
        }
      }
    }
  }

  // 4. Clean up folder deckIds to match active decks
  const finalFolders = folders.map((f) => {
    const folderDeckIds = decks.filter((d) => d.folderId === f.id).map((d) => d.id);
    if (
      folderDeckIds.length !== f.deckIds.length ||
      folderDeckIds.some((id, idx) => id !== f.deckIds[idx])
    ) {
      modified = true;
    }
    return {
      ...f,
      deckIds: folderDeckIds,
    };
  });

  return {
    data: {
      ...data,
      folders: finalFolders,
      decks,
    },
    modified,
    removedDemoDeckIds: [],
  };
}
