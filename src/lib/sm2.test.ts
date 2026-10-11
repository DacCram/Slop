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
