import { describe, it, expect } from 'vitest';
import { getReviewsPerDay, getWeeklyRetentionSeries, hasMeaningfulActivityData, calculatePerDeckRetention, calculateForecastAccuracy } from './history';
import type { ReviewLogEntry, SRSCard } from '../../types';

describe('Study History & Heatmap Aggregations (history.ts)', () => {
  describe('getReviewsPerDay for Heatmap', () => {
    it('aggregates daily reviews for the last N weeks', () => {
      // Reference now: Monday 2026-10-12 at 12:00
      const now = new Date(2026, 9, 12, 12, 0).getTime();
      const weeks = 2; // 14 days

      const entries: ReviewLogEntry[] = [
        // Two reviews on today (2026-10-12)
        { t: new Date(2026, 9, 12, 10, 0).getTime(), r: 3, ivl: 1, ef: 2.5, s: 'review' },
        { t: new Date(2026, 9, 12, 11, 0).getTime(), r: 4, ivl: 3, ef: 2.6, s: 'review' },
        // One review on yesterday (2026-10-11)
        { t: new Date(2026, 9, 11, 14, 0).getTime(), r: 2, ivl: 1, ef: 2.5, s: 'learning' },
      ];

      const daily = getReviewsPerDay(entries, weeks, now, 4);

      expect(daily).toHaveLength(14);
      // Last item should be today (2026-10-12) with count 2
      const todayItem = daily[daily.length - 1];
      expect(todayItem.date).toBe('2026-10-12');
      expect(todayItem.count).toBe(2);

      // Second to last item should be yesterday (2026-10-11) with count 1
      const yesterdayItem = daily[daily.length - 2];
      expect(yesterdayItem.date).toBe('2026-10-11');
      expect(yesterdayItem.count).toBe(1);

      // Remaining days have count 0
      expect(daily[0].count).toBe(0);
    });

    it('correctly attributes a 1am review to the PREVIOUS study day (using 4am cutoff)', () => {
      // Tuesday 2026-10-13 at 10:00 AM
      const now = new Date(2026, 9, 13, 10, 0).getTime();

      // Review occurred on Tuesday 2026-10-13 at 01:30 AM (before 4am cutoff)
      const lateNightReview: ReviewLogEntry = {
        t: new Date(2026, 9, 13, 1, 30).getTime(),
        r: 3,
        ivl: 1,
        ef: 2.5,
        s: 'review',
      };

      const daily = getReviewsPerDay([lateNightReview], 1, now, 4);

      // Should count towards Monday 2026-10-12, NOT Tuesday 2026-10-13
      const oct12 = daily.find((d) => d.date === '2026-10-12');
      const oct13 = daily.find((d) => d.date === '2026-10-13');

      expect(oct12).toBeDefined();
      expect(oct12?.count).toBe(1);

      expect(oct13).toBeDefined();
      expect(oct13?.count).toBe(0);
    });

    it('attributes a 5am review to the CURRENT calendar day (after 4am cutoff)', () => {
      const now = new Date(2026, 9, 13, 10, 0).getTime();

      const earlyMorningReview: ReviewLogEntry = {
        t: new Date(2026, 9, 13, 5, 0).getTime(),
        r: 3,
        ivl: 1,
        ef: 2.5,
        s: 'review',
      };

      const daily = getReviewsPerDay([earlyMorningReview], 1, now, 4);

      const oct13 = daily.find((d) => d.date === '2026-10-13');
      expect(oct13?.count).toBe(1);
    });

    it('handles empty history gracefully (all 0 counts)', () => {
      const now = new Date(2026, 9, 12, 12, 0).getTime();
      const daily = getReviewsPerDay([], 1, now, 4);

      expect(daily).toHaveLength(7);
      expect(daily.every((d) => d.count === 0)).toBe(true);
    });

    it('handles a single review correctly', () => {
      const now = new Date(2026, 9, 12, 12, 0).getTime();
      const review: ReviewLogEntry = {
        t: new Date(2026, 9, 12, 11, 0).getTime(),
        r: 3,
        ivl: 1,
        ef: 2.5,
        s: 'review',
      };

      const daily = getReviewsPerDay([review], 1, now, 4);
      const totalReviews = daily.reduce((sum, d) => sum + d.count, 0);
      expect(totalReviews).toBe(1);
      expect(daily.find((d) => d.date === '2026-10-12')?.count).toBe(1);
    });

    it('handles a DST transition week without skipping or duplicating days', () => {
      // UK DST falls on Sunday 25 Oct 2026.
      // Reference now: Monday 26 Oct 2026 at 12:00.
      const now = new Date(2026, 9, 26, 12, 0).getTime();
      const daily = getReviewsPerDay([], 1, now, 4);

      expect(daily).toHaveLength(7);
      const dates = daily.map((d) => d.date);
      expect(dates).toEqual([
        '2026-10-20',
        '2026-10-21',
        '2026-10-22',
        '2026-10-23',
        '2026-10-24',
        '2026-10-25', // DST change day
        '2026-10-26',
      ]);
    });
  });

  describe('getWeeklyRetentionSeries', () => {
    it('calculates weekly retention percentage as Good (3) or Easy (4) share of reviews', () => {
      const now = new Date(2026, 9, 12, 12, 0).getTime(); // Monday Oct 12
      // Last 2 weeks: Week 0 (older 7 days), Week 1 (recent 7 days ending Oct 12)

      const entries: ReviewLogEntry[] = [
        // Week 1 (recent): 3 Good (r:3), 1 Easy (r:4), 1 Hard (r:2), 1 Again (r:1) -> 4 successful out of 6 = 66.7%
        { t: new Date(2026, 9, 12, 10, 0).getTime(), r: 3, ivl: 1, ef: 2.5, s: 'review' },
        { t: new Date(2026, 9, 12, 10, 5).getTime(), r: 3, ivl: 1, ef: 2.5, s: 'review' },
        { t: new Date(2026, 9, 11, 10, 0).getTime(), r: 4, ivl: 3, ef: 2.6, s: 'review' },
        { t: new Date(2026, 9, 10, 10, 0).getTime(), r: 2, ivl: 1, ef: 2.4, s: 'review' },
        { t: new Date(2026, 9, 9, 10, 0).getTime(), r: 1, ivl: 0, ef: 2.2, s: 'review' },
        { t: new Date(2026, 9, 8, 10, 0).getTime(), r: 3, ivl: 1, ef: 2.2, s: 'review' },

        // Week 0 (older): 2 Good (r:3), 0 failures -> 2 out of 2 = 100%
        { t: new Date(2026, 9, 3, 10, 0).getTime(), r: 3, ivl: 1, ef: 2.5, s: 'review' },
        { t: new Date(2026, 9, 2, 10, 0).getTime(), r: 3, ivl: 1, ef: 2.5, s: 'review' },
      ];

      const series = getWeeklyRetentionSeries(entries, 2, now, 4);

      expect(series).toHaveLength(2);

      // Week 0
      expect(series[0].totalReviews).toBe(2);
      expect(series[0].successfulReviews).toBe(2);
      expect(series[0].retentionPercentage).toBe(100);

      // Week 1
      expect(series[1].totalReviews).toBe(6);
      expect(series[1].successfulReviews).toBe(4);
      expect(series[1].retentionPercentage).toBe(66.7);
    });

    it('returns retentionPercentage: null when a week has 0 reviews', () => {
      const now = new Date(2026, 9, 12, 12, 0).getTime();
      const series = getWeeklyRetentionSeries([], 2, now, 4);

      expect(series).toHaveLength(2);
      expect(series[0].totalReviews).toBe(0);
      expect(series[0].retentionPercentage).toBeNull();
      expect(series[1].totalReviews).toBe(0);
      expect(series[1].retentionPercentage).toBeNull();
    });

    it('returns legitimate 0% retention when all reviews in a week were failures (Again or Hard)', () => {
      const now = new Date(2026, 9, 12, 12, 0).getTime();
      const entries: ReviewLogEntry[] = [
        { t: new Date(2026, 9, 12, 10, 0).getTime(), r: 1, ivl: 0, ef: 2.0, s: 'review' },
        { t: new Date(2026, 9, 11, 10, 0).getTime(), r: 2, ivl: 1, ef: 2.0, s: 'review' },
      ];

      const series = getWeeklyRetentionSeries(entries, 1, now, 4);

      expect(series[0].totalReviews).toBe(2);
      expect(series[0].successfulReviews).toBe(0);
      expect(series[0].retentionPercentage).toBe(0); // Legitimate zero, not null!
    });

    it('does NOT count Hard (rating 2) as a successful review in retention', () => {
      const now = new Date(2026, 9, 12, 12, 0).getTime();
      const entries: ReviewLogEntry[] = [
        { t: new Date(2026, 9, 12, 10, 0).getTime(), r: 2, ivl: 1, ef: 2.3, s: 'review' },
        { t: new Date(2026, 9, 11, 10, 0).getTime(), r: 2, ivl: 1, ef: 2.3, s: 'review' },
      ];

      const series = getWeeklyRetentionSeries(entries, 1, now, 4);
      expect(series[0].totalReviews).toBe(2);
      expect(series[0].successfulReviews).toBe(0); // rating 2 is not Good or Easy
      expect(series[0].retentionPercentage).toBe(0);
    });

    it('ignores reviews outside the requested N-week window', () => {
      const now = new Date(2026, 9, 12, 12, 0).getTime();
      // Review from 30 days ago (outside 1 week = 7 days window)
      const oldReview: ReviewLogEntry = {
        t: new Date(2026, 8, 12, 10, 0).getTime(),
        r: 4,
        ivl: 10,
        ef: 2.5,
        s: 'review',
      };

      const daily = getReviewsPerDay([oldReview], 1, now, 4);
      expect(daily.every((d) => d.count === 0)).toBe(true);

      const series = getWeeklyRetentionSeries([oldReview], 1, now, 4);
      expect(series[0].totalReviews).toBe(0);
      expect(series[0].retentionPercentage).toBeNull();
    });

    it('accepts an array of SRSCard objects directly', () => {
      const now = new Date(2026, 9, 12, 12, 0).getTime();
      const cards: Partial<SRSCard>[] = [
        {
          id: 'card-1',
          history: [
            { t: new Date(2026, 9, 12, 10, 0).getTime(), r: 3, ivl: 1, ef: 2.5, s: 'review' },
          ],
        },
        {
          id: 'card-2',
          history: [
            { t: new Date(2026, 9, 12, 11, 0).getTime(), r: 4, ivl: 3, ef: 2.6, s: 'review' },
          ],
        },
      ];

      const daily = getReviewsPerDay(cards as SRSCard[], 1, now, 4);
      expect(daily.find((d) => d.date === '2026-10-12')?.count).toBe(2);

      const retention = getWeeklyRetentionSeries(cards as SRSCard[], 1, now, 4);
      expect(retention[0].retentionPercentage).toBe(100);
    });
  });

  describe('hasMeaningfulActivityData (Item 19)', () => {
    it('returns false when there are 0 active study days or sparse activity (< 5 active days and < 25 reviews)', () => {
      expect(hasMeaningfulActivityData([])).toBe(false);
      expect(hasMeaningfulActivityData([{ date: '2026-10-10', count: 0 }])).toBe(false);
      expect(
        hasMeaningfulActivityData([
          { date: '2026-10-10', count: 5 },
          { date: '2026-10-11', count: 6 },
          { date: '2026-10-12', count: 4 },
          { date: '2026-10-13', count: 3 },
        ]),
      ).toBe(false);
    });

    it('returns true when there are >= 5 active study days even with small daily counts', () => {
      expect(
        hasMeaningfulActivityData([
          { date: '2026-10-08', count: 1 },
          { date: '2026-10-09', count: 1 },
          { date: '2026-10-10', count: 1 },
          { date: '2026-10-11', count: 1 },
          { date: '2026-10-12', count: 1 },
        ]),
      ).toBe(true);
    });

    it('returns true when total reviews >= 25 even across fewer than 5 active days', () => {
      expect(
        hasMeaningfulActivityData([
          { date: '2026-10-11', count: 15 },
          { date: '2026-10-12', count: 10 },
        ]),
      ).toBe(true);
    });

    it('supports Record<string, number> stats.days maps as input', () => {
      expect(hasMeaningfulActivityData({ '2026-10-12': 4 })).toBe(false);
      expect(hasMeaningfulActivityData({ '2026-10-11': 12, '2026-10-12': 14 })).toBe(true);
    });
  });
  describe('Item 20: calculatePerDeckRetention & calculateForecastAccuracy', () => {
    it('calculates per-deck retention percentage correctly', () => {
      const now = Date.now();
      const mockDecks: any[] = [
        {
          id: 'deck-1',
          name: 'Accounting Principles',
          cards: [
            {
              id: 'c1',
              history: [
                { t: now - 86400000, r: 3, ivl: 1, ef: 2.5, s: 'review' },
                { t: now - 43200000, r: 4, ivl: 3, ef: 2.6, s: 'review' },
              ],
            },
            {
              id: 'c2',
              history: [
                { t: now - 86400000, r: 1, ivl: 1, ef: 2.3, s: 'learning' },
              ],
            },
          ],
        },
        {
          id: 'deck-2',
          name: 'Taxation Law',
          cards: [{ id: 'c3', history: [] }],
        },
      ];

      const ret = calculatePerDeckRetention(mockDecks, 30, now);
      expect(ret).toHaveLength(2);
      expect(ret[0].deckId).toBe('deck-1');
      expect(ret[0].totalReviews).toBe(3);
      expect(ret[0].successfulReviews).toBe(2);
      expect(ret[0].retentionPercentage).toBe(67);
      expect(ret[1].deckId).toBe('deck-2');
      expect(ret[1].retentionPercentage).toBeNull();
    });

    it('computes forecast accuracy against actual review outcomes', () => {
      const now = Date.now();
      const mockDecks: any[] = [
        {
          id: 'deck-1',
          cards: [
            {
              id: 'c1',
              history: [
                { t: now - 86400000 * 5, r: 3, ivl: 4, ef: 2.5, s: 'review' },
                { t: now - 86400000 * 1, r: 3, ivl: 10, ef: 2.5, s: 'review' },
              ],
            },
          ],
        },
      ];

      const fa = calculateForecastAccuracy(mockDecks);
      expect(fa.totalAnalyzed).toBe(1);
      expect(fa.overallActual).toBe(100);
      expect(fa.overallPredicted).toBeGreaterThan(0);
      expect(fa.buckets.length).toBe(3);
    });
  });
});


