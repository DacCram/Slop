import { beforeEach, describe, expect, it } from 'vitest';
import type { SRSCard } from '../types';
import {
  DEFAULT_DESIRED_RETENTION,
  deriveFsrsStateFromSm2Card,
  fsrsDifficultyToSm2Ease,
  fsrsNextInterval,
  fsrsPreviewLabels,
  fsrsRetrievability,
  fsrsReviewIntervals,
  getDeckDesiredRetention,
  getDeckScheduler,
  scheduleFsrs,
  setDeckDesiredRetention,
  setDeckScheduler,
  sm2EaseToFsrsDifficulty,
} from './fsrs';
import { previewLabels, reviewIntervals, schedule } from './sm2';
import { setRepository } from './repo';
import { createMemoryRepository } from './repo/memoryRepository';

const NOW = new Date(2026, 3, 15, 12, 0, 0).getTime();

function makeCard(overrides: Partial<SRSCard> = {}): SRSCard {
  return {
    id: 'c1',
    front: 'What is deferred revenue?',
    back: 'A liability for cash received before goods or services are delivered.',
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-04-15',
    state: 'new',
    lapses: 0,
    history: [],
    ...overrides,
  };
}

describe('FSRS Engine & SM-2 Bridge (src/lib/fsrs.ts)', () => {
  beforeEach(() => {
    setRepository(createMemoryRepository());
    setDeckScheduler('deck-fsrs-test', 'sm2');
    setDeckDesiredRetention('deck-fsrs-test', DEFAULT_DESIRED_RETENTION);
  });

  describe('Core FSRS Mathematical Model', () => {
    it('computes power-law retrievability R(t, S) = (1 + (19/81)*(t/S))^-0.5', () => {
      // At t = 0, R = 1.0
      expect(fsrsRetrievability(0, 10)).toBeCloseTo(1.0, 5);
      // At t = S, R(S, S) = (1 + 19/81)^-0.5 = (100/81)^-0.5 = 9/10 = 0.9
      expect(fsrsRetrievability(10, 10)).toBeCloseTo(0.9, 5);
      expect(fsrsRetrievability(30, 30)).toBeCloseTo(0.9, 5);
      // Longer elapsed time reduces retrievability monotonically
      expect(fsrsRetrievability(20, 10)).toBeLessThan(0.9);
      expect(fsrsRetrievability(5, 10)).toBeGreaterThan(0.9);
    });

    it('scales next interval inversely with desired retention r in [0.75, 0.97]', () => {
      const stability = 20;
      const ivl85 = fsrsNextInterval(stability, 0.85);
      const ivl90 = fsrsNextInterval(stability, 0.90);
      const ivl95 = fsrsNextInterval(stability, 0.95);

      // At r = 0.90, I(S, 0.9) == S
      expect(ivl90).toBe(20);
      // Lower retention allows longer intervals; higher retention schedules sooner
      expect(ivl85).toBeGreaterThan(ivl90);
      expect(ivl95).toBeLessThan(ivl90);
    });

    it('maps SM-2 easeFactor <-> FSRS difficulty D in [1, 10] cleanly', () => {
      const dDefault = sm2EaseToFsrsDifficulty(2.5);
      expect(dDefault).toBeCloseTo(6.8, 2);
      expect(fsrsDifficultyToSm2Ease(dDefault)).toBeCloseTo(2.5, 2);

      // Minimum ease (1.3) maps to maximum difficulty (10)
      expect(sm2EaseToFsrsDifficulty(1.3)).toBe(10);
      // High ease clamps to >= 1
      expect(sm2EaseToFsrsDifficulty(5.0)).toBe(1);
    });
  });

  describe('SM-2 <-> FSRS Bridge (deriveFsrsStateFromSm2Card)', () => {
    it('bridges an existing SM-2 review card without history from (interval, easeFactor, reps, lapses)', () => {
      const sm2Card = makeCard({
        state: 'review',
        reps: 4,
        interval: 18,
        easeFactor: 2.3,
        lapses: 1,
        history: [],
      });

      const bridged = deriveFsrsStateFromSm2Card(sm2Card);
      expect(bridged.bridgedFromSm2).toBe(true);
      expect(bridged.stability).toBeGreaterThanOrEqual(18);
      expect(bridged.difficulty).toBeGreaterThanOrEqual(1);
      expect(bridged.difficulty).toBeLessThanOrEqual(10);
      // Lower ease factor than 2.5 produces higher difficulty than 6.8
      expect(bridged.difficulty).toBeGreaterThan(sm2EaseToFsrsDifficulty(2.5));
    });

    it('replays review history when history entries exist on the card', () => {
      let c = makeCard();
      // Simulate 3 SM-2 reviews across days
      c = schedule(c, 3, NOW); // Good -> 1d
      c = schedule(c, 3, NOW + 1 * 86_400_000); // Good -> 6d
      c = schedule(c, 4, NOW + 7 * 86_400_000); // Easy

      const bridged = deriveFsrsStateFromSm2Card(c);
      expect(bridged.bridgedFromSm2).toBe(true);
      expect(bridged.stability).toBeGreaterThan(6);
      expect(bridged.difficulty).toBeGreaterThanOrEqual(1);
      expect(bridged.difficulty).toBeLessThanOrEqual(10);
    });

    it('seeds from pre-history SM-2 progression when history starts mid-review', () => {
      const midCard = makeCard({
        state: 'review',
        reps: 8,
        interval: 45,
        easeFactor: 2.1,
        lapses: 2,
        history: [
          { t: NOW - 45 * 86_400_000, r: 3, ivl: 45, ef: 2.1, s: 'review' },
        ],
      });

      const bridged = deriveFsrsStateFromSm2Card(midCard);
      expect(bridged.bridgedFromSm2).toBe(true);
      expect(bridged.stability).toBeGreaterThanOrEqual(30);
      expect(bridged.difficulty).toBeGreaterThan(6.8);
    });

    it('preserves lossless switching from SM-2 -> FSRS -> SM-2 on SRSCard without schema breakage', () => {
      // Start with an SM-2 card
      let card = makeCard();
      card = schedule(card, 3, NOW); // SM-2 Good (1d)
      card = schedule(card, 3, NOW + 86_400_000); // SM-2 Good (6d)
      expect(card.state).toBe('review');
      expect(card.interval).toBe(6);

      // Switch to FSRS for next review
      const fsrsUpdated = scheduleFsrs(card, 3, NOW + 7 * 86_400_000, DEFAULT_DESIRED_RETENTION);
      expect(fsrsUpdated.state).toBe('review');
      expect(fsrsUpdated.interval).toBeGreaterThan(6);
      expect(fsrsUpdated.reps).toBe(card.reps + 1);
      expect(fsrsUpdated.easeFactor).toBeGreaterThanOrEqual(1.3);
      expect(fsrsUpdated.history).toHaveLength(3);

      // Switch back to SM-2 for subsequent review
      const sm2Again = schedule(fsrsUpdated, 3, NOW + (7 + fsrsUpdated.interval) * 86_400_000);
      expect(sm2Again.state).toBe('review');
      expect(sm2Again.interval).toBeGreaterThan(fsrsUpdated.interval);
      expect(sm2Again.reps).toBe(fsrsUpdated.reps + 1);
      expect(sm2Again.history).toHaveLength(4);
    });
  });

  describe('FSRS Scheduling & Interval Previews', () => {
    it('handles new cards through reference learning steps and graduates on Easy or subsequent Good', () => {
      const fresh = makeCard();
      const again = scheduleFsrs(fresh, 1, NOW);
      const hard = scheduleFsrs(fresh, 2, NOW);
      const good = scheduleFsrs(fresh, 3, NOW);
      const easy = scheduleFsrs(fresh, 4, NOW);

      expect(again.state).toBe('learning');
      expect(hard.state).toBe('learning');
      expect(good.state).toBe('learning');
      expect(easy.state).toBe('review');
      expect(easy.interval).toBeGreaterThanOrEqual(1);

      // Subsequent review of learning card graduates it
      const graduated = scheduleFsrs(good, 3, NOW + 10 * 60_000);
      expect(graduated.state).toBe('review');
      expect(graduated.interval).toBeGreaterThanOrEqual(1);
    });

    it('enforces strict monotonicity (1 <= hard < good < easy) for review intervals', () => {
      const reviewCard = makeCard({
        state: 'review',
        reps: 3,
        interval: 10,
        easeFactor: 2.5,
        lastReviewed: NOW - 10 * 86_400_000,
      });

      for (const retention of [0.85, 0.90, 0.95]) {
        const ivls = fsrsReviewIntervals(reviewCard, retention, NOW);
        expect(ivls.hard).toBeGreaterThanOrEqual(1);
        expect(ivls.good).toBeGreaterThan(ivls.hard);
        expect(ivls.easy).toBeGreaterThan(ivls.good);
      }
    });

    it('handles lapse (Again) on review card by entering relearning and reducing stability', () => {
      const reviewCard = makeCard({
        state: 'review',
        reps: 5,
        interval: 25,
        easeFactor: 2.5,
        lapses: 0,
        lastReviewed: NOW - 25 * 86_400_000,
      });

      const lapsed = scheduleFsrs(reviewCard, 1, NOW);
      expect(lapsed.state).toBe('learning');
      expect(lapsed.relearning).toBe(true);
      expect(lapsed.lapses).toBe(1);
      expect(lapsed.fsrs?.stability).toBeLessThan(25);
      // SM-2 ease factor is preserved separately
      expect(lapsed.easeFactor).toBe(reviewCard.easeFactor);
    });

    it('dispatches schedule, previewLabels, and reviewIntervals by deck scheduler setting', () => {
      const deckId = 'deck-fsrs-test';
      expect(getDeckScheduler(deckId)).toBe('sm2');
      expect(getDeckDesiredRetention(deckId)).toBe(0.9);

      setDeckScheduler(deckId, 'fsrs');
      setDeckDesiredRetention(deckId, 0.85);

      expect(getDeckScheduler(deckId)).toBe('fsrs');
      expect(getDeckDesiredRetention(deckId)).toBe(0.85);

      const reviewCard = makeCard({
        state: 'review',
        reps: 2,
        interval: 6,
        easeFactor: 2.5,
        lastReviewed: NOW - 6 * 86_400_000,
      });

      const sm2Labels = previewLabels(reviewCard, NOW);
      const fsrsLabels = previewLabels(reviewCard, NOW, { deckId });
      expect(fsrsLabels).toEqual(fsrsPreviewLabels(reviewCard, NOW, 0.85));
      expect(fsrsLabels[3]).not.toBe(sm2Labels[3]);

      const scheduledViaDispatcher = schedule(reviewCard, 3, NOW, { deckId });
      const scheduledDirect = scheduleFsrs(reviewCard, 3, NOW, 0.85);
      expect(scheduledViaDispatcher.interval).toBe(scheduledDirect.interval);

      const dispatchedIvls = reviewIntervals(reviewCard, { deckId, now: NOW });
      expect(dispatchedIvls).toEqual(fsrsReviewIntervals(reviewCard, 0.85, NOW));
    });
  });
});
