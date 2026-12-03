import type { CardState, DailyCounters, Deck, Rating, ReviewLogEntry, SRSCard } from '../types';
import { addDays, dayStartTimestamp, formatDays, formatMinutes, srsToday, toDateStr } from './date';
import {
  fsrsGradePreviewLabel,
  fsrsPreviewLabels,
  fsrsReviewIntervals,
  getDeckDesiredRetention,
  getDeckScheduler,
  isWholeGrade,
  nearestRating,
  scheduleFsrs,
  scheduleFsrsGrade,
  type SchedulerType,
} from './fsrs';

export interface ScheduleOptions {
  deckId?: string | null;
  scheduler?: SchedulerType;
  desiredRetention?: number;
  now?: number;
}

function resolveScheduleOptions(options?: ScheduleOptions): {
  scheduler: SchedulerType;
  desiredRetention: number;
} {
  if (!options) return { scheduler: 'sm2', desiredRetention: 0.9 };
  const scheduler = options.scheduler ?? getDeckScheduler(options.deckId, undefined);
  const desiredRetention = options.desiredRetention ?? getDeckDesiredRetention(options.deckId, undefined);
  return { scheduler, desiredRetention };
}

/**
 * SM-2 spaced-repetition engine with Anki-style learning steps.
 *
 * Review-phase intervals follow SuperMemo-2:
 *     I(1) = 1 day, I(2) = 6 days, I(n) = round(I(n-1) * EF)   for n > 2
 * Ease factor update (canonical SM-2):
 *     EF' = EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)),  EF' >= 1.3
 * Rating -> quality mapping: Hard = q3 (-0.14), Good = q4 (±0), Easy = q5 (+0.10).
 * Again (lapse) resets reps to 0 and applies Anki's fixed −0.20 penalty (SM-2's q<3 formula
 * would remove up to 0.8 per lapse, which collapses ease far too aggressively in practice).
 *
 * Modifiers (Anki):
 *   Hard  -> max(I + 1, round(I * 1.2))
 *   Easy  -> max(Good + 1, round(Good * 1.3))
 * New cards pass through minute-level learning steps before graduating; lapsed cards go through
 * relearning steps before returning to review.
 */

export const LEARNING_STEPS = [1, 5]; // 1m, 5m
export const RELEARNING_STEPS = [10]; // 10m lapse relearn
export const GRADUATING_INTERVAL = 1; // days
export const EASY_INTERVAL = 4; // days
export const STARTING_EASE = 2.5;
export const MIN_EASE = 1.3;
export const HARD_MULTIPLIER = 1.2;
export const EASY_BONUS = 1.3;
export const LAPSE_EASE_PENALTY = 0.2;
export const MAX_INTERVAL = 36_500;
export const LEARN_AHEAD_MS = 20 * 60_000;
export const MATURE_INTERVAL = 21;
export const HISTORY_CAP = 60;

export const RATING_LABELS: Record<Rating, string> = { 1: 'Again', 2: 'Hard', 3: 'Good', 4: 'Easy' };
const QUALITY: Record<Exclude<Rating, 1>, number> = { 2: 3, 3: 4, 4: 5 };

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface LearningIntervalItem {
  label: string;
  intervalMinutes: number;
  intervalDays: number;
  nextState: 'learning' | 'review';
}

/**
 * Calculation for Next Intervals when card is New / Learning (reps === 0 or state === 'learning' | 'new').
 * Strictly: Again = 1m, Hard = 5m, Good = 1d, Easy = 4d
 */
export function getLearningIntervals(_card?: SRSCard): {
  again: LearningIntervalItem;
  hard: LearningIntervalItem;
  good: LearningIntervalItem;
  easy: LearningIntervalItem;
} {
  return {
    again: { label: '1m', intervalMinutes: 1, intervalDays: 0, nextState: 'learning' as const },
    hard:  { label: '5m', intervalMinutes: 5, intervalDays: 0, nextState: 'learning' as const },
    good:  { label: '1d', intervalMinutes: 0, intervalDays: 1, nextState: 'review' as const },
    easy:  { label: '4d', intervalMinutes: 0, intervalDays: 4, nextState: 'review' as const },
  };
}

/** Canonical SM-2 ease-factor update. */
export function sm2Ease(ef: number, q: number): number {
  const next = ef + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
  return round2(Math.max(MIN_EASE, next));
}

/** Review-phase intervals for Hard/Good/Easy given the current card (computed with pre-update ease). */
export function reviewIntervals(
  card: SRSCard | (Pick<SRSCard, 'reps' | 'interval' | 'easeFactor'> & Partial<Pick<SRSCard, 'id' | 'front' | 'back' | 'dueDate' | 'state' | 'lapses' | 'history' | 'lastReviewed' | 'fsrs' | 'sm2'>>),
  options?: ScheduleOptions,
) {
  const resolved = resolveScheduleOptions(options);
  if (resolved.scheduler === 'fsrs') {
    const fullCard: SRSCard = {
      id: (card as SRSCard).id || 'tmp',
      front: (card as SRSCard).front || '',
      back: (card as SRSCard).back || '',
      reps: card.reps,
      interval: card.interval,
      easeFactor: card.easeFactor,
      dueDate: (card as SRSCard).dueDate || '',
      state: card.state ?? 'review',
      lapses: card.lapses,
      history: card.history,
      lastReviewed: card.lastReviewed,
      fsrs: (card as SRSCard).fsrs,
      sm2: (card as SRSCard).sm2,
    };
    return fsrsReviewIntervals(
      fullCard,
      resolved.desiredRetention,
      options?.now ?? Date.now(),
    );
  }
  const ivl = Math.max(1, card.interval);
  const nextReps = card.reps + 1;
  const hard = Math.max(ivl + 1, Math.round(ivl * HARD_MULTIPLIER));
  let good = nextReps <= 1 ? 1 : nextReps === 2 ? 6 : Math.round(ivl * card.easeFactor);
  good = Math.max(good, hard + 1);
  const easy = Math.max(good + 1, Math.round(good * EASY_BONUS));
  const cap = (n: number) => Math.min(MAX_INTERVAL, n);
  return { hard: cap(hard), good: cap(good), easy: cap(easy) };
}

function graduate(c: SRSCard, interval: number, today: string): SRSCard {
  return {
    ...c,
    state: 'review',
    relearning: false,
    step: 0,
    dueAt: undefined,
    reps: Math.max(1, c.reps + 1),
    interval,
    dueDate: addDays(today, interval),
  };
}

function toLearning(c: SRSCard, step: number, delayMin: number, now: number, today: string): SRSCard {
  return { ...c, state: 'learning', step, dueAt: now + Math.round(delayMin * 60_000), dueDate: today };
}

/** Pure function: returns the card after answering with `rating` at time `now`. */
/**
 * Schedules from an experimental fractional grade in [1, 4]. FSRS decks interpolate between the
 * neighbouring outcomes; SM-2 decks (whose maths has no fractional form) use the nearest rating.
 */
export function scheduleGrade(card: SRSCard, grade: number, now: number = Date.now(), options?: ScheduleOptions): SRSCard {
  const resolved = resolveScheduleOptions(options);
  if (resolved.scheduler === 'fsrs') {
    return scheduleFsrsGrade(card, grade, now, resolved.desiredRetention);
  }
  return schedule(card, nearestRating(grade), now, options);
}

/**
 * Exact moment a card would next be due if rated with this grade (whole or in-between).
 * Used to show the calendar day next to the interval while grading ("4.3d · Mon").
 */
export function previewGradeDue(card: SRSCard, grade: number, now: number = Date.now(), options?: ScheduleOptions): number {
  const next = scheduleGrade(card, grade, now, options);
  if (next.state === 'learning' && next.dueAt) return next.dueAt;
  if (next.fsrs?.due && next.fsrs.lastReview === now) return next.fsrs.due;
  return now + Math.max(0, next.interval) * 86_400_000;
}

/** Interval preview label for a fractional grade (falls back to the nearest rating under SM-2). */
export function previewGradeLabel(card: SRSCard, grade: number, now: number = Date.now(), options?: ScheduleOptions): string {
  const resolved = resolveScheduleOptions(options);
  if (resolved.scheduler === 'fsrs' && !isWholeGrade(grade)) {
    return fsrsGradePreviewLabel(card, grade, now, resolved.desiredRetention);
  }
  return previewLabels(card, now, options)[nearestRating(grade)];
}

export function schedule(card: SRSCard, rating: Rating, now: number = Date.now(), options?: ScheduleOptions): SRSCard {
  const resolved = resolveScheduleOptions(options);
  if (resolved.scheduler === 'fsrs') {
    return scheduleFsrs(card, rating, now, resolved.desiredRetention);
  }
  const today = srsToday(now);
  const calendarToday = toDateStr(new Date(now));
  const lastIvl = card.interval;
  const elapsedDays = card.lastReviewed ? Math.max(0, (now - card.lastReviewed) / 86_400_000) : 0;
  const stateBefore: CardState = card.state;
  let next: SRSCard;

  // New or Learning phase (reps === 0 or state === 'new' | 'learning')
  if (card.state === 'new' || card.state === 'learning' || card.reps === 0) {
    const learningIvl = getLearningIntervals(card);

    switch (rating) {
      case 1: // Again: 1m (-0.20 ease penalty across learning phase)
        next = toLearning(card, 0, learningIvl.again.intervalMinutes, now, today);
        if (!card.relearning) {
          next.easeFactor = round2(Math.max(MIN_EASE, card.easeFactor - LAPSE_EASE_PENALTY));
        }
        break;
      case 2: // Hard: 5m (-0.14 ease penalty across learning phase)
        next = toLearning(card, 0, learningIvl.hard.intervalMinutes, now, today);
        if (!card.relearning) {
          next.easeFactor = sm2Ease(card.easeFactor, QUALITY[2]);
        }
        break;
      case 3: // Good: 1d (preserve ease)
        next = graduate(card, learningIvl.good.intervalDays, calendarToday);
        break;
      case 4: // Easy: 4d (+0.10 ease)
      default:
        next = {
          ...graduate(card, learningIvl.easy.intervalDays, calendarToday),
          easeFactor: sm2Ease(card.easeFactor, 5),
        };
        break;
    }
  } else {
    // Review phase (SM-2)
    if (rating === 1) {
      next = {
        ...card,
        reps: 0,
        lapses: (card.lapses ?? 0) + 1,
        easeFactor: round2(Math.max(MIN_EASE, card.easeFactor - LAPSE_EASE_PENALTY)),
        interval: 1,
        relearning: true,
      };
      next =
        RELEARNING_STEPS.length > 0
          ? toLearning(next, 0, RELEARNING_STEPS[0], now, today)
          : graduate(next, 1, calendarToday);
    } else {
      const ivls = reviewIntervals(card);
      const interval = rating === 2 ? ivls.hard : rating === 3 ? ivls.good : ivls.easy;
      next = {
        ...card,
        state: 'review',
        reps: card.reps + 1,
        interval,
        easeFactor: sm2Ease(card.easeFactor, QUALITY[rating]),
        dueDate: addDays(calendarToday, interval),
        dueAt: undefined,
        step: 0,
      };
    }
  }

  // Preserve isolated SM-2 state
  const sm2 = {
    reps: next.reps,
    interval: next.interval,
    easeFactor: next.easeFactor,
    dueDate: next.dueDate,
    state: next.state,
    lapses: next.lapses ?? 0,
    step: next.step,
    dueAt: next.dueAt,
    relearning: next.relearning,
    lastReviewed: now,
  };

  // Section 1 Step 4: Append immutable log entry (no deletion or capping)
  const logEntry: ReviewLogEntry = {
    cardId: card.id,
    t: now,
    r: rating,
    ivl: next.interval,
    ef: next.easeFactor,
    s: stateBefore,
    lastIvl,
    elapsedDays: round2(elapsedDays),
    stateAfter: next.relearning ? 'relearning' : next.state,
    scheduler: 'sm2',
  };

  const history = [...(card.history ?? []), logEntry].slice(-HISTORY_CAP);

  return { ...next, sm2, fsrs: card.fsrs, lastReviewed: now, history };
}

/** Next-interval labels for the four rating buttons. */
export function previewLabels(card: SRSCard, now: number = Date.now(), options?: ScheduleOptions): Record<Rating, string> {
  const resolved = resolveScheduleOptions(options);
  if (resolved.scheduler === 'fsrs') {
    return fsrsPreviewLabels(card, now, resolved.desiredRetention);
  }
  if (card.state === 'new' || card.state === 'learning' || card.reps === 0) {
    const ivls = getLearningIntervals(card);
    return {
      1: ivls.again.label,
      2: ivls.hard.label,
      3: ivls.good.label,
      4: ivls.easy.label,
    };
  }
  const out = {} as Record<Rating, string>;
  ([1, 2, 3, 4] as Rating[]).forEach((r) => {
    const c = schedule(card, r, now);
    out[r] = c.state === 'learning' && c.dueAt ? formatMinutes((c.dueAt - now) / 60_000) : formatDays(c.interval);
  });
  return out;
}

export function resetCard(card: SRSCard, today: string = srsToday(), now: number = Date.now()): SRSCard {
  return {
    ...card,
    reps: 0,
    interval: 0,
    easeFactor: STARTING_EASE,
    dueDate: today,
    state: 'new',
    step: 0,
    dueAt: undefined,
    relearning: false,
    lapses: 0,
    testMisses: 0,
    gameMisses: 0,
    lastReviewed: undefined,
    resetAt: now,
    fsrs: undefined,
    sm2: undefined,
    history: [],
  };
}

// ---------------------------------------------------------------------------------------------
// Queue / scheduling helpers (deck level)
// ---------------------------------------------------------------------------------------------

export function dailyFor(deck: Deck, today: string): DailyCounters {
  return deck.daily && deck.daily.date === today
    ? deck.daily
    : { date: today, newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 };
}

export function limitsLeft(deck: Deck, today: string) {
  const d = dailyFor(deck, today);
  return {
    newLeft: Math.max(0, deck.settings.newPerDay + d.newBonus - d.newDone),
    reviewLeft: Math.max(0, deck.settings.reviewsPerDay + d.reviewBonus - d.reviewDone),
  };
}

const DAY_MS = 86_400_000;

/**
 * Exact moment a review card becomes due, measured in 24-hour periods from its last review
 * (1d = 24h, 2d = 48h ...) instead of "the next calendar day". Derived only from fields that
 * already sync (lastReviewed + interval, or the FSRS due timestamp), so no schema change.
 * Returns null when the card's calendar dueDate was moved by something other than a review
 * (vacation spreading, manual reschedule, imports), in which case the calendar date rules.
 */
export function reviewDueMoment(c: SRSCard): number | null {
  if (c.state !== 'review' || !c.lastReviewed) return null;
  let moment: number | null = null;
  if (c.fsrs && c.fsrs.state === 'Review' && c.fsrs.lastReview === c.lastReviewed && c.fsrs.due) {
    moment = c.fsrs.due;
  } else if (c.interval > 0) {
    moment = c.lastReviewed + c.interval * DAY_MS;
  }
  if (moment === null) return null;
  return toDateStr(new Date(moment)) === c.dueDate ? moment : null;
}

export const isReviewDue = (c: SRSCard, today: string, now: number = Date.now()): boolean => {
  if (c.state !== 'review') return false;
  const moment = reviewDueMoment(c);
  if (moment !== null) return moment <= now;
  return c.dueDate <= today;
};

export interface DeckCounts {
  new: number;
  learning: number;
  review: number;
  newTotal: number;
  learningTotal: number;
  reviewDueTotal: number;
  total: number;
  learned: number;
  mature: number;
}

export function deckCounts(deck: Deck, now: number = Date.now()): DeckCounts {
  const today = srsToday(now);
  const { newLeft, reviewLeft } = limitsLeft(deck, today);
  let newTotal = 0;
  let learningSoon = 0;
  let learningTotal = 0;
  let reviewDue = 0;
  let learned = 0;
  let mature = 0;
  for (const c of deck.cards) {
    if (c.hidden) continue;
    if (c.state === 'new') newTotal++;
    else if (c.state === 'learning') {
      learningTotal++;
      if ((c.dueAt ?? 0) <= now + LEARN_AHEAD_MS) learningSoon++;
    } else {
      learned++;
      if (c.interval >= MATURE_INTERVAL) mature++;
      if (isReviewDue(c, today, now)) reviewDue++;
    }
  }
  return {
    new: Math.min(newTotal, newLeft),
    learning: learningSoon,
    review: Math.min(reviewDue, reviewLeft),
    newTotal,
    learningTotal,
    reviewDueTotal: reviewDue,
    total: deck.cards.filter((c) => !c.hidden).length,
    learned,
    mature,
  };
}

export type CardFilter = 'all' | 'learned' | 'new';

/**
 * Chooses the next card to show:
 *   1. learning cards whose step is due now (if filter != 'new')
 *   2. due review cards within today's review limit (if filter != 'new')
 *   3. new cards within today's new limit (if filter != 'learned')
 *   4. learning cards due within learn-ahead window (if filter != 'new')
 */
export function pickNext(
  deck: Deck,
  now: number = Date.now(),
  avoidId?: string,
  filter: CardFilter = 'all',
): SRSCard | null {
  const today = srsToday(now);
  const { newLeft, reviewLeft } = limitsLeft(deck, today);
  const byDueAt = (a: SRSCard, b: SRSCard) => (a.dueAt ?? 0) - (b.dueAt ?? 0);
  const eligibleCards = deck.cards.filter((c) => !c.hidden);

  if (filter !== 'new') {
    const learning = eligibleCards.filter((c) => c.state === 'learning').sort(byDueAt);
    const learningNow = learning.filter((c) => (c.dueAt ?? 0) <= now);
    if (learningNow.length) return learningNow.find((c) => c.id !== avoidId) ?? learningNow[0];

    if (reviewLeft > 0) {
      const reviews = eligibleCards
        .filter((c) => isReviewDue(c, today, now))
        .sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0));
      if (reviews.length) return reviews[0];
    }
  }

  if (filter !== 'learned') {
    if (newLeft > 0) {
      const fresh = eligibleCards.find((c) => c.state === 'new');
      if (fresh) return fresh;
    }
  }

  if (filter !== 'new') {
    const learning = eligibleCards.filter((c) => c.state === 'learning').sort(byDueAt);
    const ahead = learning.filter((c) => (c.dueAt ?? 0) <= now + LEARN_AHEAD_MS);
    if (ahead.length) return ahead.find((c) => c.id !== avoidId) ?? ahead[0];
  }

  return null;
}

/** When the next card in this deck becomes available, if ever. */
export function nextDueAt(deck: Deck, now: number = Date.now()): number | null {
  const today = srsToday(now);
  const { newLeft } = limitsLeft(deck, today);
  let best: number | null = null;
  const consider = (t: number) => {
    if (best === null || t < best) best = t;
  };
  const tomorrowStart = dayStartTimestamp(addDays(today, 1));
  for (const c of deck.cards) {
    if (c.state === 'learning') consider(c.dueAt ?? now);
    else if (c.state === 'review') {
      const moment = reviewDueMoment(c);
      // Already due but not shown means a daily limit is holding it back: it comes back tomorrow.
      if (moment !== null) consider(moment > now ? moment : tomorrowStart);
      else consider(c.dueDate > today ? dayStartTimestamp(c.dueDate) : tomorrowStart);
    }
    else if (c.state === 'new' && newLeft === 0) consider(tomorrowStart);
  }
  return best;
}

/** Daily counters after answering a card that was in `prevState`. */
export function bumpDaily(deck: Deck, prevState: SRSCard['state'], now: number): DailyCounters {
  const d = { ...dailyFor(deck, srsToday(now)) };
  if (prevState === 'new') d.newDone++;
  else if (prevState === 'review') d.reviewDone++;
  return d;
}
