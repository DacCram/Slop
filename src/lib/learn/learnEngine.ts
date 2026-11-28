/**
 * src/lib/learn/learnEngine.ts
 * Pure, deterministic pedagogy engine for Learn Mode:
 * - Two-strike mastery per stage with interleaving spacing (Item 2)
 * - True adaptive round composition weighted by easeFactor, lapses, testMisses, gameMisses, session misses (Item 3 & 13)
 * - Expanding in-session spacing gaps for repeat appearances (Item 3)
 * - Full recourse "Override: I was right" reversal & credit transition (Item 1)
 * - Strict respect for question type switches (e.g. enableWritten = false never forces written)
 */

import type { Rating, SRSCard } from '../../types';
import { resolvePromptAndAnswer, type PromptDirection } from '../studyQuestions';

export type MasteryStage = 0 | 1 | 2; // 0 = Still Learning, 1 = Familiar, 2 = Mastered

export type QuestionKind = 'mc' | 'tf' | 'written' | 'matching';

export interface LearnOptions {
  enableMc: boolean;
  enableTf: boolean;
  enableWritten: boolean;
  enableMatching?: boolean;
  direction: PromptDirection;
  starredOnly: boolean;
  shuffleCards: boolean;
  syncSrs: boolean;
  roundSize: number;
  cardLimit: number; // 0 = all cards, or 5, 10, 20, 50
  masteryGoal: number; // 80, 90, 100%
  dailyMasteryGoal?: number; // 0 = Off, or 10, 15, 25 (Master X cards today)
  strikesPerStage?: 1 | 2; // Default 2 (Two-strike mastery per stage)
}

export interface QueueItem {
  queueId: string;
  cardId: string;
  stageAtAttempt: MasteryStage;
  pipsAtAttempt?: number;
  kind: QuestionKind;
  requeued?: boolean;
  interleavedStrike?: boolean;
  exposureCount?: number;
  seed: number;
}

export interface RoundHistoryEntry {
  cardId: string;
  fromStage: MasteryStage;
  toStage: MasteryStage;
}

export const LEARN_DAILY_GOAL_KEY = 'recall.learn.daily_goal';
export const LEARN_DAILY_PROGRESS_KEY = 'recall.learn.daily_mastered';
export const LEARN_OPTIONS_KEY = 'recall.learn.options';

/**
 * Reads the persisted learn options across sessions and tabs.
 */
export function readStoredLearnOptions(readSettingFn: (key: string) => string | null): LearnOptions {
  try {
    const raw = readSettingFn(LEARN_OPTIONS_KEY);
    if (!raw) return DEFAULT_LEARN_OPTIONS;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_LEARN_OPTIONS,
      ...parsed,
    };
  } catch {
    return DEFAULT_LEARN_OPTIONS;
  }
}

/**
 * Persists learn options across sessions and tabs.
 */
export function writeStoredLearnOptions(
  writeSettingFn: (key: string, val: string | null) => void,
  readSettingFn: (key: string) => string | null,
  patch: Partial<LearnOptions>,
): LearnOptions {
  try {
    const current = readStoredLearnOptions(readSettingFn);
    const updated: LearnOptions = { ...current, ...patch };
    writeSettingFn(LEARN_OPTIONS_KEY, JSON.stringify(updated));
    return updated;
  } catch {
    return DEFAULT_LEARN_OPTIONS;
  }
}

/**
 * Computes single unified mastery percentage across all Learn Mode screens:
 * Mastery = (Mastered + 0.5 * Familiar) / session cards
 */
export function computeMasteryPercentage(mastered: number, familiar: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(100, Math.round(((mastered + 0.5 * familiar) / total) * 100));
}

/**
 * Computes accuracy percentage for a given scope (round or session):
 * accuracy = firstTryCorrect / totalQuestions
 * - "Don't know" counts as not correct in every scope.
 * - A scope containing any miss must never read 100% (caps at 99%).
 */
export function computeAccuracyPercentage(
  firstTryCorrect: number,
  totalQuestions: number,
  hasMisses: boolean,
): number {
  if (totalQuestions <= 0) return hasMisses ? 0 : 100;
  const raw = Math.round((firstTryCorrect / totalQuestions) * 100);
  if (hasMisses && raw >= 100) return 99;
  return Math.min(100, Math.max(0, raw));
}

/**
 * Reads the persisted optional daily/session card mastery goal ("Master X cards today").
 * 0 = Off (default). Supported presets: 0, 10, 15, 25 (or any positive integer).
 */
export function readDailyMasteryGoal(readSettingFn: (key: string) => string | null): number {
  const raw = readSettingFn(LEARN_DAILY_GOAL_KEY);
  if (!raw) return 0;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  return Math.round(parsed);
}

/**
 * Persists the daily/session card mastery goal via repository settings.
 */
export function writeDailyMasteryGoal(
  writeSettingFn: (key: string, val: string | null) => void,
  goal: number,
): void {
  const clean = Math.max(0, Math.round(goal));
  writeSettingFn(LEARN_DAILY_GOAL_KEY, String(clean));
}

/**
 * Formats the round checkpoint banner text (`data-testid="learn-checkpoint-banner"`).
 * Exact pattern: `{mastered}/{total} mastered · pause and resume anytime`
 */
export function formatCheckpointBannerText(mastered: number, total: number): string {
  return `${mastered}/${total} mastered · pause and resume anytime`;
}

export const DEFAULT_LEARN_OPTIONS: LearnOptions = {
  enableMc: true,
  enableTf: false,
  enableWritten: true,
  enableMatching: true,
  direction: 'smart',
  starredOnly: false,
  shuffleCards: false,
  syncSrs: true,
  roundSize: 7,
  cardLimit: 0,
  masteryGoal: 100,
  dailyMasteryGoal: 0,
  strikesPerStage: 2,
};

/**
 * Deterministic 32-bit hash for seeded shuffling and tie-breaking.
 */
export function deterministicHash(input: string, seed = 1): number {
  let h = (2166136261 ^ seed) >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/**
 * Computes the adaptive priority weight for an unmastered card.
 * Higher weight = higher priority for inclusion in the next round.
 *
 * Factors:
 * - Lower easeFactor (below 2.5 baseline) increases weight
 * - Lapses (forgotten reviews) + history rating===1 failures
 * - Practice Test misses (testMisses)
 * - Game misses (gameMisses) ONLY when linkGameResults is enabled (Item 13)
 * - Current session misses (sessionMisses)
 * - Cards already in Familiar (stage 1) or with 1 pip in progress get a completion boost
 */
export function computeCardAdaptiveWeight(
  card: SRSCard,
  stage: MasteryStage,
  pips: number,
  sessionMisses: number,
  linkGameResults = false,
): number {
  const ease = card.easeFactor ?? 2.5;
  // Lower ease factor (min 1.3, default 2.5) -> up to +24 points
  const easeDeficit = Math.max(0, 2.5 - ease);
  const easeScore = Math.round(easeDeficit * 20);

  let historyAgains = 0;
  if (card.history && card.history.length > 0) {
    for (const h of card.history) {
      if (h.r === 1) historyAgains++;
    }
  }
  const lapses = Math.max(card.lapses ?? 0, historyAgains);
  const lapseScore = lapses * 12;

  const testMissScore = (card.testMisses ?? 0) * 10;
  const gameMissScore = linkGameResults ? (card.gameMisses ?? 0) * 10 : 0;
  const sessionMissScore = sessionMisses * 15;

  // Stage & pip momentum: cards at Familiar (stage 1) or with 1 strike pip ready to complete
  const stageMomentum = stage * 8 + pips * 5;

  return 10 + easeScore + lapseScore + testMissScore + gameMissScore + sessionMissScore + stageMomentum;
}

/**
 * Selects up to `opts.roundSize` unmastered cards for a round, weighted by adaptive difficulty.
 * Deterministic for a given pool, state, and roundSeed.
 */
export function selectAdaptiveRoundCards(
  pool: SRSCard[],
  currentMastery: Record<string, MasteryStage>,
  currentPips: Record<string, number>,
  missesMap: Record<string, number>,
  opts: LearnOptions,
  linkGameResults = false,
  roundSeed = 1,
): SRSCard[] {
  const unmastered = pool.filter((c) => (currentMastery[c.id] ?? 0) < 2);
  if (unmastered.length === 0) return [];

  const indexed = unmastered.map((card, index) => {
    const stage = currentMastery[card.id] ?? 0;
    const pips = currentPips[card.id] ?? 0;
    const sessionMisses = missesMap[card.id] ?? 0;
    const weight = computeCardAdaptiveWeight(card, stage, pips, sessionMisses, linkGameResults);
    const shuffleJitter = opts.shuffleCards
      ? (deterministicHash(card.id, roundSeed) % 1000) / 1000
      : 0;
    return {
      card,
      index,
      stage,
      pips,
      weight,
      shuffleJitter,
    };
  });

  indexed.sort((a, b) => {
    if (opts.shuffleCards) {
      // When shuffle is toggled on, combine adaptive difficulty tier with deterministic seed jitter
      const scoreA = a.weight + a.shuffleJitter * 25;
      const scoreB = b.weight + b.shuffleJitter * 25;
      if (Math.abs(scoreB - scoreA) > 0.0001) return scoreB - scoreA;
    } else {
      // Pure adaptive ranking: highest weight first, then stage descending, then original deck order
      if (b.weight !== a.weight) return b.weight - a.weight;
      if (b.stage !== a.stage) return b.stage - a.stage;
      if (b.pips !== a.pips) return b.pips - a.pips;
    }
    return a.index - b.index;
  });

  const limit = Math.max(1, opts.roundSize || 7);
  return indexed.slice(0, limit).map((item) => item.card);
}

/**
 * Determines the question kind ('mc' | 'tf' | 'written') for a card attempt.
 * Strictly honors `opts.enableWritten === false` (never returns 'written' when disabled unless all other types are also disabled).
 */
export function determineQuestionKind(
  card: SRSCard,
  stage: MasteryStage,
  opts: LearnOptions,
  misses = 0,
  pips = 0,
  poolSize = 4,
  cardIndexInRound?: number,
): QuestionKind {
  const matchingEligible = (opts.enableMatching ?? true) && poolSize >= 3;

  const fallbackNonWritten = (): QuestionKind => {
    if (!opts.enableMc && !opts.enableTf) {
      if (matchingEligible) return 'matching';
      if (opts.enableWritten) return 'written';
      return 'mc';
    }
    if (matchingEligible && cardIndexInRound !== undefined && (cardIndexInRound % 4 === 3 || cardIndexInRound === 3)) {
      return 'matching';
    }
    if (opts.enableMc && opts.enableTf) {
      const h = deterministicHash(card.id, (pips || 0) + 13);
      return h % 2 === 0 ? 'mc' : 'tf';
    }
    if (opts.enableMc) return 'mc';
    if (opts.enableTf) return 'tf';
    if (matchingEligible) return 'matching';
    if (opts.enableWritten) return 'written';
    return 'mc';
  };

  // Difficulty adaptivity: cards missed repeatedly (misses >= 2) get forced written ONLY when enableWritten is true
  if (misses >= 2 && opts.enableWritten) {
    return 'written';
  }

  if (stage === 0) {
    if (!opts.enableMc && !opts.enableTf) {
      if (matchingEligible) return 'matching';
      if (opts.enableWritten) return 'written';
      return 'mc';
    }
    if (matchingEligible && cardIndexInRound !== undefined && (cardIndexInRound % 4 === 3 || cardIndexInRound === 3)) {
      return 'matching';
    }
    // Stage 0 (recognition): mix MC and True/False when both are enabled
    if (opts.enableMc && opts.enableTf) {
      const h = deterministicHash(card.id, (pips || 0) + 7);
      return h % 2 === 0 ? 'mc' : 'tf';
    }
    if (opts.enableMc) return 'mc';
    if (opts.enableTf) return 'tf';
    if (matchingEligible) return 'matching';
    if (opts.enableWritten) return 'written';
    return 'mc';
  }

  // Stage 1 -> 2 (Familiar -> Mastered)
  const resolved = resolvePromptAndAnswer(card, opts.direction, true);
  const isConciseEnoughForWritten = resolved.answerText.length <= 60;
  // On Stage 1, use written if enabled and concise enough (especially on the 2nd strike or when MC is off)
  if (opts.enableWritten && isConciseEnoughForWritten && (pips >= 1 || !opts.enableMc || stage === 1)) {
    return 'written';
  }
  return fallbackNonWritten();
}

/**
 * Inserts a repeat/requeued item into the round queue with expanding in-session spacing gaps:
 * - After 1st exposure in round: gap of at least 2 other cards (index + 3) when possible
 * - After 2nd exposure in round: gap of at least 4 other cards (index + 5) when possible
 * - After 3rd+ exposure in round: gap of at least 6 other cards (index + 7) when possible
 * If the remaining queue is shorter than the target gap, places the item at the end of the round
 * (guaranteeing interleaving after any remaining cards in the round).
 */
export function requeueItemWithSpacing(
  currentQueue: QueueItem[],
  currentIndex: number,
  itemToInsert: QueueItem,
  exposureCount = 1,
): QueueItem[] {
  const nextQueue = [...currentQueue];
  // Expanding gap: 1st repeat -> 2 other cards between; 2nd -> 4 other cards; 3rd+ -> 6 other cards
  const gapCards = Math.min(6, Math.max(2, exposureCount * 2));
  const targetIndex = currentIndex + 1 + gapCards;

  if (targetIndex < nextQueue.length) {
    nextQueue.splice(targetIndex, 0, itemToInsert);
  } else {
    nextQueue.push(itemToInsert);
  }
  return nextQueue;
}

/**
 * Builds the initial round queue for a new round.
 * Under two-strike mastery, cards selected for the round start with their first exposure in the queue;
 * when answered correctly for strike 1 of 2, `computeAnswerTransition` interleaves their second strike
 * later in the round (after >= 2 other cards, or at the end of the round / next round).
 * When a round has only 1 card left in the pool, it still requires 2 strikes to advance.
 */
export function buildAdaptiveRoundQueue(
  pool: SRSCard[],
  currentMastery: Record<string, MasteryStage>,
  currentPips: Record<string, number>,
  opts: LearnOptions,
  missesMap: Record<string, number> = {},
  linkGameResults = false,
  roundSeed = 1,
  nextSeedFn: () => number = () => roundSeed,
): QueueItem[] {
  const selected = selectAdaptiveRoundCards(
    pool,
    currentMastery,
    currentPips,
    missesMap,
    opts,
    linkGameResults,
    roundSeed,
  );

  return selected.map((card, idx) => {
    const stage = currentMastery[card.id] ?? 0;
    const pips = currentPips[card.id] ?? 0;
    const misses = missesMap[card.id] ?? 0;
    const seed = nextSeedFn();
    return {
      queueId: `${card.id}-${seed}`,
      cardId: card.id,
      stageAtAttempt: stage,
      pipsAtAttempt: pips,
      kind: determineQuestionKind(card, stage, opts, misses, pips, pool.length, idx),
      exposureCount: 1,
      seed,
    };
  });
}

export interface AnswerTransitionInput {
  currentItem: QueueItem;
  currentCard: SRSCard;
  isCorrect: boolean;
  skipped: boolean;
  mastery: Record<string, MasteryStage>;
  stagePips: Record<string, number>;
  cardStreaks: Record<string, number>;
  cardMisses: Record<string, number>;
  roundQueue: QueueItem[];
  roundIndex: number;
  roundHistory: RoundHistoryEntry[];
  options: LearnOptions;
  nextSeed: number;
}

export interface AnswerTransitionResult {
  newStage: MasteryStage;
  newPips: number;
  advancedStage: boolean;
  updatedMastery: Record<string, MasteryStage>;
  updatedPips: Record<string, number>;
  nextStreaks: Record<string, number>;
  nextMisses: Record<string, number>;
  nextRoundQueue: QueueItem[];
  updatedHistory: RoundHistoryEntry[];
  requeuedItem: QueueItem | null;
  srsRating: Rating | null;
}

/**
 * Pure state transition for submitting an answer in Learn Mode.
 * Enforces Two-Strike Mastery per stage (no Stage 0 -> 2 shortcut):
 * - Strike 1/2: increments pip to 1, keeps stage, and interleaves a second exposure later in the round
 *   (after at least 2 other cards when possible) so the student completes the stage after a delay.
 * - Strike 2/2: advances stage by 1 (0 -> 1 Familiar, or 1 -> 2 Mastered) and resets stage pips to 0.
 * - Wrong answer: resets stage pips for the current stage to 0, increments miss count, and requeues
 *   the card later in the round with expanding spacing.
 */
export function computeAnswerTransition(input: AnswerTransitionInput): AnswerTransitionResult {
  const {
    currentItem,
    currentCard,
    isCorrect,
    mastery,
    stagePips,
    cardStreaks,
    cardMisses,
    roundQueue,
    roundIndex,
    roundHistory,
    options,
    nextSeed,
  } = input;

  const strikesRequired = options.strikesPerStage ?? 2;
  const prevStage = mastery[currentCard.id] ?? 0;
  const prevPips = stagePips[currentCard.id] ?? currentItem.pipsAtAttempt ?? 0;
  const nextStreaks = { ...cardStreaks };
  const nextMisses = { ...cardMisses };

  let newStage: MasteryStage = prevStage;
  let newPips = prevPips;
  let advancedStage = false;
  let requeuedItem: QueueItem | null = null;
  let nextRoundQueue = [...roundQueue];
  let updatedHistory = roundHistory;
  let srsRating: Rating | null = null;

  const prevExposures = currentItem.exposureCount ?? 1;

  if (isCorrect) {
    const curStreak = (cardStreaks[currentCard.id] || 0) + 1;
    nextStreaks[currentCard.id] = curStreak;

    const incrementedPips = prevPips + 1;
    if (incrementedPips >= strikesRequired) {
      // Completed 2/2 strikes for this stage -> advance to next stage (strictly +1, no Stage 0 -> 2 jump!)
      newStage = Math.min(2, prevStage + 1) as MasteryStage;
      newPips = 0;
      advancedStage = newStage !== prevStage;
      // Familiar cards (stage 1): no schedule change. Mastered cards (stage 2): graduate to SRS with rating 4 (Easy)
      srsRating = newStage === 2 ? 4 : null;

      updatedHistory = [
        ...roundHistory.filter((h) => h.cardId !== currentCard.id),
        { cardId: currentCard.id, fromStage: prevStage, toStage: newStage },
      ];
    } else {
      // Completed 1/2 strikes for this stage -> keep stage, set pips = 1, interleave 2nd strike after delay
      newStage = prevStage;
      newPips = incrementedPips;
      advancedStage = false;

      // Avoid adding a duplicate if an unvisited item for this card is already queued later in this round
      const alreadyQueuedAhead = nextRoundQueue
        .slice(roundIndex + 1)
        .some((q) => q.cardId === currentCard.id);

      if (!alreadyQueuedAhead) {
        const nextKind = determineQuestionKind(
          currentCard,
          newStage,
          options,
          nextMisses[currentCard.id] ?? 0,
          newPips,
        );
        requeuedItem = {
          queueId: `${currentCard.id}-strike2-${nextSeed}`,
          cardId: currentCard.id,
          stageAtAttempt: newStage,
          pipsAtAttempt: newPips,
          kind: nextKind,
          requeued: false,
          interleavedStrike: true,
          exposureCount: prevExposures + 1,
          seed: nextSeed,
        };
        nextRoundQueue = requeueItemWithSpacing(
          nextRoundQueue,
          roundIndex,
          requeuedItem,
          prevExposures,
        );
      }
    }
  } else {
    // Wrong or skipped answer: reset pip count for the current stage to 0
    nextStreaks[currentCard.id] = 0;
    const curMiss = (cardMisses[currentCard.id] || 0) + 1;
    nextMisses[currentCard.id] = curMiss;
    newStage = prevStage;
    newPips = 0;
    advancedStage = false;

    const requeuedKind = determineQuestionKind(currentCard, newStage, options, curMiss, 0);
    requeuedItem = {
      queueId: `${currentCard.id}-requeue-${nextSeed}`,
      cardId: currentCard.id,
      stageAtAttempt: newStage,
      pipsAtAttempt: 0,
      kind: requeuedKind,
      requeued: true,
      interleavedStrike: false,
      exposureCount: prevExposures + 1,
      seed: nextSeed,
    };

    nextRoundQueue = requeueItemWithSpacing(
      nextRoundQueue,
      roundIndex,
      requeuedItem,
      prevExposures,
    );
  }

  const updatedMastery: Record<string, MasteryStage> = {
    ...mastery,
    [currentCard.id]: newStage,
  };
  const updatedPips: Record<string, number> = {
    ...stagePips,
    [currentCard.id]: newPips,
  };

  return {
    newStage,
    newPips,
    advancedStage,
    updatedMastery,
    updatedPips,
    nextStreaks,
    nextMisses,
    nextRoundQueue,
    updatedHistory,
    requeuedItem,
    srsRating,
  };
}

export interface OverrideTransitionInput {
  currentItem: QueueItem;
  currentCard: SRSCard;
  masteryAfterWrong: Record<string, MasteryStage>;
  pipsAfterWrong: Record<string, number>;
  streaksAfterWrong: Record<string, number>;
  missesAfterWrong: Record<string, number>;
  streakBeforeAttempt: number;
  missesBeforeAttempt: number;
  roundQueueAfterWrong: QueueItem[];
  roundIndex: number;
  roundHistoryAfterWrong: RoundHistoryEntry[];
  options: LearnOptions;
  nextSeed: number;
}

/**
 * Reverses a wrong-answer transition and applies the exact state as if the card had been answered
 * correctly on `currentItem` (restoring prior streak, decrementing session misses, removing the
 * wrong-answer requeue, and applying the 2-strike pip / stage progression).
 */
export function computeOverrideTransition(input: OverrideTransitionInput): AnswerTransitionResult {
  const {
    currentItem,
    currentCard,
    masteryAfterWrong,
    pipsAfterWrong,
    streaksAfterWrong,
    missesAfterWrong,
    streakBeforeAttempt,
    missesBeforeAttempt,
    roundQueueAfterWrong,
    roundIndex,
    roundHistoryAfterWrong,
    options,
    nextSeed,
  } = input;

  // 1. Remove the requeued wrong-answer item that was inserted after roundIndex
  const cleanedQueue = [...roundQueueAfterWrong];
  for (let i = cleanedQueue.length - 1; i > roundIndex; i--) {
    if (cleanedQueue[i].cardId === currentCard.id && cleanedQueue[i].requeued) {
      cleanedQueue.splice(i, 1);
      break;
    }
  }

  // 2. Restore pre-attempt mastery, pips, streaks, and misses
  const restoredMastery: Record<string, MasteryStage> = {
    ...masteryAfterWrong,
    [currentCard.id]: currentItem.stageAtAttempt,
  };
  const restoredPips: Record<string, number> = {
    ...pipsAfterWrong,
    [currentCard.id]: currentItem.pipsAtAttempt ?? 0,
  };
  const restoredStreaks: Record<string, number> = {
    ...streaksAfterWrong,
    [currentCard.id]: streakBeforeAttempt,
  };
  const restoredMisses: Record<string, number> = {
    ...missesAfterWrong,
    [currentCard.id]: missesBeforeAttempt,
  };

  // 3. Run the exact correct-answer transition from that restored baseline
  return computeAnswerTransition({
    currentItem,
    currentCard,
    isCorrect: true,
    skipped: false,
    mastery: restoredMastery,
    stagePips: restoredPips,
    cardStreaks: restoredStreaks,
    cardMisses: restoredMisses,
    roundQueue: cleanedQueue,
    roundIndex,
    roundHistory: roundHistoryAfterWrong,
    options,
    nextSeed,
  });
}

/**
 * Formats feedback banner copy with two-strike progress pips and zero em-dashes.
 */
export function formatFeedbackCopy(
  correct: boolean,
  skipped: boolean,
  newStage: MasteryStage,
  newPips: number,
  advancedStage: boolean,
): string {
  if (!correct) {
    if (skipped) {
      return 'Study this answer · we will ask again this round';
    }
    return 'Incorrect! Progress for this stage reset (0/2) · we will re-queue this card in this round';
  }

  if (advancedStage) {
    if (newStage === 2) {
      return 'Correct! Card Mastered (2/2)';
    }
    return 'Correct! Advanced to Familiar (2/2)';
  }

  const targetLabel = newStage === 0 ? 'Familiar' : 'Mastered';
  return `Correct · ${newPips} of 2 for ${targetLabel}`;
}
