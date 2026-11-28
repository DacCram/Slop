import { describe, expect, it } from 'vitest';
import type { SRSCard } from '../../types';
import {
  computeCardAdaptiveWeight,
  selectAdaptiveRoundCards,
  determineQuestionKind,
  buildAdaptiveRoundQueue,
  computeAnswerTransition,
  computeOverrideTransition,
  requeueItemWithSpacing,
  formatFeedbackCopy,
  formatCheckpointBannerText,
  computeMasteryPercentage,
  computeAccuracyPercentage,
  readDailyMasteryGoal,
  writeDailyMasteryGoal,
  LEARN_DAILY_GOAL_KEY,
  DEFAULT_LEARN_OPTIONS,
  type LearnOptions,
  type MasteryStage,
  type QueueItem,
} from './learnEngine';

function makeCard(id: string, overrides: Partial<SRSCard> = {}): SRSCard {
  return {
    id,
    front: `Term ${id}`,
    back: `Definition for ${id}`,
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-10-24',
    state: 'new',
    ...overrides,
  };
}

describe('Learn Engine & Adaptive Round Composition (src/lib/learn/learnEngine.ts)', () => {
  describe('Item 3 & 13: Adaptive card weighting & selection', () => {
    it('weights lower easeFactor, higher lapses, testMisses, and session misses with higher priority', () => {
      const freshCard = makeCard('fresh', { easeFactor: 2.5, lapses: 0, testMisses: 0, gameMisses: 0 });
      const lowEaseCard = makeCard('low-ease', { easeFactor: 1.5, lapses: 0, testMisses: 0, gameMisses: 0 });
      const lapsedCard = makeCard('lapsed', { easeFactor: 2.5, lapses: 3, testMisses: 0, gameMisses: 0 });
      const testMissedCard = makeCard('test-miss', { easeFactor: 2.5, lapses: 0, testMisses: 2, gameMisses: 0 });

      const wFresh = computeCardAdaptiveWeight(freshCard, 0, 0, 0, false);
      const wLowEase = computeCardAdaptiveWeight(lowEaseCard, 0, 0, 0, false);
      const wLapsed = computeCardAdaptiveWeight(lapsedCard, 0, 0, 0, false);
      const wTestMiss = computeCardAdaptiveWeight(testMissedCard, 0, 0, 0, false);
      const wSessionMiss = computeCardAdaptiveWeight(freshCard, 0, 0, 2, false);

      expect(wLowEase).toBeGreaterThan(wFresh);
      expect(wLapsed).toBeGreaterThan(wFresh);
      expect(wTestMiss).toBeGreaterThan(wFresh);
      expect(wSessionMiss).toBeGreaterThan(wFresh);
    });

    it('boosts cards with gameMisses > 0 ONLY when linkGameResults is enabled (Item 13)', () => {
      const normalCard = makeCard('normal', { easeFactor: 2.5, gameMisses: 0 });
      const gameMissedCard = makeCard('game-missed', { easeFactor: 2.5, gameMisses: 4 });

      // When linkGameResults is false (default), gameMisses adds 0 weight
      const weightOffNormal = computeCardAdaptiveWeight(normalCard, 0, 0, 0, false);
      const weightOffGameMiss = computeCardAdaptiveWeight(gameMissedCard, 0, 0, 0, false);
      expect(weightOffGameMiss).toBe(weightOffNormal);

      // When linkGameResults is true, gameMisses significantly boosts priority
      const weightOnGameMiss = computeCardAdaptiveWeight(gameMissedCard, 0, 0, 0, true);
      expect(weightOnGameMiss).toBeGreaterThan(weightOffNormal);

      // Verify round selection order reflects linkGameResults toggle
      const pool = [normalCard, gameMissedCard];
      const mastery: Record<string, MasteryStage> = { normal: 0, 'game-missed': 0 };
      const pips: Record<string, number> = {};

      const selectedOff = selectAdaptiveRoundCards(pool, mastery, pips, {}, { ...DEFAULT_LEARN_OPTIONS, roundSize: 1 }, false, 1);
      expect(selectedOff[0].id).toBe('normal'); // Preserves baseline index order when weights tie

      const selectedOn = selectAdaptiveRoundCards(pool, mastery, pips, {}, { ...DEFAULT_LEARN_OPTIONS, roundSize: 1 }, true, 1);
      expect(selectedOn[0].id).toBe('game-missed'); // Prioritizes game-missed card when ON
    });

    it('selects roundSize cards prioritized by adaptive difficulty and deterministic seed when shuffled', () => {
      const cards = [
        makeCard('c1', { easeFactor: 2.5, lapses: 0 }),
        makeCard('c2', { easeFactor: 2.5, lapses: 0 }),
        makeCard('c3', { easeFactor: 1.4, lapses: 4 }), // Hardest card
        makeCard('c4', { easeFactor: 1.8, lapses: 2 }), // Second hardest card
      ];
      const mastery: Record<string, MasteryStage> = { c1: 0, c2: 0, c3: 0, c4: 0 };
      const selected = selectAdaptiveRoundCards(
        cards,
        mastery,
        {},
        {},
        { ...DEFAULT_LEARN_OPTIONS, roundSize: 2, shuffleCards: false },
        false,
        1,
      );
      expect(selected.map((c) => c.id)).toEqual(['c3', 'c4']);

      const queue = buildAdaptiveRoundQueue(
        cards,
        mastery,
        { c3: 1 },
        { ...DEFAULT_LEARN_OPTIONS, roundSize: 2, shuffleCards: false },
        {},
        false,
        1,
      );
      expect(queue).toHaveLength(2);
      expect(queue[0].cardId).toBe('c3');
      expect(queue[0].pipsAtAttempt).toBe(1);
    });
  });

  describe('Written question disable-ability invariant', () => {
    it('never produces a written question when enableWritten is false, even with repeated misses >= 2', () => {
      const card = makeCard('c1', { front: 'Short Term', back: 'Short Answer' });
      const optsNoWritten: LearnOptions = {
        ...DEFAULT_LEARN_OPTIONS,
        enableMc: true,
        enableTf: true,
        enableWritten: false,
      };

      expect(determineQuestionKind(card, 0, optsNoWritten, 0)).toBe('mc');
      expect(determineQuestionKind(card, 0, optsNoWritten, 5)).toBe('mc');
      expect(determineQuestionKind(card, 1, optsNoWritten, 0)).toBe('mc');
      expect(determineQuestionKind(card, 1, optsNoWritten, 5)).toBe('mc');

      const optsOnlyTf: LearnOptions = {
        ...DEFAULT_LEARN_OPTIONS,
        enableMc: false,
        enableTf: true,
        enableWritten: false,
      };
      expect(determineQuestionKind(card, 0, optsOnlyTf, 3)).toBe('tf');
      expect(determineQuestionKind(card, 1, optsOnlyTf, 3)).toBe('tf');
    });

    it('forces written question on misses >= 2 when enableWritten is true', () => {
      const card = makeCard('c1');
      expect(determineQuestionKind(card, 0, DEFAULT_LEARN_OPTIONS, 2)).toBe('written');
    });
  });

  describe('Item 2: Two-strike mastery per stage with interleaving spacing', () => {
    it('requires 2 correct answers per stage and does NOT jump from stage 0 written straight to Mastered', () => {
      const card = makeCard('c1');
      const initialItem: QueueItem = {
        queueId: 'c1-1',
        cardId: 'c1',
        stageAtAttempt: 0,
        pipsAtAttempt: 0,
        kind: 'written', // Even if answered via written at stage 0!
        seed: 1,
      };

      const queue: QueueItem[] = [
        initialItem,
        { queueId: 'c2-1', cardId: 'c2', stageAtAttempt: 0, pipsAtAttempt: 0, kind: 'mc', seed: 2 },
        { queueId: 'c3-1', cardId: 'c3', stageAtAttempt: 0, pipsAtAttempt: 0, kind: 'mc', seed: 3 },
      ];

      // 1st correct answer at stage 0 -> stays stage 0, pips becomes 1, requeued after at least 2 other cards
      const step1 = computeAnswerTransition({
        currentItem: initialItem,
        currentCard: card,
        isCorrect: true,
        skipped: false,
        mastery: { c1: 0, c2: 0, c3: 0 },
        stagePips: { c1: 0, c2: 0, c3: 0 },
        cardStreaks: {},
        cardMisses: {},
        roundQueue: queue,
        roundIndex: 0,
        roundHistory: [],
        options: DEFAULT_LEARN_OPTIONS,
        nextSeed: 10,
      });

      expect(step1.newStage).toBe(0);
      expect(step1.newPips).toBe(1);
      expect(step1.advancedStage).toBe(false);
      expect(step1.requeuedItem).not.toBeNull();
      // Inserted after at least 2 other cards (index 0 + 1 + 2 = index 3)
      expect(step1.nextRoundQueue.map((q) => q.cardId)).toEqual(['c1', 'c2', 'c3', 'c1']);
      expect(formatFeedbackCopy(true, false, step1.newStage, step1.newPips, step1.advancedStage)).toBe(
        'Correct · 1 of 2 for Familiar',
      );

      // 2nd correct answer at stage 0 (after interleaving) -> advances to stage 1 (Familiar), pips resets to 0
      const secondItem = step1.requeuedItem!;
      const step2 = computeAnswerTransition({
        currentItem: secondItem,
        currentCard: card,
        isCorrect: true,
        skipped: false,
        mastery: step1.updatedMastery,
        stagePips: step1.updatedPips,
        cardStreaks: step1.nextStreaks,
        cardMisses: step1.nextMisses,
        roundQueue: step1.nextRoundQueue,
        roundIndex: 3,
        roundHistory: step1.updatedHistory,
        options: DEFAULT_LEARN_OPTIONS,
        nextSeed: 11,
      });

      expect(step2.newStage).toBe(1);
      expect(step2.newPips).toBe(0);
      expect(step2.advancedStage).toBe(true);
      expect(formatFeedbackCopy(true, false, step2.newStage, step2.newPips, step2.advancedStage)).toBe(
        'Correct! Advanced to Familiar (2/2)',
      );
    });

    it('resets pip count to 0 for the current stage on a wrong answer and requeues later in the round with expanding spacing', () => {
      const card = makeCard('c1');
      const itemAtPip1: QueueItem = {
        queueId: 'c1-2',
        cardId: 'c1',
        stageAtAttempt: 1,
        pipsAtAttempt: 1,
        kind: 'written',
        seed: 2,
      };
      const queue: QueueItem[] = [
        itemAtPip1,
        { queueId: 'c2-1', cardId: 'c2', stageAtAttempt: 1, pipsAtAttempt: 0, kind: 'mc', seed: 3 },
        { queueId: 'c3-1', cardId: 'c3', stageAtAttempt: 1, pipsAtAttempt: 0, kind: 'mc', seed: 4 },
        { queueId: 'c4-1', cardId: 'c4', stageAtAttempt: 1, pipsAtAttempt: 0, kind: 'mc', seed: 5 },
      ];

      const missStep = computeAnswerTransition({
        currentItem: itemAtPip1,
        currentCard: card,
        isCorrect: false,
        skipped: false,
        mastery: { c1: 1, c2: 1, c3: 1, c4: 1 },
        stagePips: { c1: 1, c2: 0, c3: 0, c4: 0 },
        cardStreaks: { c1: 2 },
        cardMisses: { c1: 0 },
        roundQueue: queue,
        roundIndex: 0,
        roundHistory: [],
        options: DEFAULT_LEARN_OPTIONS,
        nextSeed: 20,
      });

      expect(missStep.newStage).toBe(1);
      expect(missStep.newPips).toBe(0); // Reset from 1 to 0!
      expect(missStep.nextMisses.c1).toBe(1);
      expect(missStep.nextStreaks.c1).toBe(0);
      expect(missStep.requeuedItem).not.toBeNull();
      expect(missStep.requeuedItem?.requeued).toBe(true);
    });

    it('spaces repeat appearances with expanding gaps (gap 2 after 1st exposure, gap 4 after 2nd)', () => {
      const baseQueue: QueueItem[] = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => ({
        queueId: `${id}-1`,
        cardId: id,
        stageAtAttempt: 0 as MasteryStage,
        pipsAtAttempt: 0,
        kind: 'mc' as const,
        seed: i + 1,
      }));

      const repeat1: QueueItem = {
        queueId: 'a-2',
        cardId: 'a',
        stageAtAttempt: 0,
        pipsAtAttempt: 1,
        kind: 'mc',
        seed: 10,
      };
      // Exposure 1 at index 0 -> gap of 2 cards ('b', 'c') -> lands at index 3
      const qAfter1 = requeueItemWithSpacing(baseQueue, 0, repeat1, 1);
      expect(qAfter1[3].queueId).toBe('a-2');

      const repeat2: QueueItem = {
        queueId: 'a-3',
        cardId: 'a',
        stageAtAttempt: 1,
        pipsAtAttempt: 1,
        kind: 'written',
        seed: 11,
      };
      // Exposure 2 at index 0 -> expanding gap of 4 cards ('b', 'c', 'd', 'e') -> lands at index 5
      const qAfter2 = requeueItemWithSpacing(baseQueue, 0, repeat2, 2);
      expect(qAfter2[5].queueId).toBe('a-3');
    });
  });

  describe('Item 1: True recourse Override: I was right', () => {
    it('completely reverses miss counters, restores streak, removes wrong requeue, and applies exact correct transition (pips, stage, SRS rating)', () => {
      const card = makeCard('c1');
      const item: QueueItem = {
        queueId: 'c1-1',
        cardId: 'c1',
        stageAtAttempt: 0,
        pipsAtAttempt: 1, // Was at 1/2 pips for Familiar before the mis-graded wrong answer!
        kind: 'written',
        seed: 1,
      };
      const queue: QueueItem[] = [
        item,
        { queueId: 'c2-1', cardId: 'c2', stageAtAttempt: 0, pipsAtAttempt: 0, kind: 'mc', seed: 2 },
      ];

      // First: user answers wrong (e.g., strict grader rejected their written answer)
      const wrongTransition = computeAnswerTransition({
        currentItem: item,
        currentCard: card,
        isCorrect: false,
        skipped: false,
        mastery: { c1: 0, c2: 0 },
        stagePips: { c1: 1, c2: 0 },
        cardStreaks: { c1: 1 },
        cardMisses: { c1: 0 },
        roundQueue: queue,
        roundIndex: 0,
        roundHistory: [],
        options: DEFAULT_LEARN_OPTIONS,
        nextSeed: 50,
      });

      // Wrong answer reset pips to 0, incremented misses to 1, reset streak to 0, and added a retry item
      expect(wrongTransition.updatedPips.c1).toBe(0);
      expect(wrongTransition.nextMisses.c1).toBe(1);
      expect(wrongTransition.nextStreaks.c1).toBe(0);
      expect(wrongTransition.nextRoundQueue.length).toBe(3);

      // Now user clicks "Override: I was right"
      const overrideResult = computeOverrideTransition({
        currentItem: item,
        currentCard: card,
        masteryAfterWrong: wrongTransition.updatedMastery,
        pipsAfterWrong: wrongTransition.updatedPips,
        streaksAfterWrong: wrongTransition.nextStreaks,
        missesAfterWrong: wrongTransition.nextMisses,
        streakBeforeAttempt: 1,
        missesBeforeAttempt: 0,
        roundQueueAfterWrong: wrongTransition.nextRoundQueue,
        roundIndex: 0,
        roundHistoryAfterWrong: wrongTransition.updatedHistory,
        options: DEFAULT_LEARN_OPTIONS,
        nextSeed: 51,
      });

      // Compare against if the user had answered correctly in the first place!
      const directCorrect = computeAnswerTransition({
        currentItem: item,
        currentCard: card,
        isCorrect: true,
        skipped: false,
        mastery: { c1: 0, c2: 0 },
        stagePips: { c1: 1, c2: 0 },
        cardStreaks: { c1: 1 },
        cardMisses: { c1: 0 },
        roundQueue: queue,
        roundIndex: 0,
        roundHistory: [],
        options: DEFAULT_LEARN_OPTIONS,
        nextSeed: 51,
      });

      expect(overrideResult.updatedMastery).toEqual(directCorrect.updatedMastery);
      expect(overrideResult.updatedPips).toEqual(directCorrect.updatedPips);
      expect(overrideResult.nextStreaks).toEqual(directCorrect.nextStreaks);
      expect(overrideResult.nextMisses).toEqual(directCorrect.nextMisses);
      expect(overrideResult.nextRoundQueue).toEqual(directCorrect.nextRoundQueue);
      expect(overrideResult.srsRating).toBe(directCorrect.srsRating);
    });
  });

  describe('Item 5: Checkpoints banner and daily/session mastery goal persistence', () => {
    it('formats checkpoint banner with middot and exact required copy pattern', () => {
      expect(formatCheckpointBannerText(12, 50)).toBe('12/50 mastered · pause and resume anytime');
      expect(formatCheckpointBannerText(0, 10)).toBe('0/10 mastered · pause and resume anytime');
    });

    it('reads and writes daily mastery goal via repository settings helpers', () => {
      const store = new Map<string, string | null>();
      const readFn = (k: string) => store.get(k) ?? null;
      const writeFn = (k: string, v: string | null) => {
        store.set(k, v);
      };

      expect(readDailyMasteryGoal(readFn)).toBe(0);
      writeDailyMasteryGoal(writeFn, 15);
      expect(store.get(LEARN_DAILY_GOAL_KEY)).toBe('15');
      expect(readDailyMasteryGoal(readFn)).toBe(15);

      writeDailyMasteryGoal(writeFn, 0);
      expect(readDailyMasteryGoal(readFn)).toBe(0);
    });
  });

  describe('SECTION 2: Mastery % and Accuracy formulas', () => {
    it('computes unified mastery percentage: (Mastered + 0.5 * Familiar) / session size', () => {
      // 0 Mastered, 6 Familiar of 10 -> (0 + 3) / 10 = 30%
      expect(computeMasteryPercentage(0, 6, 10)).toBe(30);

      // 1 Mastered, 6 Familiar of 10 -> (1 + 3) / 10 = 40%
      expect(computeMasteryPercentage(1, 6, 10)).toBe(40);

      // 0 of 10 -> 0%
      expect(computeMasteryPercentage(0, 0, 10)).toBe(0);

      // All 10 Familiar -> 50%
      expect(computeMasteryPercentage(0, 10, 10)).toBe(50);

      // All 10 Mastered -> 100%
      expect(computeMasteryPercentage(10, 0, 10)).toBe(100);

      // 5 Mastered, 5 Familiar of 10 -> 75%
      expect(computeMasteryPercentage(5, 5, 10)).toBe(75);

      // Empty session
      expect(computeMasteryPercentage(0, 0, 0)).toBe(0);
    });

    it('computes accuracy percentage per scope and ensures any miss never reads 100%', () => {
      // Clean run: 10/10 with no misses -> 100%
      expect(computeAccuracyPercentage(10, 10, false)).toBe(100);

      // 9/10 with 1 miss -> 90%
      expect(computeAccuracyPercentage(9, 10, true)).toBe(90);

      // 199/200 with 1 miss (rounds to 100% mathematically) -> MUST CAP AT 99%
      expect(computeAccuracyPercentage(199, 200, true)).toBe(99);

      // 999/1000 with 1 miss -> MUST CAP AT 99%
      expect(computeAccuracyPercentage(999, 1000, true)).toBe(99);

      // Any miss with 10/10 -> MUST CAP AT 99%
      expect(computeAccuracyPercentage(10, 10, true)).toBe(99);

      // Empty total
      expect(computeAccuracyPercentage(0, 0, false)).toBe(100);
      expect(computeAccuracyPercentage(0, 0, true)).toBe(0);
    });
  });
});
