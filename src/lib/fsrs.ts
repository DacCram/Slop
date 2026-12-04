/**
 * src/lib/fsrs.ts
 *
 * Genuine Free Spaced Repetition Scheduler (FSRS) implementation powered by the official
 * reference implementation:
 *
 *   Library: ts-fsrs (pinned to version 5.4.2)
 *   Algorithm: FSRS-6.0 (21 parameters)
 *
 * Memory Model:
 *   - Stability S > 0: Days at which retrievability R(S) = request_retention
 *   - Difficulty D in [1, 10]: Card complexity (1 = easiest, 10 = hardest)
 *   - Power-law forgetting curve with exponential decay (FSRS-6):
 *       R(t, S) = (1 + factor * (t / S)) ^ -decay
 *   - Separated per-card SM-2 and FSRS states: switching schedulers preserves all state losslessly.
 *   - Immutable review log recording for retention calibration and parameter optimization.
 */

import {
  default_w,
  forgetting_curve,
  fsrs,
  Rating as FsrsRating,
  State as FsrsState,
  type Card as TsFsrsCard,
  type Grade,
} from 'ts-fsrs';
import type {
  CardFsrsData,
  CardSm2Data,
  CardState,
  Deck,
  DeckSettings,
  FsrsState as AppFsrsState,
  GlobalSchedulerMode,
  Rating,
  ReviewLogEntry,
  SRSCard,
} from '../types';
export type { GlobalSchedulerMode };
import { dayStartTimestamp, formatDays, formatMinutes, toDateStr } from './date';
import { readSetting, writeSetting } from './repo';

// =========================================================================================
// Official Reference Implementation Metadata (Section 1 Step 2 & Step 6)
// =========================================================================================

export const FSRS_LIBRARY_NAME = 'ts-fsrs';
export const FSRS_LIBRARY_VERSION = '5.4.2';
export const FSRS_ALGORITHM_VERSION = 'FSRS-6.0 (21 parameters)';
export const FSRS_PARAM_COUNT = 21;

/** Official default weights from ts-fsrs 5.4.2 implementing FSRS-6.0 */
export const DEFAULT_FSRS_WEIGHTS: readonly number[] = Object.freeze([...default_w]);

export type SchedulerType = 'sm2' | 'fsrs';

export const DEFAULT_SCHEDULER: SchedulerType = 'sm2';
export const DEFAULT_GLOBAL_SCHEDULER: GlobalSchedulerMode = 'per-deck';
export const DEFAULT_DESIRED_RETENTION = 0.9;
export const MIN_DESIRED_RETENTION = 0.75;
export const MAX_DESIRED_RETENTION = 0.97;

// Persistent storage keys
export const GLOBAL_SCHEDULER_KEY = 'recall.global.scheduler';
export const GLOBAL_RETENTION_KEY = 'recall.global.retention';
export const FSRS_CUSTOM_WEIGHTS_KEY = 'recall.fsrs.custom_weights';
export const FSRS_OPTIMIZER_METRICS_KEY = 'recall.fsrs.optimizer_metrics';
export const SCHEDULER_SETTING_PREFIX = 'recall.deck.scheduler.';
export const RETENTION_SETTING_PREFIX = 'recall.deck.retention.';
export const OVERRIDE_SETTING_PREFIX = 'recall.deck.override.';

const MIN_EASE = 1.3;
const STARTING_EASE = 2.5;

const round2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (min: number, max: number, val: number) => Math.min(max, Math.max(min, val));

export function clampRetention(r: number): number {
  if (!Number.isFinite(r)) return DEFAULT_DESIRED_RETENTION;
  return round2(clamp(MIN_DESIRED_RETENTION, MAX_DESIRED_RETENTION, r));
}

export function clampDifficulty(d: number): number {
  if (!Number.isFinite(d)) return 5.0;
  return round2(clamp(1, 10, d));
}

// =========================================================================================
// SM-2 <-> FSRS Bridge Bijections
// =========================================================================================

/**
 * Maps SM-2 easeFactor (>= 1.3, starting 2.5) to FSRS difficulty in [1, 10].
 * Formula: D = clamp(1, 10, 11 - 3.5 * (easeFactor - 1.3))
 * EF 2.5 -> D 6.8. EF 1.3 -> D 10.0. EF 3.87 -> D 2.0.
 */
export function sm2EaseToFsrsDifficulty(easeFactor: number): number {
  const ef = Number.isFinite(easeFactor) ? easeFactor : STARTING_EASE;
  return clampDifficulty(11 - 3.5 * (ef - MIN_EASE));
}

export function fsrsDifficultyToSm2Ease(difficulty: number): number {
  const d = clampDifficulty(difficulty);
  return round2(Math.max(MIN_EASE, MIN_EASE + (11 - d) / 3.5));
}

// =========================================================================================
// Global & Per-Deck Settings Resolution (Section 2 Step 1 & 2)
// =========================================================================================

export function getGlobalScheduler(): GlobalSchedulerMode {
  const raw = readSetting(GLOBAL_SCHEDULER_KEY);
  if (raw === 'fsrs' || raw === 'sm2' || raw === 'per-deck') return raw;
  return DEFAULT_GLOBAL_SCHEDULER;
}

export function setGlobalScheduler(mode: GlobalSchedulerMode): void {
  writeSetting(GLOBAL_SCHEDULER_KEY, mode);
}

export function getGlobalDesiredRetention(): number {
  const raw = readSetting(GLOBAL_RETENTION_KEY);
  if (raw !== null) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) return clampRetention(parsed);
  }
  return DEFAULT_DESIRED_RETENTION;
}

export function setGlobalDesiredRetention(retention: number): void {
  writeSetting(GLOBAL_RETENTION_KEY, String(clampRetention(retention)));
}

export function isDeckSchedulerOverridden(
  deckId?: string | null,
  settings?: Pick<DeckSettings, 'overrideGlobal'> | null,
): boolean {
  if (!deckId) return false;
  const raw = readSetting(OVERRIDE_SETTING_PREFIX + deckId);
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return settings?.overrideGlobal === true;
}

export function setDeckSchedulerOverride(deckId: string, override: boolean): void {
  if (!deckId) return;
  writeSetting(OVERRIDE_SETTING_PREFIX + deckId, override ? 'true' : 'false');
}

export function getDeckScheduler(
  deckId?: string | null,
  settings?: Pick<DeckSettings, 'scheduler' | 'overrideGlobal'> | null,
): SchedulerType {
  const globalMode = getGlobalScheduler();

  if (globalMode === 'fsrs' || globalMode === 'sm2') {
    // If there is an explicit per-deck override, honor it
    if (deckId && isDeckSchedulerOverridden(deckId, settings)) {
      const raw = readSetting(SCHEDULER_SETTING_PREFIX + deckId);
      if (raw === 'fsrs' || raw === 'sm2') return raw;
      if (settings?.scheduler === 'fsrs' || settings?.scheduler === 'sm2') return settings.scheduler;
    }
    return globalMode;
  }

  // 'per-deck' mode: each deck keeps its own setting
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
  return getGlobalDesiredRetention();
}

export function setDeckDesiredRetention(deckId: string, retention: number): void {
  if (!deckId) return;
  writeSetting(RETENTION_SETTING_PREFIX + deckId, String(clampRetention(retention)));
}

export function getCustomWeights(): number[] | null {
  const raw = readSetting(FSRS_CUSTOM_WEIGHTS_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length === FSRS_PARAM_COUNT && parsed.every((n) => typeof n === 'number')) {
      return parsed;
    }
  } catch {}
  return null;
}

export function setCustomWeights(weights: number[] | null): void {
  if (!weights) {
    writeSetting(FSRS_CUSTOM_WEIGHTS_KEY, null);
  } else {
    writeSetting(FSRS_CUSTOM_WEIGHTS_KEY, JSON.stringify(weights));
  }
}

export function resetWeightsToDefaults(): void {
  writeSetting(FSRS_CUSTOM_WEIGHTS_KEY, null);
  writeSetting(FSRS_OPTIMIZER_METRICS_KEY, null);
  writeSetting('recall.fsrs.optimizer_last_attempt', null);
}

export function getActiveWeights(): readonly number[] {
  const custom = getCustomWeights();
  return custom ?? DEFAULT_FSRS_WEIGHTS;
}

// =========================================================================================
// ts-fsrs Instance Factory
// =========================================================================================

export function createFsrsInstance(
  desiredRetention: number = DEFAULT_DESIRED_RETENTION,
  customWeights?: readonly number[] | null,
) {
  const w = customWeights && customWeights.length === FSRS_PARAM_COUNT
    ? (customWeights as number[])
    : (getActiveWeights() as number[]);

  return fsrs({
    request_retention: clampRetention(desiredRetention),
    maximum_interval: 36_500,
    w,
    enable_fuzz: false,
    enable_short_term: true,
  });
}

export function fsrsNextInterval(
  stability: number,
  desiredRetention: number = DEFAULT_DESIRED_RETENTION,
  elapsedDays: number = 0,
): number {
  const f = createFsrsInstance(desiredRetention);
  return f.next_interval(stability, elapsedDays);
}

// =========================================================================================
// Card Mapping & Isolated States (Section 1 Step 3)
// =========================================================================================

function mapFsrsStateToTsState(state: AppFsrsState): FsrsState {
  switch (state) {
    case 'Learning': return FsrsState.Learning;
    case 'Review': return FsrsState.Review;
    case 'Relearning': return FsrsState.Relearning;
    case 'New':
    default:
      return FsrsState.New;
  }
}

function mapTsStateToAppFsrsState(state: FsrsState): AppFsrsState {
  switch (state) {
    case FsrsState.Learning: return 'Learning';
    case FsrsState.Review: return 'Review';
    case FsrsState.Relearning: return 'Relearning';
    case FsrsState.New:
    default:
      return 'New';
  }
}

/**
 * Builds a ts-fsrs Card from an SRSCard, using isolated card.fsrs state if present
 * or bridging from card.sm2 / existing SM-2 state.
 */
export function toTsFsrsCard(card: SRSCard, now: number = Date.now()): TsFsrsCard {
  if (card.fsrs) {
    const elapsedDays = card.fsrs.lastReview
      ? Math.max(0, (now - card.fsrs.lastReview) / 86_400_000)
      : 0;

    return {
      due: new Date(card.fsrs.due),
      stability: card.fsrs.stability,
      difficulty: card.fsrs.difficulty,
      elapsed_days: elapsedDays,
      scheduled_days: card.fsrs.scheduledDays,
      reps: card.fsrs.reps,
      lapses: card.fsrs.lapses,
      state: mapFsrsStateToTsState(card.fsrs.state),
      last_review: card.fsrs.lastReview ? new Date(card.fsrs.lastReview) : undefined,
      learning_steps: card.fsrs.learningSteps ?? 0,
    };
  }

  // No FSRS state: check if card has SM-2 progression to bridge
  const hasSm2Progression =
    card.state !== 'new' ||
    card.interval > 0 ||
    card.reps > 0 ||
    (card.lapses ?? 0) > 0;

  if (hasSm2Progression) {
    const stability = Math.max(0.5, card.interval > 0 ? card.interval : card.reps > 0 ? card.reps : 0.5);
    const difficulty = sm2EaseToFsrsDifficulty(card.easeFactor ?? STARTING_EASE);
    const tsState = card.state === 'review' ? FsrsState.Review : card.state === 'learning' ? FsrsState.Learning : FsrsState.New;
    const dueDate = card.dueDate ? new Date(dayStartTimestamp(card.dueDate)) : new Date(now);
    const lastRev = card.lastReviewed
      ? new Date(card.lastReviewed)
      : new Date(now - Math.max(1, card.interval) * 86_400_000);
    const elapsedDays = Math.max(0, (now - lastRev.getTime()) / 86_400_000);

    return {
      due: dueDate,
      stability: round2(stability),
      difficulty,
      elapsed_days: elapsedDays,
      scheduled_days: card.interval,
      reps: card.reps,
      lapses: card.lapses ?? 0,
      state: tsState,
      last_review: lastRev,
      learning_steps: card.step ?? 0,
    };
  }

  // Brand-new card
  const todayDue = new Date(now);
  return {
    due: todayDue,
    stability: 0,
    difficulty: 0,
    elapsed_days: 0,
    scheduled_days: 0,
    reps: 0,
    lapses: 0,
    state: FsrsState.New,
    last_review: undefined,
    learning_steps: 0,
  };
}

/**
 * Snapshot current card fields into isolated SM-2 state if not already stored.
 */
export function ensureSm2State(card: SRSCard): CardSm2Data {
  if (card.sm2) return card.sm2;
  return {
    reps: card.reps,
    interval: card.interval,
    easeFactor: card.easeFactor ?? STARTING_EASE,
    dueDate: card.dueDate,
    state: card.state,
    lapses: card.lapses ?? 0,
    step: card.step,
    dueAt: card.dueAt,
    relearning: card.relearning,
    lastReviewed: card.lastReviewed,
  };
}

// =========================================================================================
// Retrievability & Forgetting Curve (Section 1 Step 3)
// =========================================================================================

/**
 * Computes exact retrievability R(t, S) using ts-fsrs official forgetting curve.
 */
export function fsrsRetrievability(
  elapsedDays: number,
  stability: number,
  customWeights?: readonly number[] | null,
): number {
  if (elapsedDays <= 0) return 1.0;
  if (stability <= 0) return 0.0;
  const w = customWeights && customWeights.length === FSRS_PARAM_COUNT
    ? (customWeights as number[])
    : (getActiveWeights() as number[]);
  return forgetting_curve(w, Math.max(0, elapsedDays), stability);
}

/**
 * Derives FSRS state from an SM-2 card (bridge helper used in migration and UI summary).
 */
export function deriveFsrsStateFromSm2Card(
  card: Pick<SRSCard, 'state' | 'reps' | 'interval' | 'easeFactor' | 'lapses' | 'history' | 'fsrs'>,
): {
  stability: number;
  difficulty: number;
  bridgedFromSm2: boolean;
  replayedReviews: number;
} {
  if (card.fsrs && card.fsrs.reps > 0) {
    return {
      stability: card.fsrs.stability,
      difficulty: card.fsrs.difficulty,
      bridgedFromSm2: false,
      replayedReviews: card.fsrs.reps,
    };
  }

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
      replayedReviews: card.history?.length ?? 0,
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
 * Section 3 Bug 4 Fix:
 * Counts cards with SM-2 history that have NOT yet been graded under FSRS.
 */
export function countSm2CardsPendingBridge(cards: readonly SRSCard[]): number {
  let count = 0;
  for (const c of cards) {
    if (c.hidden) continue;
    // Has this card ever been graded under FSRS?
    const isFsrsGraded = (c.fsrs && c.fsrs.reps > 0) || (c.history && c.history.some((h) => h.scheduler === 'fsrs'));
    if (isFsrsGraded) continue;

    // Does it have prior SM-2 progression?
    const hasSm2History =
      (c.sm2 && (c.sm2.reps > 0 || c.sm2.interval > 0 || c.sm2.state !== 'new')) ||
      c.state !== 'new' ||
      c.interval > 0 ||
      c.reps > 0 ||
      (c.lapses ?? 0) > 0 ||
      (c.history && c.history.length > 0);

    if (hasSm2History) {
      count++;
    }
  }
  return count;
}

// =========================================================================================
// Review Intervals Preview (Section 1 Step 3 & Section 3 Bug 5)
// =========================================================================================

export function fsrsReviewIntervals(
  card: SRSCard,
  desiredRetention: number = DEFAULT_DESIRED_RETENTION,
  now: number = Date.now(),
  customWeights?: readonly number[] | null,
): { hard: number; good: number; easy: number } {
  const f = createFsrsInstance(desiredRetention, customWeights);
  const tsCard = toTsFsrsCard(card, now);
  const repeatPreview = f.repeat(tsCard, new Date(now));

  const hard = Math.max(1, repeatPreview[FsrsRating.Hard].card.scheduled_days);
  const good = Math.max(hard, repeatPreview[FsrsRating.Good].card.scheduled_days);
  const easy = Math.max(good, repeatPreview[FsrsRating.Easy].card.scheduled_days);

  return { hard, good, easy };
}

/**
 * Next-interval button labels under FSRS for all 4 ratings (Again, Hard, Good, Easy).
 * Monotonically ordered and strictly derived from ts-fsrs.
 */
export function fsrsPreviewLabels(
  card: SRSCard,
  now: number = Date.now(),
  desiredRetention: number = DEFAULT_DESIRED_RETENTION,
  customWeights?: readonly number[] | null,
): Record<Rating, string> {
  const f = createFsrsInstance(desiredRetention, customWeights);
  const tsCard = toTsFsrsCard(card, now);
  const preview = f.repeat(tsCard, new Date(now));

  const out = {} as Record<Rating, string>;
  ([1, 2, 3, 4] as Rating[]).forEach((rating) => {
    const item = preview[rating as Grade];
    const nextState = item.card.state;
    if ((nextState === FsrsState.Learning || nextState === FsrsState.Relearning) && item.card.due) {
      const diffMs = item.card.due.getTime() - now;
      out[rating] = formatMinutes(Math.max(1, diffMs / 60_000));
    } else {
      out[rating] = formatDays(Math.max(1, item.card.scheduled_days));
    }
  });

  return out;
}

// =========================================================================================
// Core Scheduler Dispatch (Section 1 Step 3 & Step 4)
// =========================================================================================

/**
 * Pure function: schedules a card using the official ts-fsrs reference engine,
 * storing isolated FSRS state, preserving SM-2 state, and appending an immutable review log entry.
 */
export function scheduleFsrs(
  card: SRSCard,
  rating: Rating,
  now: number = Date.now(),
  desiredRetention: number = DEFAULT_DESIRED_RETENTION,
  customWeights?: readonly number[] | null,
): SRSCard {
  const f = createFsrsInstance(desiredRetention, customWeights);
  const tsCard = toTsFsrsCard(card, now);

  // Preserve SM-2 state separately (Section 1 Step 3)
  const sm2State = ensureSm2State(card);

  // Scheduled interval before this review
  const lastIvl = card.fsrs ? card.fsrs.scheduledDays : card.interval;
  const elapsedDays = card.lastReviewed ? Math.max(0, (now - card.lastReviewed) / 86_400_000) : 0;
  const stateBefore: CardState = card.state;

  // Grade card with official reference implementation
  const result = f.next(tsCard, new Date(now), rating as Grade);
  const nextTsCard = result.card;

  const nextFsrsState = mapTsStateToAppFsrsState(nextTsCard.state);
  const nextFsrsData: CardFsrsData = {
    stability: nextTsCard.stability,
    difficulty: nextTsCard.difficulty,
    state: nextFsrsState,
    lapses: nextTsCard.lapses,
    reps: nextTsCard.reps,
    lastReview: now,
    due: nextTsCard.due.getTime(),
    scheduledDays: nextTsCard.scheduled_days,
    learningSteps: nextTsCard.learning_steps,
  };

  // Map to core SRSCard for rendering, queues, and unified counts
  const calendarDue = toDateStr(nextTsCard.due);
  const isIntraDay = nextTsCard.state === FsrsState.Learning || nextTsCard.state === FsrsState.Relearning;

  const mappedCardState: CardState =
    nextTsCard.state === FsrsState.New
      ? 'new'
      : isIntraDay
      ? 'learning'
      : 'review';

  // Section 1 Step 4: Append immutable log entry (no deletion or capping)
  const logEntry: ReviewLogEntry = {
    cardId: card.id,
    t: now,
    r: rating,
    ivl: nextTsCard.scheduled_days,
    ef: sm2State.easeFactor, // Preserved SM-2 ease factor
    s: stateBefore,
    lastIvl,
    elapsedDays: round2(elapsedDays),
    stateAfter: nextFsrsState === 'Relearning' ? 'relearning' : mappedCardState,
    stability: nextFsrsData.stability,
    difficulty: nextFsrsData.difficulty,
    scheduledDays: nextFsrsData.scheduledDays,
    scheduler: 'fsrs',
  };

  const nextHistory = [...(card.history ?? []), logEntry];

  return {
    ...card,
    fsrs: nextFsrsData,
    sm2: sm2State,
    reps: nextTsCard.reps,
    interval: nextTsCard.scheduled_days,
    // Preserve SM-2 easeFactor without corruption
    easeFactor: sm2State.easeFactor,
    dueDate: calendarDue,
    state: mappedCardState,
    relearning: nextTsCard.state === FsrsState.Relearning,
    dueAt: isIntraDay ? nextTsCard.due.getTime() : undefined,
    step: nextTsCard.learning_steps,
    lapses: nextTsCard.lapses,
    lastReviewed: now,
    history: nextHistory,
  };
}

// =========================================================================================
// Experimental fine-grained grading (grading slider)
// =========================================================================================

export const MIN_GRADE = 1;
export const MAX_GRADE = 4;

/**
 * Clamp a slider grade to [1, 4] at two-decimal resolution. One decimal was too coarse: between
 * Again (minutes) and Hard (days) each 0.1 step multiplied the interval by ~2x, so the preview
 * jumped (e.g. 1.6d -> 3d -> 6d) over a few pixels.
 */
export function clampGrade(grade: number): number {
  if (!Number.isFinite(grade)) return 3;
  return Math.min(MAX_GRADE, Math.max(MIN_GRADE, Math.round(grade * 100) / 100));
}

/** True when a slider grade sits on one of the four standard ratings (after two-decimal rounding). */
export function isWholeGrade(grade: number): boolean {
  return Math.abs(grade - Math.round(grade)) < 0.005;
}

/** Nearest standard rating for a fractional grade (what gets logged as r). */
export function nearestRating(grade: number): Rating {
  return Math.min(4, Math.max(1, Math.round(clampGrade(grade)))) as Rating;
}

/** Milliseconds from now until the card produced by a scheduling step is next due. */
function dueDelayMs(card: SRSCard, now: number): number {
  if (card.state === 'learning' && card.dueAt) return Math.max(60_000, card.dueAt - now);
  if (card.fsrs?.due) return Math.max(60_000, card.fsrs.due - now);
  return Math.max(60_000, (card.interval || 1) * 86_400_000);
}

/**
 * Schedules a card from a fractional grade in [1, 4] by interpolating between the two
 * neighbouring FSRS outcomes:
 *   - the time until the next review is blended geometrically between the two neighbours
 *     (so 3.5 lands between Good and Easy, and 2.5 between e.g. 6m and 10m during learning),
 *     never snapping to either neighbour's exact time
 *   - stability is blended geometrically (FSRS stability is multiplicative), difficulty linearly
 *   - the card follows the nearest whole rating's state transition (lapse vs pass, learning steps)
 * Review intervals may be fractional days; due moments are exact (24h per day).
 * The review log keeps r as the nearest whole rating (so the optimiser and stats are unaffected)
 * and records the exact value in grade.
 */
export function scheduleFsrsGrade(
  card: SRSCard,
  grade: number,
  now: number = Date.now(),
  desiredRetention: number = DEFAULT_DESIRED_RETENTION,
  customWeights?: readonly number[] | null,
): SRSCard {
  const g = clampGrade(grade);
  if (isWholeGrade(g)) {
    return scheduleFsrs(card, nearestRating(g), now, desiredRetention, customWeights);
  }

  const lo = Math.floor(g) as Rating;
  const hi = Math.ceil(g) as Rating;
  const w = g - lo;

  const low = scheduleFsrs(card, lo, now, desiredRetention, customWeights);
  const high = scheduleFsrs(card, hi, now, desiredRetention, customWeights);
  const base = w < 0.5 ? low : high;
  if (!low.fsrs || !high.fsrs || !base.fsrs) return base;

  const blendLog = (a: number, b: number) =>
    a > 0 && b > 0 ? Math.exp(Math.log(a) * (1 - w) + Math.log(b) * w) : a * (1 - w) + b * w;
  const stability = round2(blendLog(low.fsrs.stability, high.fsrs.stability));
  const difficulty = round2(low.fsrs.difficulty * (1 - w) + high.fsrs.difficulty * w);

  const delayLo = dueDelayMs(low, now);
  const delayHi = dueDelayMs(high, now);
  const minDelay = Math.min(delayLo, delayHi);
  const maxDelay = Math.max(delayLo, delayHi);
  const delay = Math.min(maxDelay, Math.max(minDelay, blendLog(delayLo, delayHi)));
  const dueMs = Math.round(now + delay);
  const days = Math.round((delay / 86_400_000) * 100) / 100;

  let next: SRSCard;
  if (base.state === 'learning') {
    next = {
      ...base,
      dueAt: dueMs,
      dueDate: toDateStr(new Date(dueMs)),
      fsrs: { ...base.fsrs, stability, difficulty, due: dueMs },
    };
  } else {
    const interval = Math.max(0.01, days);
    next = {
      ...base,
      interval,
      dueAt: undefined,
      dueDate: toDateStr(new Date(dueMs)),
      fsrs: { ...base.fsrs, stability, difficulty, due: dueMs, scheduledDays: interval },
    };
  }

  const history = [...(next.history ?? [])];
  const last = history[history.length - 1];
  if (last && last.t === now) {
    history[history.length - 1] = {
      ...last,
      r: nearestRating(g),
      grade: g,
      ivl: next.interval,
      stability,
      difficulty,
      scheduledDays: next.fsrs?.scheduledDays,
    };
  }
  return { ...next, history };
}

/** Next-interval label for a fractional grade under FSRS (used by the grading slider preview). */
export function fsrsGradePreviewLabel(
  card: SRSCard,
  grade: number,
  now: number = Date.now(),
  desiredRetention: number = DEFAULT_DESIRED_RETENTION,
): string {
  const next = scheduleFsrsGrade(card, grade, now, desiredRetention);
  return formatMinutes(Math.max(1, dueDelayMs(next, now) / 60_000));
}

// =========================================================================================
// Scheduler Diagnostics (Section 1 Step 6)
// =========================================================================================

export interface SchedulerDiagnostics {
  deckId: string | null;
  deckName: string;
  schedulerInUse: SchedulerType;
  globalSchedulerMode: GlobalSchedulerMode;
  isOverridden: boolean;
  libraryName: string;
  libraryVersion: string;
  algorithmVersion: string;
  desiredRetention: number;
  parametersType: 'default' | 'optimized';
  parametersReviewCount: number;
  totalReviewLogs: number;
  retention30d: {
    predicted: number;
    actual: number;
    count: number;
  };
  retentionAllTime: {
    predicted: number;
    actual: number;
    count: number;
  };
}

export function calculateSchedulerDiagnostics(
  decks: readonly Deck[],
  deckId?: string | null,
  nowMs: number = Date.now(),
): SchedulerDiagnostics {
  const globalMode = getGlobalScheduler();
  const targetDeck = deckId ? decks.find((d) => d.id === deckId) : null;
  const schedulerInUse = getDeckScheduler(deckId, targetDeck?.settings);
  const desiredRetention = getDeckDesiredRetention(deckId, targetDeck?.settings);
  const isOverridden = deckId ? isDeckSchedulerOverridden(deckId, targetDeck?.settings) : false;

  const customWeights = getCustomWeights();
  const metricsRaw = readSetting(FSRS_OPTIMIZER_METRICS_KEY);
  let optCount = 0;
  if (metricsRaw) {
    try {
      optCount = JSON.parse(metricsRaw).reviewCount ?? 0;
    } catch {}
  }

  // Filter cards and collect immutable review logs
  const targetCards = targetDeck ? targetDeck.cards : decks.flatMap((d) => d.cards);
  const allLogs: ReviewLogEntry[] = [];
  for (const card of targetCards) {
    if (card.history) {
      allLogs.push(...card.history);
    }
  }

  const cutoff30d = nowMs - 30 * 86_400_000;
  let count30d = 0;
  let correct30d = 0;
  let predictedSum30d = 0;

  let countAll = 0;
  let correctAll = 0;
  let predictedSumAll = 0;

  for (const log of allLogs) {
    // Only analyze due cards graded under review or graduated progression
    const isDueReview = (log.lastIvl ?? 0) > 0 || log.s === 'review';
    if (!isDueReview) continue;

    const actual = log.r >= 3 ? 1 : 0;
    const predicted = typeof log.stability === 'number' && typeof log.elapsedDays === 'number'
      ? fsrsRetrievability(log.elapsedDays, log.stability)
      : desiredRetention;

    countAll++;
    correctAll += actual;
    predictedSumAll += predicted;

    if (log.t >= cutoff30d) {
      count30d++;
      correct30d += actual;
      predictedSum30d += predicted;
    }
  }

  const retention30d = {
    count: count30d,
    actual: count30d > 0 ? Math.round((correct30d / count30d) * 100) : Math.round(desiredRetention * 100),
    predicted: count30d > 0 ? Math.round((predictedSum30d / count30d) * 100) : Math.round(desiredRetention * 100),
  };

  const retentionAllTime = {
    count: countAll,
    actual: countAll > 0 ? Math.round((correctAll / countAll) * 100) : Math.round(desiredRetention * 100),
    predicted: countAll > 0 ? Math.round((predictedSumAll / countAll) * 100) : Math.round(desiredRetention * 100),
  };

  return {
    deckId: targetDeck ? targetDeck.id : null,
    deckName: targetDeck ? (targetDeck.name || 'Untitled') : 'Global (All Decks)',
    schedulerInUse,
    globalSchedulerMode: globalMode,
    isOverridden,
    libraryName: FSRS_LIBRARY_NAME,
    libraryVersion: FSRS_LIBRARY_VERSION,
    algorithmVersion: FSRS_ALGORITHM_VERSION,
    desiredRetention,
    parametersType: customWeights ? 'optimized' : 'default',
    parametersReviewCount: customWeights ? optCount : 0,
    totalReviewLogs: allLogs.length,
    retention30d,
    retentionAllTime,
  };
}
