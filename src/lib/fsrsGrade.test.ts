import { describe, expect, it } from 'vitest';
import type { SRSCard } from '../types';
import { clampGrade, isWholeGrade, nearestRating, scheduleFsrs, scheduleFsrsGrade } from './fsrs';
import { previewGradeLabel, scheduleGrade } from './sm2';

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
  it('clamps and rounds grades to one decimal in [1, 4]', () => {
    expect(clampGrade(0)).toBe(1);
    expect(clampGrade(9)).toBe(4);
    expect(clampGrade(2.66)).toBe(2.7);
    expect(isWholeGrade(3.02)).toBe(true);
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
});
