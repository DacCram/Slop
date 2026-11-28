/**
 * tests/lab/oracle.ts
 *
 * Deliberately simple, slow, obvious reference implementation of SM-2 scheduling
 * and queue counts, based directly on documented rules and specifications.
 * Used for model-based differential testing against production.
 */

import type { Deck, Folder, SRSCard, Rating } from '../../src/types';
import type { CountsBreakdown } from '../../src/lib/counts';
import { srsToday, addDays, toDateStr } from '../../src/lib/date';

export const ORACLE_MIN_EASE = 1.3;
export const ORACLE_MAX_INTERVAL = 36_500;
export const ORACLE_LEARN_AHEAD_MS = 20 * 60_000;
export const ORACLE_MATURE_INTERVAL = 21;
export const ORACLE_DEFAULT_FOLDER_CAP = 20;

// ----------------------------------------------------------------------------
// 1. Reference SM-2 Scheduling Oracle
// ----------------------------------------------------------------------------

export function oracleSm2Ease(ef: number, quality: number): number {
  // EF' = EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))
  const diff = 0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02);
  const next = ef + diff;
  return Math.round(Math.max(ORACLE_MIN_EASE, next) * 100) / 100;
}

export function oracleReviewIntervals(card: Pick<SRSCard, 'reps' | 'interval' | 'easeFactor'>) {
  const ivl = Math.max(1, card.interval);
  const nextReps = card.reps + 1;

  // Hard: max(I + 1, round(I * 1.2))
  const hard = Math.max(ivl + 1, Math.round(ivl * 1.2));

  // Good: I(1) = 1, I(2) = 6, I(n) = round(I * EF)
  let good = nextReps <= 1 ? 1 : nextReps === 2 ? 6 : Math.round(ivl * card.easeFactor);
  good = Math.max(good, hard + 1);

  // Easy: max(Good + 1, round(Good * 1.3))
  const easy = Math.max(good + 1, Math.round(good * 1.3));

  const cap = (n: number) => Math.min(ORACLE_MAX_INTERVAL, n);
  return { hard: cap(hard), good: cap(good), easy: cap(easy) };
}

export function oracleSchedule(card: SRSCard, rating: Rating, now: number = Date.now()): SRSCard {
  const today = srsToday(now);
  const calendarToday = toDateStr(new Date(now));

  // History copy
  const history = [...(card.history ?? [])];

  // New or Learning phase
  if (card.state === 'new' || card.state === 'learning' || card.reps === 0) {
    if (rating === 1) {
      // Again: 1m learning step
      const nextCard: SRSCard = {
        ...card,
        state: 'learning',
        step: 0,
        dueAt: now + 1 * 60_000,
        dueDate: today,
        easeFactor: !card.relearning
          ? Math.round(Math.max(1.3, card.easeFactor - 0.2) * 100) / 100
          : card.easeFactor,
        lastReviewed: now,
      };
      history.push({ t: now, r: rating, ivl: nextCard.interval, ef: nextCard.easeFactor, s: card.state });
      nextCard.history = history.slice(-60);
      return nextCard;
    }
    if (rating === 2) {
      // Hard: 5m learning step
      const nextCard: SRSCard = {
        ...card,
        state: 'learning',
        step: 0,
        dueAt: now + 5 * 60_000,
        dueDate: today,
        easeFactor: !card.relearning
          ? Math.round(Math.max(1.3, card.easeFactor - 0.14) * 100) / 100
          : card.easeFactor,
        lastReviewed: now,
      };
      history.push({ t: now, r: rating, ivl: nextCard.interval, ef: nextCard.easeFactor, s: card.state });
      nextCard.history = history.slice(-60);
      return nextCard;
    }
    if (rating === 3) {
      // Good: graduate 1d
      const interval = 1;
      const nextCard: SRSCard = {
        ...card,
        state: 'review',
        relearning: false,
        step: 0,
        dueAt: undefined,
        reps: Math.max(1, card.reps + 1),
        interval,
        dueDate: addDays(calendarToday, interval),
        lastReviewed: now,
      };
      history.push({ t: now, r: rating, ivl: interval, ef: nextCard.easeFactor, s: card.state });
      nextCard.history = history.slice(-60);
      return nextCard;
    }
    // Easy: graduate 4d (+0.10 ease)
    const interval = 4;
    const nextCard: SRSCard = {
      ...card,
      state: 'review',
      relearning: false,
      step: 0,
      dueAt: undefined,
      reps: Math.max(1, card.reps + 1),
      interval,
      easeFactor: Math.round(Math.max(1.3, card.easeFactor + 0.1) * 100) / 100,
      dueDate: addDays(calendarToday, interval),
      lastReviewed: now,
    };
    history.push({ t: now, r: rating, ivl: interval, ef: nextCard.easeFactor, s: card.state });
    nextCard.history = history.slice(-60);
    return nextCard;
  }

  // Review phase (SM-2)
  if (rating === 1) {
    // Lapse (Again)
    const lapses = (card.lapses ?? 0) + 1;
    const easeFactor = Math.round(Math.max(ORACLE_MIN_EASE, card.easeFactor - 0.2) * 100) / 100;
    const nextCard: SRSCard = {
      ...card,
      state: 'learning',
      reps: 0,
      lapses,
      easeFactor,
      interval: 1,
      relearning: true,
      step: 0,
      dueAt: now + 10 * 60_000, // RELEARNING_STEPS = [10]
      dueDate: today,
      lastReviewed: now,
    };
    history.push({ t: now, r: rating, ivl: 1, ef: easeFactor, s: card.state });
    nextCard.history = history.slice(-60);
    return nextCard;
  }

  // Review phase rating 2, 3, 4
  const quality = rating === 2 ? 3 : rating === 3 ? 4 : 5;
  const ivls = oracleReviewIntervals(card);
  const interval = rating === 2 ? ivls.hard : rating === 3 ? ivls.good : ivls.easy;
  const easeFactor = oracleSm2Ease(card.easeFactor, quality);

  const nextCard: SRSCard = {
    ...card,
    state: 'review',
    reps: card.reps + 1,
    interval,
    easeFactor,
    dueDate: addDays(calendarToday, interval),
    dueAt: undefined,
    step: 0,
    lastReviewed: now,
  };
  history.push({ t: now, r: rating, ivl: interval, ef: easeFactor, s: card.state });
  nextCard.history = history.slice(-60);
  return nextCard;
}

// ----------------------------------------------------------------------------
// 2. Reference Counts Oracle
// ----------------------------------------------------------------------------

export function oracleDeckCounts(
  deck: Deck,
  folder?: Folder,
  allDecksInFolder?: Deck[],
  now: number = Date.now(),
): CountsBreakdown {
  const today = srsToday(now);

  const daily = deck.daily?.date === today
    ? deck.daily
    : { newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 };

  const deckNewLeft = Math.max(0, deck.settings.newPerDay + (daily.newBonus ?? 0) - daily.newDone);
  const deckReviewLeft = Math.max(0, deck.settings.reviewsPerDay + (daily.reviewBonus ?? 0) - daily.reviewDone);

  let folderRemainingNew = Number.POSITIVE_INFINITY;
  if (folder) {
    const cap = folder.settings?.newPerDay !== undefined
      ? Math.max(0, Math.round(folder.settings.newPerDay))
      : ORACLE_DEFAULT_FOLDER_CAP;
    const fDecks = allDecksInFolder ?? [deck];
    let done = 0;
    let bonus = 0;
    for (const d of fDecks) {
      if (d.folderId === folder.id && d.daily && d.daily.date === today) {
        done += d.daily.newDone;
        bonus += d.daily.newBonus || 0;
      }
    }
    folderRemainingNew = Math.max(0, cap + bonus - done);
  }

  let newTotal = 0;
  let learningSoon = 0;
  let learningTotal = 0;
  let reviewDue = 0;
  let learned = 0;
  let mature = 0;
  let totalActive = 0;

  for (const c of deck.cards) {
    if (c.hidden) continue;
    totalActive++;
    if (c.state === 'new') {
      newTotal++;
    } else if (c.state === 'learning') {
      learningTotal++;
      if ((c.dueAt ?? 0) <= now + ORACLE_LEARN_AHEAD_MS) {
        learningSoon++;
      }
    } else {
      learned++;
      if (c.interval >= ORACLE_MATURE_INTERVAL) mature++;
      if (c.dueDate <= today) reviewDue++;
    }
  }

  const effectiveNewLimit = Math.min(deckNewLeft, folderRemainingNew);
  const newCount = Math.max(0, Math.min(newTotal, effectiveNewLimit));
  const reviewCount = Math.max(0, Math.min(reviewDue, deckReviewLeft));
  const started = learningTotal + learned;
  const totalDue = newCount + learningSoon + reviewCount;

  return {
    new: newCount,
    learning: learningSoon,
    review: reviewCount,
    newTotal,
    learningTotal,
    reviewDueTotal: reviewDue,
    total: totalActive,
    totalDue,
    learned,
    mature,
    started,
    isStarted: started > 0,
    progressPct: totalActive > 0 ? Math.round((started / totalActive) * 100) : 0,
    masteryPct: totalActive > 0 ? Math.round((learned / totalActive) * 100) : 0,
  };
}

export function oracleQueueCounts(
  decks: Deck[],
  folders: Folder[] = [],
  now: number = Date.now(),
): CountsBreakdown {
  const folderMap = new Map<string, Folder>();
  for (const f of folders) folderMap.set(f.id, f);

  const folderDecksMap = new Map<string, Deck[]>();
  const unassignedDecks: Deck[] = [];

  for (const d of decks) {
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

  for (const [folderId, fDecks] of folderDecksMap.entries()) {
    const folder = folderMap.get(folderId)!;
    const today = srsToday(now);
    const cap = folder.settings?.newPerDay !== undefined
      ? Math.max(0, Math.round(folder.settings.newPerDay))
      : ORACLE_DEFAULT_FOLDER_CAP;

    let folderNewDone = 0;
    let folderNewBonus = 0;
    for (const d of fDecks) {
      if (d.daily?.date === today) {
        folderNewDone += d.daily.newDone;
        folderNewBonus += d.daily.newBonus || 0;
      }
    }
    const folderNewLimit = Math.max(0, cap + folderNewBonus - folderNewDone);

    let folderNewTotal = 0;
    let folderLearningSoon = 0;
    let folderLearningTotal = 0;
    let folderReviewDue = 0;
    let folderLearned = 0;
    let folderMature = 0;
    let folderTotalCards = 0;
    let folderReviewCount = 0;

    for (const d of fDecks) {
      const daily = d.daily?.date === today ? d.daily : { reviewDone: 0, reviewBonus: 0 };
      const reviewLeft = Math.max(0, d.settings.reviewsPerDay + (daily.reviewBonus ?? 0) - daily.reviewDone);
      let deckReviewDue = 0;

      for (const c of d.cards) {
        if (c.hidden) continue;
        folderTotalCards++;
        if (c.state === 'new') {
          folderNewTotal++;
        } else if (c.state === 'learning') {
          folderLearningTotal++;
          if ((c.dueAt ?? 0) <= now + ORACLE_LEARN_AHEAD_MS) {
            folderLearningSoon++;
          }
        } else {
          folderLearned++;
          if (c.interval >= ORACLE_MATURE_INTERVAL) folderMature++;
          if (c.dueDate <= today) {
            folderReviewDue++;
            deckReviewDue++;
          }
        }
      }
      folderReviewCount += Math.min(deckReviewDue, reviewLeft);
    }

    const folderNewCount = Math.max(0, Math.min(folderNewTotal, folderNewLimit));
    totalNew += folderNewCount;
    totalLearning += folderLearningSoon;
    totalReview += folderReviewCount;
    totalNewBacklog += folderNewTotal;
    totalLearningBacklog += folderLearningTotal;
    totalReviewDueBacklog += folderReviewDue;
    totalCardsCount += folderTotalCards;
    totalLearned += folderLearned;
    totalMature += folderMature;
  }

  for (const d of unassignedDecks) {
    const dCounts = oracleDeckCounts(d, undefined, undefined, now);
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
