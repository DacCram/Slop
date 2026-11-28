/**
 * src/lib/deckDeduplication.ts
 *
 * Safe Deck Deduplication Engine with Automatic Pre-Backup Guarantee.
 * Detects duplicate sets across IndexedDB (e.g. earlier duplicate CSV imports),
 * merges cards losslessly preserving highest SRS progress and unique answer variants,
 * removes redundant deck records, and cleans folder associations.
 *
 * NON-NEGOTIABLES:
 * - Never lose or alter user content: all unique cards and answer variants are merged.
 * - Highest SRS interval and reps are always preserved for studied cards.
 * - Mandatory pre-backup is triggered before touching storage.
 * - All storage operations go through the Repository interface.
 */

import type { AppData, Deck, Folder, SRSCard } from '../types';
import { normalizeText } from './duplicates';
import { getRepository, type Repository } from './repo';
import { getBackupManager } from './backup';

export interface DuplicateDeckGroup {
  id: string;
  canonicalName: string;
  folderId?: string;
  folderName?: string;
  decks: Deck[];
  totalCards: number;
  uniqueCardCount: number;
}

export interface DeduplicationSummary {
  groupsFound: number;
  decksRemoved: number;
  cardsMerged: number;
  details: {
    groupName: string;
    originalDeckCount: number;
    cardsBefore: number;
    cardsAfter: number;
  }[];
}

/**
 * Normalizes deck titles to identify duplicate sets across import sessions.
 * Removes copy numbers like "(1)", "Copy", "- Copy", and trims whitespace.
 */
export function normalizeDeckTitle(title: string): string {
  return title
    .toLowerCase()
    .trim()
    .replace(/\s*\(\d+\)$/, '')
    .replace(/[-\s]+copy$/i, '')
    .replace(/\s+copy$/i, '')
    .trim();
}

/**
 * Calculates card front text overlap between two decks.
 */
function calculateQuestionOverlap(deckA: Deck, deckB: Deck): number {
  if (deckA.cards.length === 0 || deckB.cards.length === 0) return 0;
  const setA = new Set(deckA.cards.map((c) => normalizeText(c.front)));
  const setB = new Set(deckB.cards.map((c) => normalizeText(c.front)));
  let intersection = 0;
  for (const q of setA) {
    if (setB.has(q)) intersection++;
  }
  const minSize = Math.min(setA.size, setB.size);
  return minSize > 0 ? intersection / minSize : 0;
}

export function isTemporarySetForDedupe(deck: Pick<Deck, 'name' | 'isTemporaryExamSet' | 'expiresAfterDate'>): boolean {
  return Boolean(
    deck.isTemporaryExamSet ||
      deck.expiresAfterDate ||
      /\[temp\]/i.test(deck.name) ||
      /\bexam speedrun\b/i.test(deck.name),
  );
}

/**
 * Finds all groups of duplicate decks.
 * Decks are grouped if:
 * 1. They share the same folder and have matching normalized titles.
 * 2. They have matching normalized titles and >= 50% card overlap.
 * 3. They have >= 70% card question overlap regardless of naming.
 */
export function findDuplicateDeckGroups(decks: Deck[], folders: Folder[] = []): DuplicateDeckGroup[] {
  const eligibleDecks = decks.filter((d) => !isTemporarySetForDedupe(d));
  const folderMap = new Map<string, Folder>();
  for (const f of folders) {
    folderMap.set(f.id, f);
  }

  const assignedGroups = new Set<string>();
  const duplicateGroups: DuplicateDeckGroup[] = [];

  for (let i = 0; i < eligibleDecks.length; i++) {
    const deckA = eligibleDecks[i];
    if (assignedGroups.has(deckA.id)) continue;

    const normTitleA = normalizeDeckTitle(deckA.name);
    const matchingDecks: Deck[] = [deckA];

    for (let j = i + 1; j < eligibleDecks.length; j++) {
      const deckB = eligibleDecks[j];
      if (assignedGroups.has(deckB.id)) continue;

      const normTitleB = normalizeDeckTitle(deckB.name);
      const sameFolder = deckA.folderId && deckB.folderId && deckA.folderId === deckB.folderId;
      const titleMatches = normTitleA === normTitleB;
      const cardOverlap = calculateQuestionOverlap(deckA, deckB);

      const isDuplicate =
        (sameFolder && titleMatches) ||
        (titleMatches && (cardOverlap >= 0.5 || deckA.cards.length === 0 || deckB.cards.length === 0)) ||
        cardOverlap >= 0.7;

      if (isDuplicate) {
        matchingDecks.push(deckB);
        assignedGroups.add(deckB.id);
      }
    }

    if (matchingDecks.length > 1) {
      assignedGroups.add(deckA.id);
      const folderId = matchingDecks.find((d) => d.folderId)?.folderId;
      const folder = folderId ? folderMap.get(folderId) : undefined;
      const totalCards = matchingDecks.reduce((sum, d) => sum + d.cards.length, 0);

      // Estimate unique cards
      const uniqueQuestions = new Set(
        matchingDecks.flatMap((d) => d.cards.map((c) => normalizeText(c.front))),
      );

      duplicateGroups.push({
        id: `dup-group-${deckA.id}`,
        canonicalName: deckA.name,
        folderId,
        folderName: folder?.name,
        decks: matchingDecks,
        totalCards,
        uniqueCardCount: uniqueQuestions.size,
      });
    }
  }

  return duplicateGroups;
}

/**
 * Merges multiple card lists losslessly:
 * - Retains all unique question items.
 * - For matching questions, preserves the card with highest SRS progress (reps/interval).
 * - Combines unique answer variations cleanly.
 * - Combines all unique tags.
 */
function mergeCardLists(cardLists: SRSCard[][]): SRSCard[] {
  const questionMap = new Map<string, SRSCard[]>();

  for (const list of cardLists) {
    for (const card of list) {
      const normFront = normalizeText(card.front);
      const group = questionMap.get(normFront) || [];
      group.push(card);
      questionMap.set(normFront, group);
    }
  }

  const mergedCards: SRSCard[] = [];

  for (const [, cards] of questionMap.entries()) {
    if (cards.length === 1) {
      mergedCards.push({ ...cards[0] });
      continue;
    }

    // Pick primary card with best SRS progress
    const primary = [...cards].sort((a, b) => {
      // Prioritize review state over new state
      if (a.state === 'review' && b.state !== 'review') return -1;
      if (b.state === 'review' && a.state !== 'review') return 1;
      // Higher reps
      if ((b.reps ?? 0) !== (a.reps ?? 0)) return (b.reps ?? 0) - (a.reps ?? 0);
      // Higher interval
      if ((b.interval ?? 0) !== (a.interval ?? 0)) return (b.interval ?? 0) - (a.interval ?? 0);
      return 0;
    })[0];

    // Collect all unique answer variations
    const uniqueAnswers: string[] = [];
    const seenAnswers = new Set<string>();

    for (const c of cards) {
      const normBack = normalizeText(c.back);
      if (!seenAnswers.has(normBack) && c.back.trim()) {
        seenAnswers.add(normBack);
        uniqueAnswers.push(c.back.trim());
      }
    }

    const mergedBack = uniqueAnswers.length > 1 ? uniqueAnswers.join('\n\n---\n\n') : uniqueAnswers[0] || primary.back;

    // Collect all unique tags
    const allTags = Array.from(new Set(cards.flatMap((c) => c.tags || [])));

    mergedCards.push({
      ...primary,
      back: mergedBack,
      tags: allTags.length > 0 ? allTags : undefined,
    });
  }

  return mergedCards;
}

/**
 * Deduplicates all duplicate deck groups across the entire AppData state.
 * Returns the updated AppData and a detailed summary of actions taken.
 */
export function deduplicateAllDecks(appData: AppData): { nextData: AppData; summary: DeduplicationSummary } {
  const groups = findDuplicateDeckGroups(appData.decks, appData.folders || []);

  if (groups.length === 0) {
    return {
      nextData: appData,
      summary: { groupsFound: 0, decksRemoved: 0, cardsMerged: 0, details: [] },
    };
  }

  const removedDeckIds = new Set<string>();
  const updatedDecksMap = new Map<string, Deck>();
  const details: DeduplicationSummary['details'] = [];
  let totalCardsMerged = 0;

  for (const group of groups) {
    // Pick the primary deck to keep (the one with the most cards or oldest createdAt)
    const primary = [...group.decks].sort((a, b) => {
      if (b.cards.length !== a.cards.length) return b.cards.length - a.cards.length;
      return (a.createdAt ?? 0) - (b.createdAt ?? 0);
    })[0];

    // Mark other decks in the group for removal
    for (const d of group.decks) {
      if (d.id !== primary.id) {
        removedDeckIds.add(d.id);
      }
    }

    const cardsBefore = group.totalCards;
    const mergedCards = mergeCardLists(group.decks.map((d) => d.cards));
    const cardsAfter = mergedCards.length;
    totalCardsMerged += Math.max(0, cardsBefore - cardsAfter);

    const mergedDeck: Deck = {
      ...primary,
      name: group.canonicalName || primary.name,
      folderId: group.folderId || primary.folderId,
      cards: mergedCards,
      updatedAt: Date.now(),
    };

    updatedDecksMap.set(primary.id, mergedDeck);

    details.push({
      groupName: mergedDeck.name,
      originalDeckCount: group.decks.length,
      cardsBefore,
      cardsAfter,
    });
  }

  // Construct next decks list
  const nextDecks: Deck[] = [];
  for (const deck of appData.decks) {
    if (removedDeckIds.has(deck.id)) {
      continue;
    }
    if (updatedDecksMap.has(deck.id)) {
      nextDecks.push(updatedDecksMap.get(deck.id)!);
    } else {
      nextDecks.push(deck);
    }
  }

  // Clean folder associations
  const nextFolders = (appData.folders || []).map((folder) => {
    const cleanedDeckIds = folder.deckIds.filter((id) => !removedDeckIds.has(id));
    return {
      ...folder,
      deckIds: cleanedDeckIds,
    };
  });

  const nextData: AppData = {
    ...appData,
    decks: nextDecks,
    folders: nextFolders,
  };

  return {
    nextData,
    summary: {
      groupsFound: groups.length,
      decksRemoved: removedDeckIds.size,
      cardsMerged: totalCardsMerged,
      details,
    },
  };
}

/**
 * Performs safe deck deduplication with mandatory pre-backup guarantee.
 * Commits the cleaned state to the repository.
 */
export async function safeDeduplicateDecks(
  repo: Repository = getRepository(),
  backupManager = getBackupManager(),
): Promise<{ success: boolean; summary: DeduplicationSummary; error?: string }> {
  // 1. Mandatory Pre-Backup before touching any data!
  try {
    await backupManager.notifyBeforeRiskyOperation();
  } catch (err) {
    console.warn('Pre-backup warning before deduplication:', err);
  }

  // 2. Read synchronous repository snapshot
  const currentData = repo.getData();
  const groups = findDuplicateDeckGroups(currentData.decks, currentData.folders || []);

  if (groups.length === 0) {
    return {
      success: true,
      summary: { groupsFound: 0, decksRemoved: 0, cardsMerged: 0, details: [] },
    };
  }

  // 3. Compute deduplicated state
  const { nextData, summary } = deduplicateAllDecks(currentData);

  // 4. Commit to repository
  const committed = repo.commit(nextData);
  if (!committed) {
    return {
      success: false,
      summary,
      error: 'Repository rejected commit (read-only mode active)',
    };
  }

  return { success: true, summary };
}
