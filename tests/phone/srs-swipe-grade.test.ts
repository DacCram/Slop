import { describe, it, expect } from 'vitest';
import { resolveSwipeRating, SRS_SWIPE_THRESHOLD_PX } from '../../src/lib/srsSwipe';

describe('SRS Touch Study: Swipe to Grade Spec', () => {
  it('enforces minimum swipe threshold (80px)', () => {
    expect(SRS_SWIPE_THRESHOLD_PX).toBe(80);

    // Below threshold -> returns null (springs back, no accidental grading)
    expect(resolveSwipeRating(-79, 0)).toBeNull();
    expect(resolveSwipeRating(79, 0)).toBeNull();
    expect(resolveSwipeRating(0, -79)).toBeNull();
    expect(resolveSwipeRating(0, 79)).toBeNull();
    expect(resolveSwipeRating(0, 0)).toBeNull();
  });

  it('maps horizontal swipes: Left -> Again (1), Right -> Good (3)', () => {
    // Left swipe past threshold: Again (1)
    expect(resolveSwipeRating(-81, 0)).toBe(1);
    expect(resolveSwipeRating(-150, 20)).toBe(1);

    // Right swipe past threshold: Good (3)
    expect(resolveSwipeRating(81, 0)).toBe(3);
    expect(resolveSwipeRating(120, -10)).toBe(3);
  });

  it('maps vertical swipes: Up -> Easy (4), Down -> Hard (2)', () => {
    // Upward swipe past threshold: Easy (4)
    expect(resolveSwipeRating(0, -81)).toBe(4);
    expect(resolveSwipeRating(15, -120)).toBe(4);

    // Downward swipe past threshold: Hard (2)
    expect(resolveSwipeRating(0, 81)).toBe(2);
    expect(resolveSwipeRating(-20, 100)).toBe(2);
  });

  it('disambiguates diagonal swipes favoring the dominant axis', () => {
    // Mostly left with minor vertical drift
    expect(resolveSwipeRating(-120, 40)).toBe(1);

    // Mostly up with minor horizontal drift
    expect(resolveSwipeRating(-30, -110)).toBe(4);

    // Mostly right with minor vertical drift
    expect(resolveSwipeRating(140, 50)).toBe(3);

    // Mostly down with minor horizontal drift
    expect(resolveSwipeRating(30, 95)).toBe(2);
  });
});
