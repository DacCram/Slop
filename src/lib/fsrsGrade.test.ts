import { describe, expect, it } from 'vitest';
import type { SRSCard } from '../types';
import { clampGrade, isWholeGrade, nearestRating, scheduleFsrs, scheduleFsrsGrade } from './fsrs';
import { isReviewDue, previewGradeDue, previewGradeLabel, reviewDueMoment, schedule, scheduleGrade } from './sm2';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 20, 12);

function reviewCard(): SRSCard {
  return {
    id: 'c1',
    front: 'Q',
    back: 'A',
    reps: 4,
    interval: 10,
    easeFactor: 2.5,
    dueDate: '2026-11-20',
    state: 'review',
    lastReviewed: NOW - 10 * DAY,
    fsrs: {
      stability: 10,
      difficulty: 5,
      state: 'Review',
      lapses: 0,
      reps: 4,
      lastReview: NOW - 10 * DAY,
      due: NOW,
      scheduledDays: 10,
      learningSteps: 0,
    },
    history: [],
  };
}

describe('fine-grained FSRS grading', () => {
  it('clamps and rounds grades to two decimals in [1, 4]', () => {
    expect(clampGrade(0)).toBe(1);
    expect(clampGrade(9)).toBe(4);
    expect(clampGrade(2.666)).toBe(2.67);
    expect(isWholeGrade(3.002)).toBe(true);
    expect(isWholeGrade(3.02)).toBe(false);
    expect(isWholeGrade(3.2)).toBe(false);
    expect(nearestRating(2.4)).toBe(2);
    expect(nearestRating(2.5)).toBe(3);
  });

  it('a whole grade is identical to the standard rating', () => {
    const card = reviewCard();
    expect(scheduleFsrsGrade(card, 3, NOW)).toEqual(scheduleFsrs(card, 3, NOW));
  });

  it('places 3.5 strictly between Good and Easy for interval and stability', () => {
    const card = reviewCard();
    const good = scheduleFsrs(card, 3, NOW);
    const easy = scheduleFsrs(card, 4, NOW);
    const mid = scheduleFsrsGrade(card, 3.5, NOW);

    expect(mid.interval).toBeGreaterThanOrEqual(good.interval);
    expect(mid.interval).toBeLessThanOrEqual(easy.interval);
    expect(mid.fsrs!.stability).toBeGreaterThan(good.fsrs!.stability);
    expect(mid.fsrs!.stability).toBeLessThan(easy.fsrs!.stability);
    expect(mid.state).toBe('review');
  });

  it('is monotonic: a higher grade never schedules a shorter interval', () => {
    const card = reviewCard();
    let prev = 0;
    for (let g = 2; g <= 4.001; g += 0.1) {
      const ivl = scheduleFsrsGrade(card, g, NOW).interval;
      expect(ivl).toBeGreaterThanOrEqual(prev);
      prev = ivl;
    }
  });

  it('logs the nearest whole rating plus the exact grade', () => {
    const next = scheduleFsrsGrade(reviewCard(), 2.7, NOW);
    const last = next.history![next.history!.length - 1];
    expect(last.r).toBe(3);
    expect(last.grade).toBe(2.7);
    expect(last.stability).toBe(next.fsrs!.stability);
  });

  it('a grade just above Again is still a lapse, but keeps more stability than a full Again', () => {
    const card = reviewCard();
    const again = scheduleFsrs(card, 1, NOW);
    const partial = scheduleFsrsGrade(card, 1.3, NOW);
    expect(partial.fsrs!.state).toBe(again.fsrs!.state);
    expect(partial.fsrs!.stability).toBeGreaterThan(again.fsrs!.stability);
  });

  it('SM-2 decks fall back to the nearest whole rating', () => {
    const card = { ...reviewCard(), fsrs: undefined };
    const viaGrade = scheduleGrade(card, 3.4, NOW, { scheduler: 'sm2' });
    const viaRating = scheduleGrade(card, 3, NOW, { scheduler: 'sm2' });
    expect(viaGrade.interval).toBe(viaRating.interval);
    expect(previewGradeLabel(card, 3.4, NOW, { scheduler: 'sm2' })).toBe(
      previewGradeLabel(card, 3, NOW, { scheduler: 'sm2' }),
    );
  });

  it('in-between grades get their own time, never the neighbour time', () => {
    const card = reviewCard();
    const good = scheduleFsrs(card, 3, NOW).fsrs!.due;
    const easy = scheduleFsrs(card, 4, NOW).fsrs!.due;
    for (const g of [3.1, 3.5, 3.9]) {
      const due = scheduleFsrsGrade(card, g, NOW).fsrs!.due;
      expect(due).toBeGreaterThan(good);
      expect(due).toBeLessThan(easy);
    }
  });

  it('sweeping the slider changes the time smoothly, with no multi-x jumps near a grade', () => {
    // Again (relearn, minutes) -> Hard (days) is the widest span on the scale; at 0.1 resolution
    // the preview jumped 1.6d -> 3d -> 6d within a few pixels of Hard.
    const card = reviewCard();
    const delay = (g: number) => {
      const c = scheduleFsrsGrade(card, g, NOW);
      return (c.dueAt ?? c.fsrs!.due) - NOW;
    };
    let prev = delay(1);
    for (let i = 101; i <= 400; i++) {
      const d = delay(i / 100);
      expect(d).toBeGreaterThanOrEqual(prev);
      expect(d / prev).toBeLessThan(1.12);
      prev = d;
    }
  });

  it('previewGradeDue matches the moment the card is actually scheduled for', () => {
    const card = reviewCard();
    for (const g of [1, 1.8, 2, 3.4, 4]) {
      const next = scheduleGrade(card, g, NOW, { scheduler: 'fsrs' });
      expect(previewGradeDue(card, g, NOW, { scheduler: 'fsrs' })).toBe(next.dueAt ?? next.fsrs!.due);
    }
  });

  it('blends learning-step times for new cards too', () => {
    const fresh: SRSCard = { id: 'n', front: 'Q', back: 'A', reps: 0, interval: 0, easeFactor: 2.5, dueDate: '2026-11-20', state: 'new', history: [] };
    const hard = scheduleFsrs(fresh, 2, NOW);
    const good = scheduleFsrs(fresh, 3, NOW);
    const mid = scheduleFsrsGrade(fresh, 2.5, NOW);
    const t = (c: SRSCard) => c.dueAt ?? c.fsrs!.due;
    expect(t(mid)).toBeGreaterThan(t(hard));
    expect(t(mid)).toBeLessThan(t(good));
  });
});

describe('24-hour review due moments', () => {
  it('a 1-day review is due 24h after the review, not at the next midnight', () => {
    const reviewedAt = new Date(2026, 10, 20, 21, 0).getTime();
    const card = { ...reviewCard(), fsrs: undefined };
    const next = schedule(card, 3, reviewedAt, { scheduler: 'sm2' });
    const moment = reviewDueMoment(next)!;
    expect(moment).toBe(reviewedAt + next.interval * DAY);
    const nextMorning = new Date(2026, 10, 20 + next.interval, 9, 0).getTime();
    expect(isReviewDue(next, next.dueDate, nextMorning)).toBe(false);
    expect(isReviewDue(next, next.dueDate, moment + 1)).toBe(true);
  });

  it('falls back to the calendar date when dueDate was moved by something other than a review', () => {
    const card = { ...reviewCard(), fsrs: undefined, lastReviewed: NOW - 3 * DAY, interval: 10, dueDate: '2026-11-19' };
    expect(reviewDueMoment(card)).toBeNull();
    expect(isReviewDue(card, '2026-11-20', NOW)).toBe(true);
  });
});
