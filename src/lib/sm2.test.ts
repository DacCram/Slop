import { describe, expect, it } from 'vitest';
import type { Deck, SRSCard } from '../types';
import { deckCounts, pickNext, previewLabels, reviewIntervals, schedule, sm2Ease } from './sm2';
import { addDays, srsToday } from './date';

const NOW = new Date(2026, 9, 5, 12, 0, 0).getTime();
const TODAY = srsToday(NOW);

function card(over: Partial<SRSCard> = {}): SRSCard {
  return {
    id: Math.random().toString(36).slice(2),
    front: 'Q',
    back: 'A',
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: TODAY,
    state: 'new',
    ...over,
  };
}

function deck(cards: SRSCard[], over: Partial<Deck> = {}): Deck {
  return {
    id: 'd',
    name: 'D',
    createdAt: 0,
    updatedAt: 0,
    cards,
    settings: { newPerDay: 20, reviewsPerDay: 200 },
    daily: { date: TODAY, newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    ...over,
  };
}

describe('sm2Ease (canonical SM-2 formula)', () => {
  it('q=5 adds 0.10, q=4 keeps, q=3 subtracts 0.14', () => {
    expect(sm2Ease(2.5, 5)).toBe(2.6);
    expect(sm2Ease(2.5, 4)).toBe(2.5);
    expect(sm2Ease(2.5, 3)).toBe(2.36);
  });
  it('never drops below 1.3', () => {
    expect(sm2Ease(1.35, 3)).toBe(1.3);
  });

  it('updates ease factors on new/learning ratings: Easy raises ease, Again then Good preserves reduced ease', () => {
    const newCardEasy = card({ state: 'new', easeFactor: 2.5 });
    const graduatedEasy = schedule(newCardEasy, 4, NOW);
    expect(graduatedEasy.state).toBe('review');
    expect(graduatedEasy.interval).toBe(4);
    expect(graduatedEasy.easeFactor).toBe(2.6);

    const newCardAgain = card({ state: 'new', easeFactor: 2.5 });
    const learningAgain = schedule(newCardAgain, 1, NOW);
    expect(learningAgain.state).toBe('learning');
    expect(learningAgain.easeFactor).toBe(2.3);

    const graduatedGood = schedule(learningAgain, 3, NOW);
    expect(graduatedGood.state).toBe('review');
    expect(graduatedGood.interval).toBe(1);
    expect(graduatedGood.easeFactor).toBe(2.3);
  });

  it('Again and Hard on a card in learning phase reduce ease factor (Section 4.5)', () => {
    const learningCard = card({ state: 'learning', reps: 0, easeFactor: 2.5 });
    const againCard = schedule(learningCard, 1, NOW);
    expect(againCard.easeFactor).toBe(2.3);

    const hardCard = schedule(learningCard, 2, NOW);
    expect(hardCard.easeFactor).toBe(2.36);
  });
});

describe('learning phase', () => {
  it('Again on a new card re-shows in 1 minute', () => {
    const c = schedule(card(), 1, NOW);
    expect(c.state).toBe('learning');
    expect(c.dueAt).toBe(NOW + 60_000);
  });

  it('Hard on a new card re-shows in 5 minutes', () => {
    const c = schedule(card(), 2, NOW);
    expect(c.state).toBe('learning');
    expect(c.dueAt).toBe(NOW + 5 * 60_000);
  });

  it('Good graduates to 1 day', () => {
    const c = schedule(card(), 3, NOW);
    expect(c.state).toBe('review');
    expect(c.interval).toBe(1);
    expect(c.reps).toBe(1);
    expect(c.dueDate).toBe(addDays(TODAY, 1));
  });

  it('late-night session before cutoff (03:30 AM) schedules graduated 1-day card for tomorrow, not today', () => {
    // 03:30 AM on Oct 6 (calendar day Oct 6, but srsToday is Oct 5 because cutoff is 4 AM)
    const lateNightNow = new Date(2026, 9, 6, 3, 30, 0).getTime();
    const c = schedule(card(), 3, lateNightNow);
    expect(c.state).toBe('review');
    expect(c.interval).toBe(1);
    // Must be due on Oct 7 (calendar tomorrow), NOT Oct 6 (which starts in 30 minutes at 4 AM)
    expect(c.dueDate).toBe('2026-10-07');
  });

  it('Easy graduates immediately with 4 days', () => {
    const c = schedule(card(), 4, NOW);
    expect(c.state).toBe('review');
    expect(c.interval).toBe(4);
    expect(c.dueDate).toBe(addDays(TODAY, 4));
  });

  it('preview labels for a new card strictly use 1m, 5m, 1d, 4d', () => {
    expect(previewLabels(card(), NOW)).toEqual({ 1: '1m', 2: '5m', 3: '1d', 4: '4d' });
  });
});

describe('review phase (SM-2 intervals)', () => {
  it('follows 1 -> 6 -> I*EF for Good', () => {
    let c = card({ state: 'review', reps: 1, interval: 1 });
    c = schedule(c, 3, NOW);
    expect(c.interval).toBe(6);
    expect(c.reps).toBe(2);
    c = schedule(c, 3, NOW);
    expect(c.interval).toBe(15); // round(6 * 2.5)
    expect(c.easeFactor).toBe(2.5);
  });

  it('Hard multiplies by 1.2 and lowers ease; Easy applies bonus and raises ease', () => {
    const base = card({ state: 'review', reps: 3, interval: 10 });
    const hard = schedule(base, 2, NOW);
    expect(hard.interval).toBe(12);
    expect(hard.easeFactor).toBe(2.36);
    const easy = schedule(base, 4, NOW);
    expect(easy.interval).toBe(Math.round(25 * 1.3));
    expect(easy.easeFactor).toBe(2.6);
  });

  it('keeps Hard < Good < Easy', () => {
    for (const [reps, interval, ef] of [
      [1, 1, 1.3],
      [2, 6, 1.3],
      [5, 3, 1.3],
      [8, 200, 2.8],
    ]) {
      const i = reviewIntervals({ reps, interval, easeFactor: ef });
      expect(i.hard).toBeLessThan(i.good);
      expect(i.good).toBeLessThan(i.easy);
    }
  });

  it('Again lapses: reps=0, ease -0.20, relearn in 10m then back to 1 day', () => {
    const base = card({ state: 'review', reps: 4, interval: 30, easeFactor: 2.5 });
    const lapsed = schedule(base, 1, NOW);
    expect(lapsed.state).toBe('learning');
    expect(lapsed.relearning).toBe(true);
    expect(lapsed.reps).toBe(0);
    expect(lapsed.lapses).toBe(1);
    expect(lapsed.easeFactor).toBe(2.3);
    expect(lapsed.dueAt! - NOW).toBe(10 * 60_000);
    const relearned = schedule(lapsed, 3, NOW);
    expect(relearned.state).toBe('review');
    expect(relearned.interval).toBe(1);
    expect(relearned.relearning).toBe(false);
  });

  it('records history', () => {
    const c = schedule(schedule(card(), 3, NOW), 3, NOW);
    expect(c.history).toHaveLength(2);
    expect(c.lastReviewed).toBe(NOW);
  });
});

describe('queue', () => {
  it('respects the daily new card limit', () => {
    const cards = Array.from({ length: 30 }, () => card());
    const d = deck(cards, { settings: { newPerDay: 5, reviewsPerDay: 200 } });
    expect(deckCounts(d, NOW).new).toBe(5);
    const done = deck(cards, { settings: { newPerDay: 5, reviewsPerDay: 200 }, daily: { date: TODAY, newDone: 5, reviewDone: 0, newBonus: 0, reviewBonus: 0 } });
    expect(pickNext(done, NOW)).toBeNull();
  });

  it('resets daily counters on a new day', () => {
    const d = deck([card()], { daily: { date: '2000-01-01', newDone: 99, reviewDone: 99, newBonus: 0, reviewBonus: 0 } });
    expect(deckCounts(d, NOW).new).toBe(1);
  });

  it('prioritises due learning > due reviews > new', () => {
    const n = card();
    const r = card({ state: 'review', reps: 2, interval: 6, dueDate: addDays(TODAY, -1) });
    const l = card({ state: 'learning', dueAt: NOW - 1000 });
    expect(pickNext(deck([n, r, l]), NOW)?.id).toBe(l.id);
    expect(pickNext(deck([n, r]), NOW)?.id).toBe(r.id);
    expect(pickNext(deck([n]), NOW)?.id).toBe(n.id);
  });

  it('learns ahead within 20 minutes when nothing else is due', () => {
    const l = card({ state: 'learning', dueAt: NOW + 5 * 60_000 });
    expect(pickNext(deck([l]), NOW)?.id).toBe(l.id);
    const far = card({ state: 'learning', dueAt: NOW + 60 * 60_000 });
    expect(pickNext(deck([far]), NOW)).toBeNull();
  });

  it('does not show future reviews', () => {
    const r = card({ state: 'review', reps: 2, interval: 6, dueDate: addDays(TODAY, 3) });
    expect(pickNext(deck([r]), NOW)).toBeNull();
  });

  it('respects learned and new card filters', () => {
    const n = card({ id: 'new-1', state: 'new' });
    const r = card({ id: 'rev-1', state: 'review', reps: 2, interval: 6, dueDate: addDays(TODAY, -1) });
    const testDeck = deck([n, r]);

    // 'all' returns review first
    expect(pickNext(testDeck, NOW, undefined, 'all')?.id).toBe('rev-1');
    // 'new' skips review and returns new card
    expect(pickNext(testDeck, NOW, undefined, 'new')?.id).toBe('new-1');
    // 'learned' returns review and does NOT return new card when reviews are done
    expect(pickNext(testDeck, NOW, undefined, 'learned')?.id).toBe('rev-1');
    expect(pickNext(deck([n]), NOW, undefined, 'learned')).toBeNull();
  });
});

describe('SM-2 edge cases: lapses, ease floor, interval rounding, and relearning', () => {
  it('lapses: increments lapse count and resets reps on multiple lapses', () => {
    let c = card({ state: 'review', reps: 5, interval: 20, easeFactor: 2.5, lapses: 0 });

    // 1st lapse
    c = schedule(c, 1, NOW);
    expect(c.state).toBe('learning');
    expect(c.relearning).toBe(true);
    expect(c.reps).toBe(0);
    expect(c.interval).toBe(1);
    expect(c.lapses).toBe(1);
    expect(c.easeFactor).toBe(2.3);

    // Graduate from relearning back to review
    c = schedule(c, 3, NOW);
    expect(c.state).toBe('review');
    expect(c.relearning).toBe(false);
    expect(c.reps).toBe(1);

    // 2nd lapse
    c = schedule(c, 1, NOW);
    expect(c.lapses).toBe(2);
    expect(c.reps).toBe(0);
    expect(c.easeFactor).toBe(2.1);
  });

  it('ease floor: never drops below MIN_EASE (1.30) regardless of repeated lapses or Hard ratings', () => {
    // Repeated Hard ratings
    let c = card({ state: 'review', reps: 3, interval: 10, easeFactor: 1.4 });
    c = schedule(c, 2, NOW); // 1.40 - 0.14 = 1.26 -> floored to 1.30
    expect(c.easeFactor).toBe(1.3);

    c = schedule(c, 2, NOW); // remains 1.30
    expect(c.easeFactor).toBe(1.3);

    // Lapse from 1.35
    let cLapse = card({ state: 'review', reps: 3, interval: 10, easeFactor: 1.35 });
    cLapse = schedule(cLapse, 1, NOW); // 1.35 - 0.20 = 1.15 -> floored to 1.30
    expect(cLapse.easeFactor).toBe(1.3);

    // Further lapse while already at 1.30
    cLapse = schedule(cLapse, 1, NOW);
    expect(cLapse.easeFactor).toBe(1.3);

    // sm2Ease utility directly
    expect(sm2Ease(1.3, 2)).toBe(1.3);
    expect(sm2Ease(1.0, 1)).toBe(1.3);
  });

  it('interval rounding: all intervals are whole integers and never exceed MAX_INTERVAL', () => {
    // Odd intervals and ease factors that produce non-integer products
    const testCases: Array<{ reps: number; interval: number; easeFactor: number }> = [
      { reps: 3, interval: 3, easeFactor: 2.36 }, // 3 * 2.36 = 7.08 -> 7
      { reps: 4, interval: 7, easeFactor: 2.15 }, // 7 * 2.15 = 15.05 -> 15
      { reps: 5, interval: 11, easeFactor: 1.7 },  // 11 * 1.7 = 18.7 -> 19
      { reps: 6, interval: 13, easeFactor: 1.3 },  // 13 * 1.3 = 16.9 -> 17
    ];

    for (const tc of testCases) {
      const ivls = reviewIntervals(tc);
      expect(Number.isInteger(ivls.hard)).toBe(true);
      expect(Number.isInteger(ivls.good)).toBe(true);
      expect(Number.isInteger(ivls.easy)).toBe(true);
      expect(ivls.hard).toBeGreaterThanOrEqual(1);
      expect(ivls.good).toBeGreaterThan(ivls.hard);
      expect(ivls.easy).toBeGreaterThan(ivls.good);

      const scheduledCard = schedule(card({ state: 'review', ...tc }), 3, NOW);
      expect(Number.isInteger(scheduledCard.interval)).toBe(true);
    }

    // Interval capping at MAX_INTERVAL (36,500)
    const giantCard = card({ state: 'review', reps: 20, interval: 35000, easeFactor: 2.5 });
    const scheduledGiant = schedule(giantCard, 4, NOW);
    expect(scheduledGiant.interval).toBe(36500);

    const giantIvls = reviewIntervals({ reps: 20, interval: 35000, easeFactor: 2.5 });
    expect(giantIvls.hard).toBeLessThanOrEqual(36500);
    expect(giantIvls.good).toBeLessThanOrEqual(36500);
    expect(giantIvls.easy).toBeLessThanOrEqual(36500);
  });

  it('same-day relearning: again stays in relearning, good graduates back to review', () => {
    const reviewCard = card({ state: 'review', reps: 4, interval: 30, easeFactor: 2.5 });

    // Review card lapses -> enters relearning step (10 min)
    const lapsed = schedule(reviewCard, 1, NOW);
    expect(lapsed.state).toBe('learning');
    expect(lapsed.relearning).toBe(true);
    expect(lapsed.reps).toBe(0);
    expect(lapsed.dueAt).toBe(NOW + 10 * 60_000);

    // In relearning: user fails again -> stays in learning with 1m delay
    const lapsedAgain = schedule(lapsed, 1, NOW);
    expect(lapsedAgain.state).toBe('learning');
    expect(lapsedAgain.relearning).toBe(true);
    expect(lapsedAgain.dueAt).toBe(NOW + 60_000);
    // Intraday relearning failure must NOT penalize ease again or increment lapse count
    expect(lapsedAgain.lapses).toBe(1);
    expect(lapsedAgain.easeFactor).toBe(2.3);

    // In relearning: user marks Hard -> stays in learning with 5m delay
    const lapsedHard = schedule(lapsed, 2, NOW);
    expect(lapsedHard.state).toBe('learning');
    expect(lapsedHard.relearning).toBe(true);
    expect(lapsedHard.dueAt).toBe(NOW + 5 * 60_000);
    expect(lapsedHard.lapses).toBe(1);
    expect(lapsedHard.easeFactor).toBe(2.3);

    // In relearning: user marks Good -> graduates to 1-day review
    const relearnedGood = schedule(lapsed, 3, NOW);
    expect(relearnedGood.state).toBe('review');
    expect(relearnedGood.relearning).toBe(false);
    expect(relearnedGood.interval).toBe(1);
    expect(relearnedGood.reps).toBe(1);
    expect(relearnedGood.dueDate).toBe(addDays(TODAY, 1));
    expect(relearnedGood.dueAt).toBeUndefined();

    // In relearning: user marks Easy -> graduates to 4-day review
    const relearnedEasy = schedule(lapsed, 4, NOW);
    expect(relearnedEasy.state).toBe('review');
    expect(relearnedEasy.relearning).toBe(false);
    expect(relearnedEasy.interval).toBe(4);
    expect(relearnedEasy.dueDate).toBe(addDays(TODAY, 4));
    expect(relearnedEasy.dueAt).toBeUndefined();
  });

  it('caps review history at 60 entries to prevent memory leaks', () => {
    let c = card({ state: 'review', reps: 1, interval: 1 });
    for (let i = 0; i < 75; i++) {
      c = schedule(c, 3, NOW + i * 86_400_000);
    }
    expect(c.history?.length).toBe(60);
  });

  it('queue prioritises due relearning card ahead of new cards', () => {
    const dueRelearning = card({
      id: 'relearn-1',
      state: 'learning',
      relearning: true,
      dueAt: NOW - 1000,
    });
    const newCard = card({ id: 'new-1', state: 'new' });

    const q = deck([newCard, dueRelearning]);
    expect(pickNext(q, NOW)?.id).toBe('relearn-1');
  });
});

