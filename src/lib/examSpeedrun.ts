/**
 * src/lib/examSpeedrun.ts
 *
 * Temporary Course Exam Speedrun Engine:
 * - Creates a real stored temporary exam speedrun deck (`isTemporaryExamSet: true`)
 *   from selected sets in the exact set order chosen by the user.
 * - Never adds cards to the spaced-repetition review schedule or inflates due counts.
 * - Keeps permanently hidden cards (`card.hidden === true`) hidden while resetting
 *   progress (`state: 'new', reps: 0, interval: 0, lapses: 0, dueDate: undefined, ...`).
 * - Automatically expires and is pruned the day AFTER the exam passes (`todayStr > expiresAfterDate`).
 */

import type { Deck, Folder, SRSCard } from '../types';
import { clearCasualModeState, getCasualHiddenCardIds } from './casualMode';
import { addDays, srsToday } from './date';
import { resolveEffectiveDeckOrder, sortDecksWithCustomOrder } from './deckOrder';
import { loadFolderExamConfig } from './examCountdown';
import { readSetting, writeSetting } from './repo';
import { normalizeKey } from './sync';
import { uid } from './util';

export const EXAM_SPEEDRUN_PREFIX = 'exam-speedrun:';
const EXAM_SPEEDRUN_CONFIG_PREFIX = 'recall.exam.speedrun.';

export type DeckSelectionSortMode = 'name' | 'course' | 'oldest' | 'newest';

export interface ExamSpeedrunConfig {
  folderId: string;
  deckIds: string[];
  autoShuffle: boolean;
  deduplicate: boolean;
  startedAt: number;
  examDate?: string;
}

export interface BuildExamSpeedrunResult {
  cards: SRSCard[];
  totalIncluded: number;
  skippedHiddenCount: number;
  skippedDuplicateCount: number;
}

export interface ExamSpeedrunStats {
  totalCards: number;
  activeCards: number;
  totalIncluded: number;
  hiddenCount: number;
  skippedHiddenCount: number;
  deduplicatedCount: number;
  skippedDuplicateCount: number;
  sourceDeckCount: number;
}

export interface CreateTemporaryExamSetOptions {
  deduplicate?: boolean;
  selectedDeckIds?: string[];
  examDate?: string;
  existingDeckId?: string;
}

export function compareDecksByNameNatural(a: Deck, b: Deck): number {
  return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * Sorts a list of decks for selection modals (ExamCountdownModal & CombineDecksModal):
 * - 'name': natural numeric collation so "Chapter 1/2 (Week 1)" comes before "Chapter 5 (Week 3)", "Chapter 6", "Chapter 7"
 * - 'course': uses resolveEffectiveDeckOrder(folder), falling back to natural numeric name sort
 * - 'oldest': sorts by createdAt ascending
 * - 'newest': sorts by createdAt descending
 */
export function sortDecksForSelection(
  decks: Deck[],
  mode: DeckSelectionSortMode,
  folder?: Folder | null,
): Deck[] {
  const list = [...decks];
  switch (mode) {
    case 'name':
      return list.sort(compareDecksByNameNatural);
    case 'course': {
      const customOrder = folder ? resolveEffectiveDeckOrder(folder) : [];
      return sortDecksWithCustomOrder(list, customOrder, compareDecksByNameNatural);
    }
    case 'oldest':
      return list.sort((a, b) => {
        const diff = (a.createdAt ?? 0) - (b.createdAt ?? 0);
        return diff !== 0 ? diff : compareDecksByNameNatural(a, b);
      });
    case 'newest':
      return list.sort((a, b) => {
        const diff = (b.createdAt ?? 0) - (a.createdAt ?? 0);
        return diff !== 0 ? diff : compareDecksByNameNatural(a, b);
      });
    default:
      return list.sort(compareDecksByNameNatural);
  }
}

export function isExamSpeedrunDeckId(deckId: string | null | undefined): boolean {
  return typeof deckId === 'string' && deckId.startsWith(EXAM_SPEEDRUN_PREFIX);
}

export function getExamSpeedrunDeckId(folderId: string): string {
  return `${EXAM_SPEEDRUN_PREFIX}${folderId}`;
}

export function getExamSpeedrunFolderId(deckId: string | null | undefined): string | null {
  if (!isExamSpeedrunDeckId(deckId)) return null;
  const fid = (deckId as string).slice(EXAM_SPEEDRUN_PREFIX.length).trim();
  return fid || null;
}

export function loadExamSpeedrunConfig(folderId: string): ExamSpeedrunConfig | null {
  try {
    const raw = readSetting(`${EXAM_SPEEDRUN_CONFIG_PREFIX}${folderId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ExamSpeedrunConfig>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      folderId,
      deckIds: Array.isArray(parsed.deckIds)
        ? parsed.deckIds.filter((id): id is string => typeof id === 'string')
        : [],
      autoShuffle: parsed.autoShuffle !== false,
      deduplicate: parsed.deduplicate !== false,
      startedAt: typeof parsed.startedAt === 'number' ? parsed.startedAt : Date.now(),
      examDate: typeof parsed.examDate === 'string' ? parsed.examDate : undefined,
    };
  } catch {
    return null;
  }
}

export function saveExamSpeedrunConfig(config: ExamSpeedrunConfig): void {
  writeSetting(`${EXAM_SPEEDRUN_CONFIG_PREFIX}${config.folderId}`, JSON.stringify(config));
}

/**
 * Resolves the ordered list of source decks (excluding any temporary exam set).
 * Strictly preserves the exact order of `selectedDeckIds` when provided.
 */
function resolveOrderedTargetDecks(
  decks: Deck[],
  folderId: string,
  selectedDeckIds?: string[],
  folder?: Folder | null,
): Deck[] {
  const nonTempDecks = decks.filter((d) => !d.isTemporaryExamSet);
  const folderDecks = nonTempDecks.filter((d) => d.folderId === folderId);
  const pool = folderDecks.length > 0 ? nonTempDecks : nonTempDecks;

  if (selectedDeckIds && selectedDeckIds.length > 0) {
    const byId = new Map(pool.map((d) => [d.id, d]));
    const ordered: Deck[] = [];
    const seenIds = new Set<string>();
    for (const id of selectedDeckIds) {
      if (seenIds.has(id)) continue;
      const d = byId.get(id);
      if (d) {
        ordered.push(d);
        seenIds.add(id);
      }
    }
    return ordered;
  }

  return sortDecksForSelection(folderDecks, 'name', folder);
}

/**
 * Builds an actual stored temporary exam set deck (`isTemporaryExamSet: true`) for a course folder:
 * - Iterates through selected decks in the EXACT order of `options.selectedDeckIds`.
 * - Keeps permanently hidden cards (`c.hidden === true`) hidden (`hidden: Boolean(card.hidden)`).
 * - Resets SRS progress on every card (`state: 'new', reps: 0, interval: 0, lapses: 0, dueDate: undefined, stability: undefined, difficulty: undefined, lastReview: undefined`).
 * - Sets `isTemporaryExamSet: true`, `expiresAfterDate`, `folderId: folder.id`, and name `${folder.name} · Exam Speedrun [Temp]`.
 * - Reuses `options.existingDeckId` if provided so updating a folder's temporary speedrun set updates it cleanly in place.
 */
export function createTemporaryExamSetDeck(
  folder: Folder,
  decks: Deck[],
  options?: CreateTemporaryExamSetOptions,
): { deck: Deck; stats: ExamSpeedrunStats } {
  const targetDecks = resolveOrderedTargetDecks(
    decks,
    folder.id,
    options?.selectedDeckIds,
    folder,
  );

  const deduplicate = options?.deduplicate ?? true;
  const seenFronts = new Set<string>();
  const cards: SRSCard[] = [];
  let hiddenCount = 0;
  let deduplicatedCount = 0;

  for (const deck of targetDecks) {
    for (const card of deck.cards) {
      const isHidden = Boolean(card.hidden);
      if (deduplicate) {
        const key = normalizeKey(card.front);
        if (key && seenFronts.has(key)) {
          deduplicatedCount++;
          continue;
        }
        if (key) {
          seenFronts.add(key);
        }
      }

      if (isHidden) {
        hiddenCount++;
      }

      cards.push({
        ...card,
        tags: card.tags ? [...card.tags] : undefined,
        hidden: isHidden,
        state: 'new',
        reps: 0,
        interval: 0,
        lapses: 0,
        dueDate: undefined as unknown as string,
        dueAt: undefined,
        step: undefined,
        relearning: undefined,
        stability: undefined,
        difficulty: undefined,
        lastReview: undefined,
        lastReviewed: undefined,
        fsrs: undefined,
        sm2: undefined,
        history: [],
      });
    }
  }

  const today = srsToday();
  const now = Date.now();
  const savedExamCfg = loadFolderExamConfig(folder.id, folder);
  const expiresAfterDate =
    (options?.examDate && options.examDate.trim()) ||
    folder.examCountdown?.targetDate ||
    folder.settings?.examDate ||
    savedExamCfg?.targetDate ||
    addDays(today, 7);

  const deckName = `${folder.name} · Exam Speedrun [Temp]`;
  const deckId = options?.existingDeckId || `temp-exam-set-${folder.id}-${uid()}`;
  const activeCardsCount = cards.filter((c) => !c.hidden).length;

  const deck: Deck = {
    id: deckId,
    name: deckName,
    title: deckName,
    folderId: folder.id,
    description: `Temporary exam speedrun set for ${folder.name} (auto-deleted after ${expiresAfterDate})`,
    source: 'Exam Speedrun',
    createdAt: now,
    updatedAt: now,
    cards,
    settings: {
      newPerDay: 0,
      reviewsPerDay: 0,
    },
    daily: {
      date: today,
      newDone: 0,
      reviewDone: 0,
      newBonus: 0,
      reviewBonus: 0,
    },
    matchScores: [],
    isTemporaryExamSet: true,
    expiresAfterDate,
  };

  const stats: ExamSpeedrunStats = {
    totalCards: cards.length,
    activeCards: activeCardsCount,
    totalIncluded: activeCardsCount,
    hiddenCount,
    skippedHiddenCount: hiddenCount,
    deduplicatedCount,
    skippedDuplicateCount: deduplicatedCount,
    sourceDeckCount: targetDecks.length,
  };

  return { deck, stats };
}

export const buildTemporaryExamSpeedrunDeck = createTemporaryExamSetDeck;

/**
 * Identifies and prunes temporary exam decks whose exam date has passed
 * (i.e. `todayStr > expiresAfterDate`, which is the day AFTER the exam date or later).
 */
export function pruneExpiredTemporaryExamDecks(
  decks: Deck[],
  todayStr: string = srsToday(),
): { remainingDecks: Deck[]; expiredDeckIds: string[] } {
  const remainingDecks: Deck[] = [];
  const expiredDeckIds: string[] = [];

  for (const d of decks) {
    if (Boolean(d.isTemporaryExamSet) && Boolean(d.expiresAfterDate) && todayStr > d.expiresAfterDate!) {
      expiredDeckIds.push(d.id);
    } else {
      remainingDecks.push(d);
    }
  }

  return { remainingDecks, expiredDeckIds };
}

export function buildExamSpeedrunCards(
  decks: Deck[],
  folderId: string,
  options?: { deckIds?: string[]; deduplicate?: boolean },
): BuildExamSpeedrunResult {
  const targetDecks = resolveOrderedTargetDecks(decks, folderId, options?.deckIds);

  const deduplicate = options?.deduplicate ?? true;
  const seenFronts = new Set<string>();
  const cards: SRSCard[] = [];
  let skippedHiddenCount = 0;
  let skippedDuplicateCount = 0;

  for (const deck of targetDecks) {
    for (const card of deck.cards) {
      if (card.hidden) {
        skippedHiddenCount++;
        continue;
      }
      if (deduplicate) {
        const key = normalizeKey(card.front);
        if (key && seenFronts.has(key)) {
          skippedDuplicateCount++;
          continue;
        }
        if (key) seenFronts.add(key);
      }
      cards.push(card);
    }
  }

  return {
    cards,
    totalIncluded: cards.length,
    skippedHiddenCount,
    skippedDuplicateCount,
  };
}

export function getExamSpeedrunProgress(
  decks: Deck[],
  folderId: string,
  options?: { deckIds?: string[]; deduplicate?: boolean },
): { knownCount: number; totalCount: number; remainingCount: number } {
  const { cards } = buildExamSpeedrunCards(decks, folderId, options);
  const existingTempDeck = decks.find((d) => d.folderId === folderId && d.isTemporaryExamSet);
  const hiddenCasualVirtual = getCasualHiddenCardIds(getExamSpeedrunDeckId(folderId));
  const hiddenCasualStored = existingTempDeck
    ? getCasualHiddenCardIds(existingTempDeck.id)
    : new Set<string>();
  let knownCount = 0;
  for (const card of cards) {
    if (hiddenCasualVirtual.has(card.id) || hiddenCasualStored.has(card.id)) knownCount++;
  }
  const totalCount = cards.length;
  return {
    knownCount,
    totalCount,
    remainingCount: Math.max(0, totalCount - knownCount),
  };
}

export function resetExamSpeedrunProgress(folderId: string): void {
  clearCasualModeState(getExamSpeedrunDeckId(folderId));
}
