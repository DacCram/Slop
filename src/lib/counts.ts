import type { Deck, Folder, SRSCard } from '../types';
import { addDays, srsToday } from './date';
import { isFeatureEnabled } from './features/featureSettings';
import { isReviewDue, limitsLeft, LEARN_AHEAD_MS, MATURE_INTERVAL } from './sm2';
import { isVacationActive } from './features/vacationBacklog';
import { shuffle } from './util';

export const DEFAULT_COURSE_NEW_PER_DAY = 20;

export interface CountsBreakdown {
  /** New cards available to study today within daily limits */
  new: number;
  /** Learning cards due now or within the learn-ahead window */
  learning: number;
  /** Review cards due today within daily review limits */
  review: number;
  /** Total unstudied new cards in backlog (uncapped) */
  newTotal: number;
  /** Total cards currently in learning steps */
  learningTotal: number;
  /** Total review cards due today (uncapped) */
  reviewDueTotal: number;
  /** Total active (non-hidden) cards */
  total: number;
  /** Total cards due to study today (new + learning + review) */
  totalDue: number;
  /** Total cards that have graduated into the review phase */
  learned: number;
  /** Total mature cards (interval >= 21 days) */
  mature: number;
  /** Total cards started / in progress (learning + review) */
  started: number;
  /** True if at least one card has been started */
  isStarted: boolean;
  /** Percentage of cards started / studied (0-100) */
  progressPct: number;
  /** Percentage of cards that have graduated into the review phase (learned / total, 0-100) */
  masteryPct: number;
  /** Total overdue review cards (optional) */
  overdueTotal?: number;
  /** Total young review cards (optional) */
  young?: number;
  /** Total unhidden cards (alias for total) */
  unhiddenTotal?: number;
}

/** Configurable daily new cards limit for a course/folder (default 20). */
export function getFolderNewCap(folder?: Folder): number {
  if (!folder || folder.settings?.newPerDay === undefined) {
    return DEFAULT_COURSE_NEW_PER_DAY;
  }
  return Math.max(0, Math.round(folder.settings.newPerDay));
}

/** Total new cards completed today across all decks in a folder. */
export function getFolderNewDone(folder: Folder, decks: Deck[], today: string): number {
  let done = 0;
  for (const d of decks) {
    if (d.isTemporaryExamSet) continue;
    if (d.folderId === folder.id && d.daily && d.daily.date === today) {
      done += d.daily.newDone;
    }
  }
  return done;
}

/** Total new bonus cards granted today across all decks in a folder. */
export function getFolderNewBonus(folder: Folder, decks: Deck[], today: string): number {
  let bonus = 0;
  for (const d of decks) {
    if (d.isTemporaryExamSet) continue;
    if (d.folderId === folder.id && d.daily && d.daily.date === today) {
      bonus += d.daily.newBonus || 0;
    }
  }
  return bonus;
}

/**
 * Remaining new cards available for a course folder today.
 * Courses no longer share a daily new-card cap: each set follows its own New cards / day setting,
 * so a set is never cut short because another set in the same course was studied first.
 */
export function getFolderNewLeft(_folder: Folder, _decks: Deck[], _today: string): number {
  return Number.POSITIVE_INFINITY;
}

/**
 * Counts for a single deck, taking into account course-level limits when folder is provided.
 */
export function getDeckCounts(
  deck: Deck,
  options?: { folder?: Folder; allDecksInFolder?: Deck[]; now?: number },
): CountsBreakdown {
  if (deck.isTemporaryExamSet) {
    const activeCards = deck.cards.filter((c) => !c.hidden);
    return {
      new: 0,
      newTotal: 0,
      learning: 0,
      learningTotal: 0,
      review: 0,
      reviewDueTotal: 0,
      totalDue: 0,
      overdueTotal: 0,
      learned: 0,
      mature: 0,
      young: 0,
      started: 0,
      isStarted: false,
      progressPct: 0,
      masteryPct: 0,
      total: activeCards.length,
      unhiddenTotal: activeCards.length,
    };
  }

  const now = options?.now ?? Date.now();
  const today = srsToday(now);
  const { newLeft, reviewLeft } = limitsLeft(deck, today);

  let folderRemainingNew = Number.POSITIVE_INFINITY;
  if (options?.folder) {
    const folderDecks = options.allDecksInFolder ?? [deck];
    folderRemainingNew = getFolderNewLeft(options.folder, folderDecks, today);
  }

  let newTotal = 0;
  let learningSoon = 0;
  let learningTotal = 0;
  let reviewDue = 0;
  let learned = 0;
  let mature = 0;

  for (const c of deck.cards) {
    if (c.hidden) continue;
    if (c.state === 'new') {
      newTotal++;
    } else if (c.state === 'learning') {
      learningTotal++;
      if ((c.dueAt ?? 0) <= now + LEARN_AHEAD_MS) learningSoon++;
    } else {
      learned++;
      if (c.interval >= MATURE_INTERVAL) mature++;
      if (isReviewDue(c, today, now)) reviewDue++;
    }
  }

  const vacationPaused = isVacationActive(today);
  const effectiveNewLimit = vacationPaused ? 0 : Math.min(newLeft, folderRemainingNew);
  const newCount = Math.max(0, Math.min(newTotal, effectiveNewLimit));
  const reviewCount = Math.max(0, Math.min(reviewDue, reviewLeft));
  const total = deck.cards.filter((c) => !c.hidden).length;
  const started = learningTotal + learned;
  const totalDue = newCount + learningSoon + reviewCount;

  return {
    new: newCount,
    learning: learningSoon,
    review: reviewCount,
    newTotal,
    learningTotal,
    reviewDueTotal: reviewDue,
    total,
    totalDue,
    learned,
    mature,
    started,
    isStarted: started > 0,
    progressPct: total > 0 ? Math.round((started / total) * 100) : 0,
    masteryPct: total > 0 ? Math.round((learned / total) * 100) : 0,
  };
}

/**
 * Counts for a course folder across all its member decks.
 * Enforces the course's configured daily new-card cap.
 */
export function getFolderCounts(
  folder: Folder,
  decks: Deck[],
  now: number = Date.now(),
): CountsBreakdown & { folderId: string } {
  const today = srsToday(now);
  const folderDecks = decks.filter((d) => d.folderId === folder.id && !d.isTemporaryExamSet);
  const folderNewLimit = getFolderNewLeft(folder, folderDecks, today);

  let newTotal = 0;
  let learningSoon = 0;
  let learningTotal = 0;
  let reviewDue = 0;
  let learned = 0;
  let mature = 0;
  let totalCards = 0;
  let reviewCount = 0;

  let newAvailable = 0;
  for (const d of folderDecks) {
    const { reviewLeft, newLeft } = limitsLeft(d, today);
    let deckReviewDue = 0;
    let deckNew = 0;

    for (const c of d.cards) {
      if (c.hidden) continue;
      totalCards++;
      if (c.state === 'new') {
        newTotal++;
        deckNew++;
      } else if (c.state === 'learning') {
        learningTotal++;
        if ((c.dueAt ?? 0) <= now + LEARN_AHEAD_MS) learningSoon++;
      } else {
        learned++;
        if (c.interval >= MATURE_INTERVAL) mature++;
        if (isReviewDue(c, today, now)) {
          reviewDue++;
          deckReviewDue++;
        }
      }
    }

    reviewCount += Math.min(deckReviewDue, reviewLeft);
    // Each set introduces new cards up to its own daily limit
    newAvailable += Math.min(deckNew, Math.max(0, newLeft));
  }

  const vacationPaused = isVacationActive(today);
  const newCount = vacationPaused ? 0 : Math.max(0, Math.min(newAvailable, folderNewLimit));
  const started = learningTotal + learned;
  const totalDue = newCount + learningSoon + reviewCount;

  return {
    folderId: folder.id,
    new: newCount,
    learning: learningSoon,
    review: reviewCount,
    newTotal,
    learningTotal,
    reviewDueTotal: reviewDue,
    total: totalCards,
    totalDue,
    learned,
    mature,
    started,
    isStarted: started > 0,
    progressPct: totalCards > 0 ? Math.round((started / totalCards) * 100) : 0,
    masteryPct: totalCards > 0 ? Math.round((learned / totalCards) * 100) : 0,
  };
}

/**
 * Single source of truth for counts across any set of decks and folders.
 * Used identically by Home, Sidebar, Library, Global SRS, and Study Options.
 */
export function getQueueCounts(
  decks: Deck[],
  folders: Folder[] = [],
  now: number = Date.now(),
): CountsBreakdown {
  const srsDecks = decks.filter((d) => !d.isTemporaryExamSet);
  const folderMap = new Map<string, Folder>();
  for (const f of folders) folderMap.set(f.id, f);

  // Group decks by folderId
  const folderDecksMap = new Map<string, Deck[]>();
  const unassignedDecks: Deck[] = [];

  for (const d of srsDecks) {
    if (d.folderId && folderMap.has(d.folderId)) {
      const list = folderDecksMap.get(d.folderId) ?? [];
      list.push(d);
      folderDecksMap.set(d.folderId, list);
    } else {
      unassignedDecks.push(d);
    }
  }

  let totalNew = 0;
  let totalLearning = 0;
  let totalReview = 0;
  let totalNewBacklog = 0;
  let totalLearningBacklog = 0;
  let totalReviewDueBacklog = 0;
  let totalCardsCount = 0;
  let totalLearned = 0;
  let totalMature = 0;

  // Process folder groups (enforcing per-course new cap)
  for (const [folderId, fDecks] of folderDecksMap.entries()) {
    const folder = folderMap.get(folderId)!;
    const fCounts = getFolderCounts(folder, fDecks, now);
    totalNew += fCounts.new;
    totalLearning += fCounts.learning;
    totalReview += fCounts.review;
    totalNewBacklog += fCounts.newTotal;
    totalLearningBacklog += fCounts.learningTotal;
    totalReviewDueBacklog += fCounts.reviewDueTotal;
    totalCardsCount += fCounts.total;
    totalLearned += fCounts.learned;
    totalMature += fCounts.mature;
  }

  // Process unassigned decks (each enforcing its deck settings)
  for (const d of unassignedDecks) {
    const dCounts = getDeckCounts(d, { now });
    totalNew += dCounts.new;
    totalLearning += dCounts.learning;
    totalReview += dCounts.review;
    totalNewBacklog += dCounts.newTotal;
    totalLearningBacklog += dCounts.learningTotal;
    totalReviewDueBacklog += dCounts.reviewDueTotal;
    totalCardsCount += dCounts.total;
    totalLearned += dCounts.learned;
    totalMature += dCounts.mature;
  }

  const started = totalLearningBacklog + totalLearned;
  const totalDue = totalNew + totalLearning + totalReview;

  return {
    new: totalNew,
    learning: totalLearning,
    review: totalReview,
    newTotal: totalNewBacklog,
    learningTotal: totalLearningBacklog,
    reviewDueTotal: totalReviewDueBacklog,
    total: totalCardsCount,
    totalDue,
    learned: totalLearned,
    mature: totalMature,
    started,
    isStarted: started > 0,
    progressPct: totalCardsCount > 0 ? Math.round((started / totalCardsCount) * 100) : 0,
    masteryPct: totalCardsCount > 0 ? Math.round((totalLearned / totalCardsCount) * 100) : 0,
  };
}

/**
 * Universal next-card selector that strictly respects:
 * 1. Deck limits & daily bonuses
 * 2. Course-level daily new-card caps
 * 3. Learning step priority over reviews and new cards
 */
export function findNextQueueItem(
  decks: Deck[],
  folders: Folder[] = [],
  now: number = Date.now(),
  avoidCardId?: string,
  filter: 'all' | 'learned' | 'new' = 'all',
  allDecksInFolder?: Deck[],
  shuffleQueue: boolean = false,
  excludedCardIds?: Set<string> | string[],
): { card: SRSCard; deck: Deck } | null {
  const today = srsToday(now);
  const gamePriority = isFeatureEnabled('linkGameResults');
  const excludedSet = excludedCardIds
    ? (excludedCardIds instanceof Set ? excludedCardIds : new Set(excludedCardIds))
    : null;

  const byDueAt = (a: SRSCard, b: SRSCard) => {
    if (gamePriority) {
      const gmDiff = (b.gameMisses ?? 0) - (a.gameMisses ?? 0);
      if (gmDiff !== 0) return gmDiff;
    }
    return (a.dueAt ?? 0) - (b.dueAt ?? 0);
  };
  const byReviewDue = (a: SRSCard, b: SRSCard) => {
    if (gamePriority) {
      const gmDiff = (b.gameMisses ?? 0) - (a.gameMisses ?? 0);
      if (gmDiff !== 0) return gmDiff;
    }
    return a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0;
  };
  const folderMap = new Map<string, Folder>();
  for (const f of folders) folderMap.set(f.id, f);

  // Helper: pick candidate preferring not excluded; fallback to excluded if no unexcluded left
  const pickCandidate = (cards: SRSCard[]): SRSCard | null => {
    if (!cards.length) return null;
    if (excludedSet && excludedSet.size > 0) {
      const unskipped = cards.filter((c) => !excludedSet.has(c.id));
      if (unskipped.length) {
        return unskipped.find((c) => c.id !== avoidCardId) ?? unskipped[0];
      }
      // If only excluded cards remain in queue, cycle them back
      return cards.find((c) => c.id !== avoidCardId) ?? cards[0];
    }
    return cards.find((c) => c.id !== avoidCardId) ?? cards[0];
  };

  // True shuffle: mix all eligible cards (learning ready, due review, and new) in the deck's
  // pre-shuffled order rather than locking them into separate priority buckets or re-shuffling.
  if (shuffleQueue) {
    for (const d of decks) {
      const { reviewLeft, newLeft } = limitsLeft(d, today);
      let courseNewAllowed = newLeft > 0;
      if (courseNewAllowed && d.folderId && folderMap.has(d.folderId)) {
        const folder = folderMap.get(d.folderId)!;
        const courseDecks = allDecksInFolder ?? decks;
        courseNewAllowed = getFolderNewLeft(folder, courseDecks, today) > 0;
      }
      const allowNew = filter !== 'learned' && !isVacationActive(today) && courseNewAllowed;
      const allowReview = filter !== 'new' && reviewLeft > 0;
      const allowLearning = filter !== 'new';

      const combinedEligible = d.cards.filter((c) => {
        if (c.hidden) return false;
        if (allowLearning && c.state === 'learning' && (c.dueAt ?? 0) <= now) return true;
        if (allowReview && isReviewDue(c, today, now)) return true;
        if (allowNew && c.state === 'new') return true;
        return false;
      });
      const match = pickCandidate(combinedEligible);
      if (match) {
        return { card: match, deck: d };
      }

      if (allowLearning) {
        const ahead = d.cards.filter(
          (c) => !c.hidden && c.state === 'learning' && (c.dueAt ?? 0) <= now + LEARN_AHEAD_MS,
        );
        const aheadMatch = pickCandidate(ahead);
        if (aheadMatch) {
          return { card: aheadMatch, deck: d };
        }
      }
    }
    return null;
  }

  // 1. Learning cards whose step is due now
  if (filter !== 'new') {
    for (const d of decks) {
      const eligible = d.cards.filter((c) => !c.hidden && c.state === 'learning');
      let ready = eligible.filter((c) => (c.dueAt ?? 0) <= now);
      if (shuffleQueue) {
        ready = shuffle(ready);
      } else {
        ready.sort(byDueAt);
      }
      const match = pickCandidate(ready);
      if (match) {
        return { card: match, deck: d };
      }
    }

    // 2. Due review cards
    for (const d of decks) {
      const { reviewLeft } = limitsLeft(d, today);
      if (reviewLeft > 0) {
        let eligible = d.cards
          .filter((c) => !c.hidden && isReviewDue(c, today, now));
        if (shuffleQueue) {
          eligible = shuffle(eligible);
        } else {
          eligible.sort(byReviewDue);
        }
        const match = pickCandidate(eligible);
        if (match) {
          return { card: match, deck: d };
        }
      }
    }
  }

  // 3. New cards within deck limit AND course limit
  if (filter !== 'learned' && !isVacationActive(today)) {
    for (const d of decks) {
      const { newLeft } = limitsLeft(d, today);
      if (newLeft <= 0) continue;

      // Check course limit if assigned to a folder
      if (d.folderId && folderMap.has(d.folderId)) {
        const folder = folderMap.get(d.folderId)!;
        const courseDecks = allDecksInFolder ?? decks;
        const folderNewLeft = getFolderNewLeft(folder, courseDecks, today);
        if (folderNewLeft <= 0) continue;
      }

      let fresh = d.cards.filter((c) => !c.hidden && c.state === 'new');
      if (shuffleQueue) {
        fresh = shuffle(fresh);
      }
      const match = pickCandidate(fresh);
      if (match) {
        return { card: match, deck: d };
      }
    }
  }

  // 4. Learning cards due within learn-ahead window
  if (filter !== 'new') {
    for (const d of decks) {
      let ahead = d.cards
        .filter((c) => !c.hidden && c.state === 'learning' && (c.dueAt ?? 0) <= now + LEARN_AHEAD_MS);
      if (shuffleQueue) {
        ahead = shuffle(ahead);
      } else {
        ahead.sort(byDueAt);
      }
      const match = pickCandidate(ahead);
      if (match) {
        return { card: match, deck: d };
      }
    }
  }

  return null;
}

/**
 * Next-card selector for single-deck study sessions (ReviewMode).
 * Enforces deck limits AND course-level limits if the deck belongs to a course folder.
 */
export function pickNextDeckCard(
  deck: Deck,
  options?: {
    folder?: Folder;
    allDecksInFolder?: Deck[];
    now?: number;
    avoidCardId?: string;
    filter?: 'all' | 'learned' | 'new';
    shuffle?: boolean;
    excludedCardIds?: Set<string> | string[];
  },
): SRSCard | null {
  const result = findNextQueueItem(
    [deck],
    options?.folder ? [options.folder] : [],
    options?.now ?? Date.now(),
    options?.avoidCardId,
    options?.filter ?? 'all',
    options?.allDecksInFolder,
    options?.shuffle ?? false,
    options?.excludedCardIds,
  );
  return result?.card ?? null;
}

export const DEFAULT_AVG_REVIEW_SECS = 30;
export const NEW_CARD_WEIGHT = 1.6;
export const LEARNING_CARD_WEIGHT = 1.1;

/**
 * Calculates study duration estimate based on real average review time from history,
 * with a realistic default (30s) and slower weighting for new cards (1.6x = ~48s).
 */
export function calculateReviewDurationEstimate(
  decks: Deck[],
  counts: CountsBreakdown,
): { totalSecs: number; avgSecs: number; estimatedTimeStr: string } {
  const srsDecks = decks.filter((d) => !d.isTemporaryExamSet);
  if (counts.totalDue === 0) {
    return { totalSecs: 0, avgSecs: DEFAULT_AVG_REVIEW_SECS, estimatedTimeStr: '0 min' };
  }

  // Gather historical review intervals from card logs
  const timestamps: number[] = [];
  for (const d of srsDecks) {
    for (const c of d.cards) {
      if (c.history && c.history.length > 0) {
        for (const h of c.history) {
          if (h.t) timestamps.push(h.t);
        }
      }
    }
  }

  let avgSecs = DEFAULT_AVG_REVIEW_SECS;
  if (timestamps.length >= 4) {
    timestamps.sort((a, b) => a - b);
    const intervals: number[] = [];
    for (let i = 0; i < timestamps.length - 1; i++) {
      const deltaMs = timestamps[i + 1] - timestamps[i];
      // Keep intervals between 3s and 120s (representative of active studying without long breaks)
      if (deltaMs >= 3000 && deltaMs <= 120_000) {
        intervals.push(deltaMs / 1000);
      }
    }
    if (intervals.length >= 3) {
      const sum = intervals.reduce((a, b) => a + b, 0);
      avgSecs = Math.max(10, Math.min(120, Math.round(sum / intervals.length)));
    }
  }

  const reviewSecs = counts.review * avgSecs;
  const learningSecs = counts.learning * (avgSecs * LEARNING_CARD_WEIGHT);
  const newSecs = counts.new * (avgSecs * NEW_CARD_WEIGHT);
  const totalSecs = Math.round(reviewSecs + learningSecs + newSecs);

  let estimatedTimeStr: string;
  if (totalSecs < 60) {
    estimatedTimeStr = '< 1 min';
  } else {
    const mins = Math.max(1, Math.round(totalSecs / 60));
    estimatedTimeStr = mins >= 60 ? `about ${Math.floor(mins / 60)}h ${mins % 60}m` : `about ${mins} min`;
  }

  return { totalSecs, avgSecs, estimatedTimeStr };
}

export interface ForecastDay {
  dateStr: string;
  label: string;
  count: number;
  isToday: boolean;
  newCount?: number;
  learningCount?: number;
  reviewCount?: number;
}

export interface ReviewForecast {
  days: ForecastDay[];
  maxCount: number;
  totalScheduled: number;
}

/**
 * 7-Day review forecast:
 * Day 0 matches totalDue from getQueueCounts exactly (cap-aware).
 * Days 1-6 include scheduled reviews for that future date + planned new cards from backlog.
 */
export function calculateReviewForecast(
  decks: Deck[],
  folders: Folder[] = [],
  todayKey: string = srsToday(),
  now: number = Date.now(),
): ReviewForecast {
  const srsDecks = decks.filter((d) => !d.isTemporaryExamSet);
  const day0Counts = getQueueCounts(srsDecks, folders, now);

  const folderMap = new Map<string, Folder>();
  for (const f of folders) folderMap.set(f.id, f);

  // Track remaining new card backlog per course / unassigned deck
  interface BacklogItem {
    remainingNew: number;
    dailyCap: number;
  }
  const backlogItems: BacklogItem[] = [];

  // Folders
  const folderDecksMap = new Map<string, Deck[]>();
  const unassignedDecks: Deck[] = [];
  for (const d of srsDecks) {
    if (d.folderId && folderMap.has(d.folderId)) {
      const list = folderDecksMap.get(d.folderId) ?? [];
      list.push(d);
      folderDecksMap.set(d.folderId, list);
    } else {
      unassignedDecks.push(d);
    }
  }

  for (const [folderId, fDecks] of folderDecksMap.entries()) {
    const folder = folderMap.get(folderId)!;
    const fCounts = getFolderCounts(folder, fDecks, now);
    // Each set introduces up to its own daily limit, so the course pace is their sum
    const cap = fDecks.reduce((sum, d) => sum + Math.max(0, d.settings.newPerDay), 0);
    const remainingNew = Math.max(0, fCounts.newTotal - fCounts.new);
    backlogItems.push({ remainingNew, dailyCap: cap });
  }

  for (const d of unassignedDecks) {
    const dCounts = getDeckCounts(d, { now });
    const cap = d.settings.newPerDay;
    const remainingNew = Math.max(0, dCounts.newTotal - dCounts.new);
    backlogItems.push({ remainingNew, dailyCap: cap });
  }

  const days: ForecastDay[] = [];

  for (let i = 0; i < 7; i++) {
    const dStr = addDays(todayKey, i);
    const [y, m, d] = dStr.split('-').map(Number);
    const dateObj = new Date(y, (m || 1) - 1, d || 1);
    const label = i === 0 ? 'Today' : dateObj.toLocaleDateString('en-US', { weekday: 'short' });

    if (i === 0) {
      days.push({
        dateStr: dStr,
        label,
        count: day0Counts.totalDue,
        isToday: true,
        newCount: day0Counts.new,
        learningCount: day0Counts.learning,
        reviewCount: day0Counts.review,
      });
    } else {
      let futureReviews = 0;
      let futureNew = 0;

      // 1. Scheduled reviews due on this future date
      for (const d of srsDecks) {
        for (const card of d.cards) {
          if (!card.hidden && card.state === 'review' && card.dueDate === dStr) {
            futureReviews++;
          }
        }
      }

      // 2. Planned new cards from remaining backlog
      for (const item of backlogItems) {
        if (!isVacationActive(dStr) && item.remainingNew > 0) {
          const quota = Math.min(item.remainingNew, item.dailyCap);
          futureNew += quota;
          item.remainingNew -= quota;
        }
      }

      days.push({
        dateStr: dStr,
        label,
        count: futureReviews + futureNew,
        isToday: false,
        newCount: futureNew,
        learningCount: 0,
        reviewCount: futureReviews,
      });
    }
  }

  const maxCount = Math.max(1, ...days.map((d) => d.count));
  const totalScheduled = days.reduce((sum, d) => sum + d.count, 0);

  return { days, maxCount, totalScheduled };
}
