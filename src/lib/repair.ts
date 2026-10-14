import type { AppData, Deck, Folder } from '../types';
import { readSetting, writeSetting } from './repo';

export const TOMBSTONED_DEMO_DECKS_KEY = 'recall.sync.tombstoned_demo_decks';

export function getTombstonedDemoDeckIds(): string[] {
  try {
    const raw = readSetting(TOMBSTONED_DEMO_DECKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function addTombstonedDemoDeckId(id: string): void {
  try {
    const current = new Set(getTombstonedDemoDeckIds());
    current.add(id);
    writeSetting(TOMBSTONED_DEMO_DECKS_KEY, JSON.stringify(Array.from(current)));
  } catch {
    // ignore
  }
}

export function isDemoDeck(deck: Partial<Deck>): boolean {
  const name = (deck.name || deck.title || '').trim().toLowerCase();
  const desc = (deck.description || '').toLowerCase();
  const source = (deck.source || '').toLowerCase();

  return (
    name === 'accounting fundamentals' ||
    desc.includes('demo deck') ||
    desc.includes('50 cards imported from a gemini notebook') ||
    source === 'accounting_fundamentals.csv'
  );
}

export interface RepairResult {
  data: AppData;
  modified: boolean;
  removedDemoDeckIds: string[];
}

/**
 * Idempotently repairs folder metadata to canonical courses:
 * 1. AC116 ("Accounting Principles")
 * 2. AC113 ("Management Accounting")
 * 3. Law and Business ("Commercial & Business Law")
 *
 * Removes and tombstones the 7th demo deck if the user already has real decks,
 * ensuring the user keeps exactly their 3 folders and 6 sets (2 per folder).
 */
export function repairFoldersAndDemoDeck(data: AppData): RepairResult {
  let modified = false;
  const removedDemoDeckIds: string[] = [];
  const tombstonedIds = new Set(getTombstonedDemoDeckIds());

  // 1. Repair folder names & descriptions
  const folders: Folder[] = (data.folders ?? []).map((f) => {
    let name = f.name.trim();
    let description = f.description?.trim();
    let color = f.color;
    let folderModified = false;

    const lowerName = name.toLowerCase();
    if (lowerName === 'financial accounting' || lowerName.includes('financial accounting')) {
      name = 'AC116';
      folderModified = true;
    } else if (
      lowerName === 'macroeconomics' ||
      lowerName === 'management accounting' ||
      lowerName.includes('macroeconomics')
    ) {
      name = 'AC113';
      folderModified = true;
    } else if (lowerName === 'commercial law' || lowerName.includes('commercial law')) {
      name = 'Law and Business';
      folderModified = true;
    }

    if (name === 'AC116') {
      if (!description || description.length > 32 || description.toLowerCase().includes('balance sheet')) {
        description = 'Accounting Principles';
        folderModified = true;
      }
      if (!color) color = 'indigo';
    } else if (name === 'AC113') {
      if (!description || description.length > 32 || description.toLowerCase().includes('fiscal policy')) {
        description = 'Management Accounting';
        folderModified = true;
      }
      if (!color) color = 'emerald';
    } else if (name === 'Law and Business') {
      if (!description || description.length > 32 || description.toLowerCase().includes('corporate liability')) {
        description = 'Commercial & Business Law';
        folderModified = true;
      }
      if (!color) color = 'amber';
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

  // Ensure canonical folders exist if folders list is empty
  if (folders.length === 0) {
    const canonical = [
      { id: 'folder-fin-accounting', name: 'AC116', description: 'Accounting Principles', color: 'indigo' },
      { id: 'folder-commercial-law', name: 'Law and Business', description: 'Commercial & Business Law', color: 'amber' },
      { id: 'folder-macro-econ', name: 'AC113', description: 'Management Accounting', color: 'emerald' },
    ];
    for (const c of canonical) {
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
  }

  // 2. Identify real user decks vs injected demo deck
  const ac116Folder = folders.find((f) => f.name === 'AC116');
  const realDecks = data.decks.filter((d) => !isDemoDeck(d) && !tombstonedIds.has(d.id));

  const realInAc116 = ac116Folder
    ? realDecks.filter((d) => d.folderId === ac116Folder.id || ac116Folder.deckIds.includes(d.id))
    : [];

  let decks = [...data.decks];

  // If user already has their real sets (e.g. >= 2 in AC116 or >= 2 overall real decks),
  // strip any re-seeded/injected demo deck and tombstone its ID permanently
  const hasDemo = decks.some((d) => isDemoDeck(d));
  if (hasDemo && (realInAc116.length >= 2 || realDecks.length >= 2)) {
    const demoDecks = decks.filter((d) => isDemoDeck(d));
    for (const dd of demoDecks) {
      addTombstonedDemoDeckId(dd.id);
      tombstonedIds.add(dd.id);
      removedDemoDeckIds.push(dd.id);
    }
    decks = decks.filter((d) => !isDemoDeck(d));
    modified = true;
  }

  // Also filter out any deck whose ID is tombstoned
  if (tombstonedIds.size > 0) {
    const beforeLen = decks.length;
    decks = decks.filter((d) => !tombstonedIds.has(d.id));
    if (decks.length !== beforeLen) modified = true;
  }

  // 3. Clean up folder deckIds to match remaining active decks and correct folderIds
  const deckIdSet = new Set(decks.map((d) => d.id));
  const finalFolders = folders.map((f) => {
    const filteredDeckIds = f.deckIds.filter((id) => deckIdSet.has(id));
    // Include any deck whose deck.folderId points to this folder
    for (const d of decks) {
      if (d.folderId === f.id && !filteredDeckIds.includes(d.id)) {
        filteredDeckIds.push(d.id);
      }
    }
    if (filteredDeckIds.length !== f.deckIds.length) {
      modified = true;
    }
    return {
      ...f,
      deckIds: filteredDeckIds,
    };
  });

  return {
    data: {
      ...data,
      folders: finalFolders,
      decks,
    },
    modified,
    removedDemoDeckIds,
  };
}
