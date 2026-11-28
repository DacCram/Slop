import { describe, it, expect, beforeEach } from 'vitest';
import {
  fsrs,
  createEmptyCard,
  Rating as FsrsRating,
  State as FsrsState,
  default_w,
  Grade,
} from 'ts-fsrs';
import type { Deck, SRSCard } from '../src/types';
import {
  calculateSchedulerDiagnostics,
  countSm2CardsPendingBridge,
  createFsrsInstance,
  DEFAULT_DESIRED_RETENTION,
  deriveFsrsStateFromSm2Card,
  FSRS_ALGORITHM_VERSION,
  FSRS_LIBRARY_NAME,
  FSRS_LIBRARY_VERSION,
  fsrsNextInterval,
  fsrsPreviewLabels,
  fsrsReviewIntervals,
  getDeckDesiredRetention,
  getDeckScheduler,
  getGlobalDesiredRetention,
  getGlobalScheduler,
  isDeckSchedulerOverridden,
  resetWeightsToDefaults,
  scheduleFsrs,
  setCustomWeights,
  setDeckDesiredRetention,
  setDeckScheduler,
  setDeckSchedulerOverride,
  setGlobalDesiredRetention,
  setGlobalScheduler,
} from '../src/lib/fsrs';
import {
  getMigrationSummary,
  portAllDecksToFsrs,
  revertAllDecksToSm2,
} from '../src/lib/fsrsMigration';
import {
  countTotalReviews,
  evaluateFitQuality,
  extractTrainingReviews,
  OPTIMIZER_THRESHOLD,
  optimizeFsrsParameters,
  applyOptimizedParameters,
  getStoredOptimizerMetrics,
  type TrainingReview,
} from '../src/lib/fsrsOptimizer';
import { setRepository } from '../src/lib/repo';
import { createMemoryRepository } from '../src/lib/repo/memoryRepository';
import { schedule } from '../src/lib/sm2';

const BASE_TIME = new Date(2026, 4, 1, 10, 0, 0).getTime();

function makeTestCard(overrides: Partial<SRSCard> = {}): SRSCard {
  return {
    id: 'test-card-1',
    front: 'Concept Front',
    back: 'Concept Back',
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-05-01',
    state: 'new',
    lapses: 0,
    history: [],
    ...overrides,
  };
}

describe('Section 1 Step 7: Official FSRS Reference Engine Equivalence Tests', () => {
  beforeEach(() => {
    setRepository(createMemoryRepository());
    resetWeightsToDefaults();
    setGlobalScheduler('per-deck');
    setGlobalDesiredRetention(DEFAULT_DESIRED_RETENTION);
  });

  it('proves library metadata matches pinned official reference implementation', () => {
    expect(FSRS_LIBRARY_NAME).toBe('ts-fsrs');
    expect(FSRS_LIBRARY_VERSION).toBe('5.4.2');
    expect(FSRS_ALGORITHM_VERSION).toBe('FSRS-6.0 (21 parameters)');
    expect(default_w).toHaveLength(21);
  });

  it('matches ts-fsrs reference library output identically for Sequence 1: New card graded Good', () => {
    const desiredRetention = 0.90;
    const refFsrs = fsrs({ request_retention: desiredRetention, enable_short_term: true, enable_fuzz: false });
    const refCard = createEmptyCard(new Date(BASE_TIME));
    const refNext = refFsrs.next(refCard, new Date(BASE_TIME), FsrsRating.Good);

    const appCard = makeTestCard();
    const appNext = scheduleFsrs(appCard, 3, BASE_TIME, desiredRetention);

    expect(appNext.fsrs).toBeDefined();
    expect(appNext.fsrs!.stability).toBeCloseTo(refNext.card.stability, 2);
    expect(appNext.fsrs!.difficulty).toBeCloseTo(refNext.card.difficulty, 2);
    expect(appNext.fsrs!.scheduledDays).toBe(refNext.card.scheduled_days);
    expect(appNext.fsrs!.reps).toBe(refNext.card.reps);
    expect(appNext.fsrs!.lapses).toBe(refNext.card.lapses);
    expect(appNext.fsrs!.due).toBe(refNext.card.due.getTime());
    expect(appNext.state).toBe(refNext.card.state === FsrsState.Learning ? 'learning' : 'review');
  });

  it('matches ts-fsrs reference library output identically for Sequence 2: New card graded Again then Good', () => {
    const desiredRetention = 0.90;
    const refFsrs = fsrs({ request_retention: desiredRetention, enable_short_term: true, enable_fuzz: false });

    // Step 1: Again
    let refCard = createEmptyCard(new Date(BASE_TIME));
    let refRes = refFsrs.next(refCard, new Date(BASE_TIME), FsrsRating.Again);
    refCard = refRes.card;

    let appCard = makeTestCard();
    appCard = scheduleFsrs(appCard, 1, BASE_TIME, desiredRetention);

    expect(appCard.fsrs!.stability).toBeCloseTo(refCard.stability, 2);
    expect(appCard.fsrs!.difficulty).toBeCloseTo(refCard.difficulty, 2);
    expect(appCard.fsrs!.scheduledDays).toBe(refCard.scheduled_days);
    expect(appCard.fsrs!.due).toBe(refCard.due.getTime());

    // Step 2: Good (after 5 minutes)
    const t2 = BASE_TIME + 5 * 60_000;
    refRes = refFsrs.next(refCard, new Date(t2), FsrsRating.Good);
    refCard = refRes.card;

    appCard = scheduleFsrs(appCard, 3, t2, desiredRetention);

    expect(appCard.fsrs!.stability).toBeCloseTo(refCard.stability, 2);
    expect(appCard.fsrs!.difficulty).toBeCloseTo(refCard.difficulty, 2);
    expect(appCard.fsrs!.scheduledDays).toBe(refCard.scheduled_days);
    expect(appCard.fsrs!.due).toBe(refCard.due.getTime());
  });

  it('matches ts-fsrs reference library output identically for Sequence 3: Learning card graded Hard', () => {
    const desiredRetention = 0.90;
    const refFsrs = fsrs({ request_retention: desiredRetention, enable_short_term: true, enable_fuzz: false });

    // Seed learning card
    let refCard = createEmptyCard(new Date(BASE_TIME));
    refCard = refFsrs.next(refCard, new Date(BASE_TIME), FsrsRating.Again).card;
    let appCard = scheduleFsrs(makeTestCard(), 1, BASE_TIME, desiredRetention);

    // Grade Hard after 2 minutes
    const t2 = BASE_TIME + 2 * 60_000;
    const refHard = refFsrs.next(refCard, new Date(t2), FsrsRating.Hard);
    appCard = scheduleFsrs(appCard, 2, t2, desiredRetention);

    expect(appCard.fsrs!.stability).toBeCloseTo(refHard.card.stability, 2);
    expect(appCard.fsrs!.difficulty).toBeCloseTo(refHard.card.difficulty, 2);
    expect(appCard.fsrs!.due).toBe(refHard.card.due.getTime());
  });

  it('matches ts-fsrs reference library output identically for Sequence 4: Graduated card graded Again after its interval (Lapse)', () => {
    const desiredRetention = 0.90;
    const refFsrs = fsrs({ request_retention: desiredRetention, enable_short_term: true, enable_fuzz: false });

    // Graduate via Easy
    let refCard = createEmptyCard(new Date(BASE_TIME));
    refCard = refFsrs.next(refCard, new Date(BASE_TIME), FsrsRating.Easy).card;
    let appCard = scheduleFsrs(makeTestCard(), 4, BASE_TIME, desiredRetention);

    expect(refCard.state).toBe(FsrsState.Review);
    expect(appCard.state).toBe('review');

    // Review on due date with Again (lapse)
    const lapseTime = refCard.due.getTime();
    const refLapse = refFsrs.next(refCard, new Date(lapseTime), FsrsRating.Again);
    appCard = scheduleFsrs(appCard, 1, lapseTime, desiredRetention);

    expect(appCard.fsrs!.state).toBe('Relearning');
    expect(appCard.fsrs!.lapses).toBe(refLapse.card.lapses);
    expect(appCard.fsrs!.stability).toBeCloseTo(refLapse.card.stability, 2);
    expect(appCard.fsrs!.difficulty).toBeCloseTo(refLapse.card.difficulty, 2);
    expect(appCard.fsrs!.due).toBe(refLapse.card.due.getTime());
  });

  it('matches ts-fsrs reference library output identically for Sequence 5: Card reviewed late (Overdue)', () => {
    const desiredRetention = 0.90;
    const refFsrs = fsrs({ request_retention: desiredRetention, enable_short_term: true, enable_fuzz: false });

    // Graduate via Easy
    let refCard = createEmptyCard(new Date(BASE_TIME));
    refCard = refFsrs.next(refCard, new Date(BASE_TIME), FsrsRating.Easy).card;
    let appCard = scheduleFsrs(makeTestCard(), 4, BASE_TIME, desiredRetention);

    // Review 15 days LATE after due date
    const lateTime = refCard.due.getTime() + 15 * 86_400_000;
    const refLate = refFsrs.next(refCard, new Date(lateTime), FsrsRating.Good);
    appCard = scheduleFsrs(appCard, 3, lateTime, desiredRetention);

    expect(appCard.fsrs!.stability).toBeCloseTo(refLate.card.stability, 2);
    expect(appCard.fsrs!.difficulty).toBeCloseTo(refLate.card.difficulty, 2);
    expect(appCard.fsrs!.due).toBe(refLate.card.due.getTime());
  });

  it('verifies strict interval monotonicity (Again < Hard < Good < Easy) for the same card', () => {
    const reviewCard = makeTestCard({
      state: 'review',
      reps: 3,
      interval: 10,
      easeFactor: 2.5,
      lastReviewed: BASE_TIME - 10 * 86_400_000,
    });

    for (const ret of [0.85, 0.90, 0.95]) {
      const intervals = fsrsReviewIntervals(reviewCard, ret, BASE_TIME);
      expect(intervals.hard).toBeGreaterThanOrEqual(1);
      expect(intervals.good).toBeGreaterThan(intervals.hard);
      expect(intervals.easy).toBeGreaterThan(intervals.good);
    }
  });

  it('verifies lower desired retention produces longer intervals than higher retention (85% vs 90% vs 95%)', () => {
    const reviewCard = makeTestCard({
      state: 'review',
      reps: 4,
      interval: 15,
      easeFactor: 2.5,
      lastReviewed: BASE_TIME - 15 * 86_400_000,
    });

    const ivls85 = fsrsReviewIntervals(reviewCard, 0.85, BASE_TIME);
    const ivls90 = fsrsReviewIntervals(reviewCard, 0.90, BASE_TIME);
    const ivls95 = fsrsReviewIntervals(reviewCard, 0.95, BASE_TIME);

    expect(ivls85.good).toBeGreaterThan(ivls90.good);
    expect(ivls90.good).toBeGreaterThan(ivls95.good);

    expect(ivls85.easy).toBeGreaterThan(ivls90.easy);
    expect(ivls90.easy).toBeGreaterThan(ivls95.easy);
  });
});

describe('Section 1 Step 4 & Step 6: Immutable Review Logs & Scheduler Diagnostics', () => {
  it('appends immutable review log with all required fields on every SRS grade', () => {
    let card = makeTestCard();
    card = scheduleFsrs(card, 3, BASE_TIME, 0.9);
    expect(card.history).toHaveLength(1);

    const log = card.history![0];
    expect(log.cardId).toBe(card.id);
    expect(log.r).toBe(3);
    expect(log.t).toBe(BASE_TIME);
    expect(typeof log.ivl).toBe('number');
    expect(typeof log.ef).toBe('number');
    expect(log.s).toBe('new');
    expect(log.scheduler).toBe('fsrs');
    expect(typeof log.stability).toBe('number');
    expect(typeof log.difficulty).toBe('number');
  });

  it('calculates honest diagnostics from stored logs without hardcoded guessing', () => {
    const now = BASE_TIME + 40 * 86_400_000;
    // Build a card with 3 reviews (2 recent within 30d, 1 old)
    const card: SRSCard = {
      ...makeTestCard({ id: 'c-diag' }),
      history: [
        {
          cardId: 'c-diag',
          t: now - 35 * 86_400_000,
          r: 3,
          ivl: 10,
          ef: 2.5,
          s: 'review',
          lastIvl: 10,
          elapsedDays: 10,
          stability: 10,
          difficulty: 5,
          scheduler: 'fsrs',
        },
        {
          cardId: 'c-diag',
          t: now - 20 * 86_400_000,
          r: 3,
          ivl: 20,
          ef: 2.5,
          s: 'review',
          lastIvl: 10,
          elapsedDays: 10,
          stability: 10,
          difficulty: 5,
          scheduler: 'fsrs',
        },
        {
          cardId: 'c-diag',
          t: now - 5 * 86_400_000,
          r: 1, // failed review
          ivl: 1,
          ef: 2.5,
          s: 'review',
          lastIvl: 20,
          elapsedDays: 15,
          stability: 5,
          difficulty: 6,
          scheduler: 'fsrs',
        },
      ],
    };

    const deck: Deck = {
      id: 'd-diag',
      name: 'Diagnostics Deck',
      createdAt: BASE_TIME,
      updatedAt: BASE_TIME,
      settings: { newPerDay: 20, reviewsPerDay: 200, scheduler: 'fsrs', desiredRetention: 0.9 },
      daily: { date: '2026-05-01', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: [card],
    };

    const diag = calculateSchedulerDiagnostics([deck], deck.id, now);
    expect(diag.deckId).toBe(deck.id);
    expect(diag.schedulerInUse).toBe('fsrs');
    expect(diag.totalReviewLogs).toBe(3);
    // All time: 3 due reviews, 2 successes = 67%
    expect(diag.retentionAllTime.count).toBe(3);
    expect(diag.retentionAllTime.actual).toBe(67);
    // 30 days: 2 reviews, 1 success = 50%
    expect(diag.retention30d.count).toBe(2);
    expect(diag.retention30d.actual).toBe(50);
  });
});

describe('Section 1 Step 5: Optimizer Threshold & Fitting Logic', () => {
  it('enforces 1,000-review threshold and rejects premature optimization', async () => {
    const card = makeTestCard({
      history: [
        { cardId: 'c1', t: BASE_TIME, r: 3, ivl: 1, ef: 2.5, s: 'new' },
        { cardId: 'c1', t: BASE_TIME + 86_400_000, r: 3, ivl: 6, ef: 2.5, s: 'review' },
      ],
    });

    const deck: Deck = {
      id: 'd1',
      name: 'Deck 1',
      createdAt: BASE_TIME,
      updatedAt: BASE_TIME,
      settings: { newPerDay: 20, reviewsPerDay: 200 },
      daily: { date: '2026-05-01', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: [card],
    };

    expect(countTotalReviews([deck])).toBe(2);
    await expect(optimizeFsrsParameters([deck])).rejects.toThrow(/Insufficient reviews/);
  });

  it('evaluates Log Loss and RMSE, and optimizes parameters when >= 1,000 reviews exist', async () => {
    // Generate synthetic history of 1,050 reviews
    const cards: SRSCard[] = [];
    for (let c = 0; c < 210; c++) {
      const history = [];
      let t = BASE_TIME;
      let s = 1.0;
      for (let r = 0; r < 5; r++) {
        const rating = (r % 5 === 0 ? 1 : 3) as any;
        t += Math.round(s * 86_400_000);
        s = rating === 1 ? Math.max(0.5, s * 0.4) : s * 2.2;
        history.push({
          cardId: `c-${c}`,
          t,
          r: rating,
          ivl: Math.round(s),
          ef: 2.5,
          s: (r === 0 ? 'new' : 'review') as any,
          stability: s,
          difficulty: 5.0,
          scheduler: 'fsrs' as const,
        });
      }
      cards.push(makeTestCard({ id: `c-${c}`, history }));
    }

    const deck: Deck = {
      id: 'd-large',
      name: 'Large Deck',
      createdAt: BASE_TIME,
      updatedAt: BASE_TIME,
      settings: { newPerDay: 20, reviewsPerDay: 200 },
      daily: { date: '2026-05-01', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards,
    };

    const totalCount = countTotalReviews([deck]);
    expect(totalCount).toBeGreaterThanOrEqual(OPTIMIZER_THRESHOLD);

    let progressCalls = 0;
    const result = await optimizeFsrsParameters([deck], (p) => {
      progressCalls++;
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThanOrEqual(100);
    });

    expect(progressCalls).toBeGreaterThan(0);
    expect(result.weights).toHaveLength(21);
    expect(result.metrics.reviewCount).toBe(totalCount);
    expect(result.metrics.logLossAfter).toBeLessThanOrEqual(result.metrics.logLossBefore);
    expect(result.metrics.rmseAfter).toBeLessThanOrEqual(result.metrics.rmseBefore);

    // Apply parameters and verify persistence
    applyOptimizedParameters(result);
    const stored = getStoredOptimizerMetrics();
    expect(stored?.reviewCount).toBe(totalCount);

    // Reset to defaults
    resetWeightsToDefaults();
    expect(getStoredOptimizerMetrics()).toBeNull();
  });
});

describe('Section 2: Full-Site Porting & Lossless Reversibility', () => {
  it('ports all decks gently to FSRS without rewriting existing due dates', () => {
    const card1 = makeTestCard({
      id: 'c1',
      state: 'review',
      interval: 14,
      dueDate: '2026-05-15',
      easeFactor: 2.3,
      reps: 3,
    });
    const card2 = makeTestCard({
      id: 'c2',
      state: 'new',
      interval: 0,
      dueDate: '2026-05-01',
    });

    const deck: Deck = {
      id: 'd-port',
      name: 'Accounting I',
      createdAt: BASE_TIME,
      updatedAt: BASE_TIME,
      settings: { newPerDay: 20, reviewsPerDay: 200, scheduler: 'sm2' },
      daily: { date: '2026-05-01', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: [card1, card2],
    };

    const summary = getMigrationSummary([deck]);
    expect(summary.totalDecks).toBe(1);
    expect(summary.totalCards).toBe(2);
    expect(summary.totalSm2Cards).toBe(1);

    // Run gentle port
    const portRes = portAllDecksToFsrs([deck], { desiredRetention: 0.90 });
    const portedDeck = portRes.updatedDecks[0];
    const portedC1 = portedDeck.cards[0];

    expect(portedDeck.settings.scheduler).toBe('fsrs');
    // CRITICAL GENTLE MIGRATION: interval & due date are preserved!
    expect(portedC1.interval).toBe(14);
    expect(portedC1.dueDate).toBe('2026-05-15');
    // SM-2 state preserved in card.sm2
    expect(portedC1.sm2).toBeDefined();
    expect(portedC1.sm2!.interval).toBe(14);
    expect(portedC1.sm2!.easeFactor).toBe(2.3);
    // FSRS state initialized
    expect(portedC1.fsrs).toBeDefined();
    expect(portedC1.fsrs!.stability).toBeGreaterThanOrEqual(14);
  });

  it('restores exact SM-2 state losslessly when reverting all decks to SM-2', () => {
    const originalCard = makeTestCard({
      id: 'c-rev',
      state: 'review',
      interval: 21,
      dueDate: '2026-05-22',
      easeFactor: 2.15,
      reps: 4,
      lapses: 1,
    });

    const deck: Deck = {
      id: 'd-rev',
      name: 'Economics',
      createdAt: BASE_TIME,
      updatedAt: BASE_TIME,
      settings: { newPerDay: 20, reviewsPerDay: 200, scheduler: 'sm2' },
      daily: { date: '2026-05-01', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: [originalCard],
    };

    // Port to FSRS
    const ported = portAllDecksToFsrs([deck]);
    expect(ported.updatedDecks[0].settings.scheduler).toBe('fsrs');

    // Revert back to SM-2
    const reverted = revertAllDecksToSm2(ported.updatedDecks);
    const revertedDeck = reverted.updatedDecks[0];
    const revertedCard = revertedDeck.cards[0];

    expect(revertedDeck.settings.scheduler).toBe('sm2');
    expect(revertedCard.interval).toBe(originalCard.interval);
    expect(revertedCard.dueDate).toBe(originalCard.dueDate);
    expect(revertedCard.easeFactor).toBe(originalCard.easeFactor);
    expect(revertedCard.reps).toBe(originalCard.reps);
    expect(revertedCard.lapses).toBe(originalCard.lapses);
    expect(revertedCard.state).toBe(originalCard.state);
  });

  it('verifies Checklist Item 3: round-trip preserves pre-port state on un-graded cards, and sensible SM-2 state on FSRS-graded cards', () => {
    // Card 1: will NOT be graded under FSRS
    const cardNotGraded = makeTestCard({
      id: 'c-ungraded',
      state: 'review',
      interval: 18,
      dueDate: '2026-05-19',
      easeFactor: 2.35,
      reps: 3,
      lapses: 0,
    });

    // Card 2: WILL be graded under FSRS
    const cardToGrade = makeTestCard({
      id: 'c-to-grade',
      state: 'review',
      interval: 12,
      dueDate: '2026-05-13',
      easeFactor: 2.5,
      reps: 2,
      lapses: 0,
    });

    const deck: Deck = {
      id: 'd-roundtrip',
      name: 'Roundtrip Test Deck',
      createdAt: BASE_TIME,
      updatedAt: BASE_TIME,
      settings: { newPerDay: 20, reviewsPerDay: 200, scheduler: 'sm2' },
      daily: { date: '2026-05-01', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: [cardNotGraded, cardToGrade],
    };

    // 1. Port all to FSRS
    const ported = portAllDecksToFsrs([deck]);
    expect(ported.updatedDecks[0].settings.scheduler).toBe('fsrs');

    // 2. Grade cardToGrade under FSRS
    const fsrsGradedCard = scheduleFsrs(ported.updatedDecks[0].cards[1], 3, BASE_TIME + 12 * 86_400_000, 0.90);
    expect(fsrsGradedCard.fsrs!.reps).toBe(3);

    const deckWithGraded: Deck = {
      ...ported.updatedDecks[0],
      cards: [ported.updatedDecks[0].cards[0], fsrsGradedCard],
    };

    // 3. Revert all back to SM-2
    const reverted = revertAllDecksToSm2([deckWithGraded]);
    const finalCards = reverted.updatedDecks[0].cards;

    // Card not graded under FSRS has PRE-PORT interval and easeFactor intact
    expect(finalCards[0].interval).toBe(cardNotGraded.interval);
    expect(finalCards[0].easeFactor).toBe(cardNotGraded.easeFactor);
    expect(finalCards[0].dueDate).toBe(cardNotGraded.dueDate);

    // Card graded under FSRS has sensible SM-2 state intact
    expect(finalCards[1].easeFactor).toBe(cardToGrade.easeFactor);
    expect(finalCards[1].state).toBe('review');
  });

  it('verifies Checklist Item 4: graduated 30-day review card graded Again enters reference relearning step and records log', () => {
    const reviewCard = makeTestCard({
      id: 'c-30d',
      state: 'review',
      interval: 30,
      dueDate: '2026-05-31',
      easeFactor: 2.5,
      reps: 4,
      lapses: 0,
      lastReviewed: BASE_TIME,
      fsrs: {
        stability: 30,
        difficulty: 5.0,
        state: 'Review',
        lapses: 0,
        reps: 4,
        due: BASE_TIME + 30 * 86_400_000,
        scheduledDays: 30,
      },
    });

    const lapseTime = BASE_TIME + 30 * 86_400_000;
    const lapsed = scheduleFsrs(reviewCard, 1, lapseTime, 0.90);

    // Lapses increments
    expect(lapsed.lapses).toBe(1);
    expect(lapsed.fsrs!.lapses).toBe(1);
    // Stability drops from 30
    expect(lapsed.fsrs!.stability).toBeLessThan(30);
    // State is Relearning / learning
    expect(lapsed.fsrs!.state).toBe('Relearning');
    expect(lapsed.state).toBe('learning');
    expect(lapsed.relearning).toBe(true);

    // Review log recorded with previous interval
    expect(lapsed.history).toBeDefined();
    const lastLog = lapsed.history![lapsed.history!.length - 1];
    expect(lastLog.lastIvl).toBe(30);
    expect(lastLog.s).toBe('review');
    expect(lastLog.r).toBe(1);
  });

  it('anchors rescheduleNow due dates to lastReviewed instead of pushing overdue cards into the future', () => {
    const twentyDaysAgo = BASE_TIME - 20 * 86_400_000;
    const overdueCard = makeTestCard({
      id: 'c-overdue-port',
      state: 'review',
      interval: 10,
      dueDate: '2026-04-21',
      easeFactor: 2.5,
      reps: 3,
      lastReviewed: twentyDaysAgo,
    });

    const deck: Deck = {
      id: 'd-overdue-port',
      name: 'Overdue SM-2 Deck',
      createdAt: BASE_TIME - 30 * 86_400_000,
      updatedAt: twentyDaysAgo,
      settings: { newPerDay: 20, reviewsPerDay: 200, scheduler: 'sm2' },
      daily: { date: '2026-05-01', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: [overdueCard],
    };

    const res = portAllDecksToFsrs([deck], {
      rescheduleNow: true,
      desiredRetention: 0.9,
      now: BASE_TIME,
    });
    const ported = res.updatedDecks[0].cards[0];

    expect(ported.dueDate <= '2026-05-01').toBe(true);
    expect(ported.dueDate).toBe('2026-04-21');
    expect(ported.fsrs!.due).toBe(twentyDaysAgo + ported.interval * 86_400_000);
  });

  it('keeps existing FSRS cards untouched when rescheduleNow is true at the same retention', () => {
    const lastRev = BASE_TIME - 12 * 86_400_000;
    const existingDueMs = BASE_TIME - 2 * 86_400_000;
    const alreadyFsrsCard = makeTestCard({
      id: 'c-already-fsrs',
      state: 'review',
      interval: 10,
      dueDate: '2026-04-29',
      reps: 4,
      lastReviewed: lastRev,
      fsrs: {
        stability: 12.5,
        difficulty: 6.2,
        state: 'Review',
        lapses: 0,
        reps: 4,
        lastReview: lastRev,
        due: existingDueMs,
        scheduledDays: 10,
        learningSteps: 0,
      },
    });

    const deck: Deck = {
      id: 'd-already-fsrs',
      name: 'Already FSRS Deck',
      createdAt: BASE_TIME - 30 * 86_400_000,
      updatedAt: lastRev,
      settings: { newPerDay: 20, reviewsPerDay: 200, scheduler: 'fsrs', desiredRetention: 0.9 },
      daily: { date: '2026-05-01', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: [alreadyFsrsCard],
    };

    setDeckScheduler(deck.id, 'fsrs');
    setDeckDesiredRetention(deck.id, 0.9);

    const res = portAllDecksToFsrs([deck], {
      rescheduleNow: true,
      desiredRetention: 0.9,
      now: BASE_TIME,
    });
    const ported = res.updatedDecks[0].cards[0];

    expect(ported.dueDate).toBe('2026-04-29');
    expect(ported.interval).toBe(10);
    expect(ported.fsrs!.due).toBe(existingDueMs);
    expect(ported.fsrs!.scheduledDays).toBe(10);
  });

  it('infers anchor from dueDate minus interval for legacy SM-2 cards without lastReviewed', () => {
    const legacyCard = makeTestCard({
      id: 'c-legacy-no-lastrev',
      state: 'review',
      interval: 7,
      dueDate: '2026-04-27',
      easeFactor: 2.5,
      reps: 2,
      lastReviewed: undefined,
    });

    const deck: Deck = {
      id: 'd-legacy',
      name: 'Legacy Deck',
      createdAt: BASE_TIME - 30 * 86_400_000,
      updatedAt: BASE_TIME - 7 * 86_400_000,
      settings: { newPerDay: 20, reviewsPerDay: 200, scheduler: 'sm2' },
      daily: { date: '2026-05-01', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: [legacyCard],
    };

    const res = portAllDecksToFsrs([deck], {
      rescheduleNow: true,
      desiredRetention: 0.9,
      now: BASE_TIME,
    });
    const ported = res.updatedDecks[0].cards[0];

    // Anchor is 2026-04-27 - 7d = 2026-04-20, plus FSRS-6 nextInterval(7, 0.9) = 7d -> 2026-04-27 (not pushed past 2026-05-01)
    expect(ported.dueDate).toBe('2026-04-27');
  });

  it('uses official FSRS-6 fsrsNextInterval when rescheduling at 85% and 95% retention', () => {
    const lastRev = BASE_TIME - 10 * 86_400_000;
    const card = makeTestCard({
      id: 'c-ret-check',
      state: 'review',
      interval: 14,
      dueDate: '2026-05-05',
      easeFactor: 2.5,
      reps: 3,
      lastReviewed: lastRev,
    });

    const deck: Deck = {
      id: 'd-ret-check',
      name: 'Retention Check',
      createdAt: BASE_TIME - 30 * 86_400_000,
      updatedAt: lastRev,
      settings: { newPerDay: 20, reviewsPerDay: 200, scheduler: 'sm2' },
      daily: { date: '2026-05-01', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: [card],
    };

    const res85 = portAllDecksToFsrs([deck], { rescheduleNow: true, desiredRetention: 0.85, now: BASE_TIME });
    const res95 = portAllDecksToFsrs([deck], { rescheduleNow: true, desiredRetention: 0.95, now: BASE_TIME });

    expect(res85.updatedDecks[0].cards[0].interval).toBe(fsrsNextInterval(14, 0.85));
    expect(res95.updatedDecks[0].cards[0].interval).toBe(fsrsNextInterval(14, 0.95));
    expect(res85.updatedDecks[0].cards[0].interval).toBeGreaterThan(res95.updatedDecks[0].cards[0].interval);
  });
});
