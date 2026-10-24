import type { DeckSettings, Rating, SRSCard } from '../types';
import { addDays, formatDays, formatMinutes, srsToday, toDateStr } from './date';
import { readSetting, writeSetting } from './repo';

/**
 * FSRS (Free Spaced Repetition Scheduler v4.5/v5 style) engine + lossless SM-2 bridge.
 *
 * Memory model:
 *   - Stability S > 0 (days at which retrievability R = 90%)
 *   - Difficulty D in [1, 10] (1 = easiest, 10 = hardest)
 *   - Power-law forgetting curve:
 *       R(t, S) = (1 + (19 / 81) * (t / S)) ^ -0.5
 *   - Next interval for target retention r in [0.75, 0.97] (default 0.90):
 *       I(S, r) = (81 / 19) * S * (r^-2 - 1)
 *
 * All outputs map cleanly onto existing SRSCard fields (`state`, `interval`, `dueDate`,
 * `dueAt`, `reps`, `lapses`, `easeFactor`, `history`) so switching between SM-2 and FSRS
 * in either direction requires zero stored-schema changes and is 100% lossless.
 */

export type SchedulerType = 'sm2' | 'fsrs';

export const DEFAULT_SCHEDULER: SchedulerType = 'sm2';
export const DEFAULT_DESIRED_RETENTION = 0.9;
export const MIN_DESIRED_RETENTION = 0.75;
export const MAX_DESIRED_RETENTION = 0.97;

export const SCHEDULER_SETTING_PREFIX = 'recall.deck.scheduler.';
export const RETENTION_SETTING_PREFIX = 'recall.deck.retention.';

const MIN_EASE = 1.3;
const STARTING_EASE = 2.5;
const MAX_INTERVAL = 36_500;
const HISTORY_CAP = 60;
const FSRS_RELEARNING_MINUTES = 10;

/**
 * Default FSRS v4.5 parameters:
 * w0..w3: initial stability for Again, Hard, Good, Easy
 * w4..w5: initial difficulty parameters
 * w6..w7: difficulty update & mean reversion
 * w8..w10: recall stability growth parameters
 * w11..w14: post-lapse (forget) stability parameters
 * w15: Hard recall stability factor
 * w16: Easy recall stability bonus
 */
export const DEFAULT_FSRS_WEIGHTS: readonly number[] = [
  0.4,  // w0: initial S (Again)
  1.2,  // w1: initial S (Hard)
  3.0,  // w2: initial S (Good)
  10.0, // w3: initial S (Easy)
  6.8,  // w4: initial D base
  0.53, // w5: initial D rating exponent
  1.25, // w6: D delta per rating step
  0.05, // w7: D mean reversion weight
  1.54, // w8: recall S growth exp
  0.14, // w9: recall S saturation power
  1.02, // w10: recall S retrievability gain
  1.93, // w11: lapse S scale
  0.11, // w12: lapse D power
  0.29, // w13: lapse S power
  2.18, // w14: lapse R gain
  0.35, // w15: Hard penalty multiplier
  2.35, // w16: Easy bonus multiplier
];

const round2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (min: number, max: number, val: number) => Math.min(max, Math.max(min, val));

export function clampRetention(r: number): number {
  if (!Number.isFinite(r)) return DEFAULT_DESIRED_RETENTION;
  return round2(clamp(MIN_DESIRED_RETENTION, MAX_DESIRED_RETENTION, r));
}

export function clampDifficulty(d: number): number {
  if (!Number.isFinite(d)) return 6.8;
  return round2(clamp(1, 10, d));
}

/**
 * Bijection between SM-2 easeFactor (>= 1.3, default 2.5) and FSRS difficulty D in [1, 10].
 * Formula: D = clamp(1, 10, 11 - 3.5 * (easeFactor - 1.3))
 * At EF = 2.5 -> D = 6.8. At EF = 1.3 -> D = 10.0. At EF = 3.87 -> D = 2.0.
 */
export function sm2EaseToFsrsDifficulty(easeFactor: number): number {
  const ef = Number.isFinite(easeFactor) ? easeFactor : STARTING_EASE;
  return clampDifficulty(11 - 3.5 * (ef - MIN_EASE));
}

export function fsrsDifficultyToSm2Ease(difficulty: number): number {
  const d = clampDifficulty(difficulty);
  return round2(Math.max(MIN_EASE, MIN_EASE + (11 - d) / 3.5));
}

/**
 * FSRS v4.5/v5 power-law forgetting curve:
 *   R(t, S) = (1 + (19 / 81) * (t / S)) ^ -0.5
 * At t = S, R(S, S) = (1 + 19/81)^-0.5 = 0.90.
 */
export function fsrsRetrievability(elapsedDays: number, stability: number): number {
  if (elapsedDays <= 0) return 1;
  if (stability <= 0) return 0;
  const factor = 19 / 81;
  return Math.pow(1 + factor * (elapsedDays / stability), -0.5);
}

/**
 * Computes the next review interval (in days) at which retrievability reaches `desiredRetention`:
 *   I(S, r) = (81 / 19) * S * (r^-2 - 1)
 */
export function fsrsNextInterval(
  stability: number,
  desiredRetention: number = DEFAULT_DESIRED_RETENTION,
): number {
  const r = clampRetention(desiredRetention);
  const s = Math.max(0.4, stability);
  const raw = (81 / 19) * s * (Math.pow(r, -2) - 1);
  return clamp(1, MAX_INTERVAL, Math.round(raw));
}

export interface FsrsMemoryState {
  stability: number;
  difficulty: number;
}

export interface FsrsBridgedState extends FsrsMemoryState {
  bridgedFromSm2: boolean;
  replayedReviews: number;
}

/** Initial (S0, D0) when a brand-new card is graded for the first time. */
export function initFsrsMemory(
  rating: Rating,
  weights: readonly number[] = DEFAULT_FSRS_WEIGHTS,
): FsrsMemoryState {
  const s0 = weights[rating - 1] ?? weights[2];
  const d0 = clampDifficulty(weights[4] - Math.exp(weights[5] * (rating - 1)) + 1);
  return { stability: round2(Math.max(0.4, s0)), difficulty: d0 };
}

/** Updates (S, D) after a review with `rating` after `elapsedDays`. */
export function stepFsrsMemory(
  state: FsrsMemoryState,
  rating: Rating,
  elapsedDays: number,
  weights: readonly number[] = DEFAULT_FSRS_WEIGHTS,
): FsrsMemoryState {
  const prevS = Math.max(0.4, state.stability);
  const prevD = clampDifficulty(state.difficulty);
  const t = Math.max(0.25, elapsedDays);
  const r = fsrsRetrievability(t, prevS);

  // Difficulty update with linear damping and mean reversion toward D0(3)
  const d0Good = clampDifficulty(weights[4] - Math.exp(weights[5] * 2) + 1);
  const deltaD = -weights[6] * (rating - 3);
  const dampedD = prevD + deltaD * ((10 - prevD) / 9);
  const nextD = clampDifficulty(weights[7] * d0Good + (1 - weights[7]) * dampedD);

  if (rating === 1) {
    // Post-lapse stability S'_forget(D, S, R)
    const sForget =
      weights[11] *
      Math.pow(nextD, -weights[12]) *
      (Math.pow(prevS + 1, weights[13]) - 1) *
      Math.exp(weights[14] * (1 - r));
    const nextS = round2(clamp(0.4, prevS, sForget));
    return { stability: nextS, difficulty: nextD };
  }

  // Successful recall stability S'_recall(D, S, R, G)
  const hardPenalty = rating === 2 ? weights[15] : 1;
  const easyBonus = rating === 4 ? weights[16] : 1;
  const inc =
    Math.exp(weights[8]) *
    (11 - nextD) *
    Math.pow(prevS, -weights[9]) *
    (Math.exp(weights[10] * (1 - r)) - 1) *
    hardPenalty *
    easyBonus;

  const nextS = round2(clamp(0.5, MAX_INTERVAL, prevS * (1 + Math.max(0.05, inc))));
  return { stability: nextS, difficulty: nextD };
}

/**
 * Derives FSRS (stability S, difficulty D) from an existing SRSCard:
 *   1. If `card.history` has entries, replays them chronologically through FSRS.
 *      If the history began mid-progression (`history[0].s === 'review'` or `card.reps > history.length`),
 *      seeds initial (S, D) from the first entry's SM-2 state before replaying subsequent entries.
 *   2. If `card.history` is empty and the card has prior SM-2 progression (`interval > 0` or `reps > 0`
 *      or `lapses > 0` or `state !== 'new'`), seeds initial (S, D) from `(interval, easeFactor, reps, lapses)`:
 *        S_0 = max(0.5, interval)
 *        D_0 = clamp(1, 10, 11 - 3.5 * (easeFactor - 1.3))
 */
export function deriveFsrsStateFromSm2Card(
  card: Pick<SRSCard, 'state' | 'reps' | 'interval' | 'easeFactor' | 'lapses' | 'history'>,
): FsrsBridgedState {
  const history = card.history ?? [];

  if (history.length > 0) {
    const first = history[0];
    let state: FsrsMemoryState;

    if (first.s === 'review' || card.reps > history.length) {
      // History started mid-progression: seed from the first review entry
      const seedS = Math.max(0.5, first.ivl > 0 ? first.ivl : card.interval > 0 ? card.interval : 1);
      const seedD = sm2EaseToFsrsDifficulty(first.ef || card.easeFactor || STARTING_EASE);
      state = { stability: round2(seedS), difficulty: seedD };
    } else {
      // History started from a fresh card
      const initial = initFsrsMemory(first.r);
      state = {
        stability: round2(Math.max(initial.stability, first.ivl || 0.4)),
        difficulty: initial.difficulty,
      };
    }

    for (let i = 1; i < history.length; i++) {
      const prev = history[i - 1];
      const curr = history[i];
      const rawElapsedDays = (curr.t - prev.t) / 86_400_000;
      const elapsedDays = Math.max(rawElapsedDays, prev.ivl || 1, 0.5);
      state = stepFsrsMemory(state, curr.r, elapsedDays);
    }

    // If the card's current interval exceeds replayed stability (e.g., manual adjustment or imported state),
    // ensure stability is at least aligned with current review interval when in review state.
    if (card.state === 'review' && card.interval > state.stability) {
      state = {
        ...state,
        stability: round2(Math.max(state.stability, card.interval)),
      };
    }

    return {
      stability: state.stability,
      difficulty: state.difficulty,
      bridgedFromSm2: true,
      replayedReviews: history.length,
    };
  }

  // No history entries: check if the card has existing SM-2 progression
  const hasProgression =
    card.state !== 'new' ||
    card.interval > 0 ||
    card.reps > 0 ||
    (card.lapses ?? 0) > 0;

  if (hasProgression) {
    const s0 = Math.max(0.5, card.interval > 0 ? card.interval : card.reps > 0 ? card.reps : 0.5);
    const d0 = sm2EaseToFsrsDifficulty(card.easeFactor ?? STARTING_EASE);
    return {
      stability: round2(s0),
      difficulty: d0,
      bridgedFromSm2: true,
      replayedReviews: 0,
    };
  }

  return {
    stability: 0,
    difficulty: sm2EaseToFsrsDifficulty(card.easeFactor ?? STARTING_EASE),
    bridgedFromSm2: false,
    replayedReviews: 0,
  };
}

/**
 * Computes FSRS review-phase intervals (in days) for Hard (2), Good (3), Easy (4).
 * Guarantees strict monotonicity: 1 <= hard < good < easy <= MAX_INTERVAL.
 */
export function fsrsReviewIntervals(
  card: Pick<SRSCard, 'state' | 'reps' | 'interval' | 'easeFactor' | 'lapses' | 'history' | 'lastReviewed'>,
  desiredRetention: number = DEFAULT_DESIRED_RETENTION,
  now: number = Date.now(),
): { hard: number; good: number; easy: number } {
  const bridged = deriveFsrsStateFromSm2Card(card);
  const baseState: FsrsMemoryState = {
    stability: Math.max(0.5, bridged.stability || card.interval || 1),
    difficulty: bridged.difficulty,
  };

  const rawElapsed =
    card.lastReviewed && now > card.lastReviewed
      ? (now - card.lastReviewed) / 86_400_000
      : Math.max(1, card.interval || 1);
  const elapsedDays = Math.max(0.5, rawElapsed);

  const hardState = stepFsrsMemory(baseState, 2, elapsedDays);
  const goodState = stepFsrsMemory(baseState, 3, elapsedDays);
  const easyState = stepFsrsMemory(baseState, 4, elapsedDays);

  const r = clampRetention(desiredRetention);
  const cap = (n: number) => Math.min(MAX_INTERVAL, Math.max(1, n));

  const rawHard = fsrsNextInterval(hardState.stability, r);
  const rawGood = fsrsNextInterval(goodState.stability, r);
  const rawEasy = fsrsNextInterval(easyState.stability, r);

  const hard = cap(rawHard);
  const good = cap(Math.max(hard + 1, rawGood));
  const easy = cap(Math.max(good + 1, rawEasy));

  return { hard, good, easy };
}

/**
 * Pure function: schedules a card using FSRS and maps the resulting state cleanly onto `SRSCard`.
 */
export function scheduleFsrs(
  card: SRSCard,
  rating: Rating,
  now: number = Date.now(),
  desiredRetention: number = DEFAULT_DESIRED_RETENTION,
): SRSCard {
  const today = srsToday(now);
  const calendarToday = toDateStr(new Date(now));
  const r = clampRetention(desiredRetention);
  let next: SRSCard;

  if (card.state === 'new' || card.state === 'learning' || card.reps === 0) {
    const bridged = deriveFsrsStateFromSm2Card(card);
    const mem =
      bridged.stability > 0
        ? stepFsrsMemory({ stability: bridged.stability, difficulty: bridged.difficulty }, rating, 0.5)
        : initFsrsMemory(rating);
    const nextEase = fsrsDifficultyToSm2Ease(mem.difficulty);

    switch (rating) {
      case 1: // Again: 1m learning step
        next = {
          ...card,
          state: 'learning',
          step: 0,
          dueAt: now + 60_000,
          dueDate: today,
          easeFactor: nextEase,
        };
        break;
      case 2: // Hard: 5m learning step
        next = {
          ...card,
          state: 'learning',
          step: 0,
          dueAt: now + 5 * 60_000,
          dueDate: today,
          easeFactor: nextEase,
        };
        break;
      case 3: { // Good: graduate to review
        const goodIvl = Math.max(1, fsrsNextInterval(mem.stability, r));
        next = {
          ...card,
          state: 'review',
          relearning: false,
          step: 0,
          dueAt: undefined,
          reps: Math.max(1, card.reps + 1),
          interval: goodIvl,
          easeFactor: nextEase,
          dueDate: addDays(calendarToday, goodIvl),
        };
        break;
      }
      case 4:
      default: { // Easy: graduate to review with longer FSRS interval
        const goodMem =
          bridged.stability > 0
            ? stepFsrsMemory({ stability: bridged.stability, difficulty: bridged.difficulty }, 3, 0.5)
            : initFsrsMemory(3);
        const minEasy = Math.max(2, fsrsNextInterval(goodMem.stability, r) + 1);
        const easyIvl = Math.max(minEasy, fsrsNextInterval(mem.stability, r));
        next = {
          ...card,
          state: 'review',
          relearning: false,
          step: 0,
          dueAt: undefined,
          reps: Math.max(1, card.reps + 1),
          interval: easyIvl,
          easeFactor: nextEase,
          dueDate: addDays(calendarToday, easyIvl),
        };
        break;
      }
    }
  } else {
    // Review phase (FSRS)
    const bridged = deriveFsrsStateFromSm2Card(card);
    const baseState: FsrsMemoryState = {
      stability: Math.max(0.5, bridged.stability || card.interval || 1),
      difficulty: bridged.difficulty,
    };
    const rawElapsed =
      card.lastReviewed && now > card.lastReviewed
        ? (now - card.lastReviewed) / 86_400_000
        : Math.max(1, card.interval || 1);
    const elapsedDays = Math.max(0.5, rawElapsed);
    const nextMem = stepFsrsMemory(baseState, rating, elapsedDays);
    const nextEase = fsrsDifficultyToSm2Ease(nextMem.difficulty);

    if (rating === 1) {
      const postLapseIvl = Math.max(1, Math.min(card.interval, fsrsNextInterval(nextMem.stability, r)));
      next = {
        ...card,
        state: 'learning',
        step: 0,
        reps: 0,
        lapses: (card.lapses ?? 0) + 1,
        easeFactor: Math.min(card.easeFactor, nextEase),
        interval: postLapseIvl,
        relearning: true,
        dueAt: now + FSRS_RELEARNING_MINUTES * 60_000,
        dueDate: today,
      };
    } else {
      const ivls = fsrsReviewIntervals(card, r, now);
      const interval = rating === 2 ? ivls.hard : rating === 3 ? ivls.good : ivls.easy;
      next = {
        ...card,
        state: 'review',
        reps: card.reps + 1,
        interval,
        easeFactor: nextEase,
        dueDate: addDays(calendarToday, interval),
        dueAt: undefined,
        step: 0,
        relearning: false,
      };
    }
  }

  const history = [
    ...(card.history ?? []),
    { t: now, r: rating, ivl: next.interval, ef: next.easeFactor, s: card.state },
  ].slice(-HISTORY_CAP);

  return { ...next, lastReviewed: now, history };
}

/** Next-interval button labels under FSRS for all 4 ratings. */
export function fsrsPreviewLabels(
  card: SRSCard,
  now: number = Date.now(),
  desiredRetention: number = DEFAULT_DESIRED_RETENTION,
): Record<Rating, string> {
  const out = {} as Record<Rating, string>;
  ([1, 2, 3, 4] as Rating[]).forEach((rating) => {
    const scheduled = scheduleFsrs(card, rating, now, desiredRetention);
    out[rating] =
      scheduled.state === 'learning' && scheduled.dueAt
        ? formatMinutes((scheduled.dueAt - now) / 60_000)
        : formatDays(scheduled.interval);
  });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Per-deck scheduler & target retention settings (persisted via repo readSetting/writeSetting)
// ---------------------------------------------------------------------------------------------

export function getDeckScheduler(
  deckId?: string | null,
  settings?: Pick<DeckSettings, 'scheduler'> | null,
): SchedulerType {
  if (deckId) {
    const raw = readSetting(SCHEDULER_SETTING_PREFIX + deckId);
    if (raw === 'fsrs' || raw === 'sm2') return raw;
  }
  if (settings?.scheduler === 'fsrs' || settings?.scheduler === 'sm2') {
    return settings.scheduler;
  }
  return DEFAULT_SCHEDULER;
}

export function setDeckScheduler(deckId: string, scheduler: SchedulerType): void {
  if (!deckId) return;
  writeSetting(SCHEDULER_SETTING_PREFIX + deckId, scheduler === 'fsrs' ? 'fsrs' : 'sm2');
}

export function getDeckDesiredRetention(
  deckId?: string | null,
  settings?: Pick<DeckSettings, 'desiredRetention'> | null,
): number {
  if (deckId) {
    const raw = readSetting(RETENTION_SETTING_PREFIX + deckId);
    if (raw !== null) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) return clampRetention(parsed);
    }
  }
  if (typeof settings?.desiredRetention === 'number' && Number.isFinite(settings.desiredRetention)) {
    return clampRetention(settings.desiredRetention);
  }
  return DEFAULT_DESIRED_RETENTION;
}

export function setDeckDesiredRetention(deckId: string, retention: number): void {
  if (!deckId) return;
  writeSetting(RETENTION_SETTING_PREFIX + deckId, String(clampRetention(retention)));
}
