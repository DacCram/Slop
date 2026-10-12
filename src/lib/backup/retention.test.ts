import { describe, it, expect } from 'vitest';
import { evaluateRetention, type SnapshotMeta } from './retention';

describe('Retention Policy (retention.ts)', () => {
  describe('Boundary Counts: Exactly 20 and 21 Snapshots', () => {
    it('retains all 20 snapshots when exactly 20 exist (default keepLastN = 20)', () => {
      // 20 snapshots created 1 minute apart today
      const baseTime = new Date('2026-10-12T12:00:00Z').getTime();
      const snapshots: SnapshotMeta[] = Array.from({ length: 20 }, (_, i) => ({
        id: `snap-${i + 1}`,
        createdAt: baseTime + i * 60_000,
      }));

      const plan = evaluateRetention(snapshots);

      expect(plan.keep).toHaveLength(20);
      expect(plan.delete).toHaveLength(0);
      expect(plan.deleteIds).toEqual([]);
    });

    it('keeps 20 and deletes 1 when exactly 21 snapshots exist on the same day', () => {
      // 21 snapshots created 1 minute apart today
      const baseTime = new Date('2026-10-12T12:00:00Z').getTime();
      const snapshots: SnapshotMeta[] = Array.from({ length: 21 }, (_, i) => ({
        id: `snap-${i + 1}`,
        createdAt: baseTime + i * 60_000,
      }));

      const plan = evaluateRetention(snapshots);

      expect(plan.keep).toHaveLength(20);
      expect(plan.delete).toHaveLength(1);
      // The oldest snapshot (snap-1) should be deleted
      expect(plan.deleteIds).toEqual(['snap-1']);
      // Newest (snap-21) is kept
      expect(plan.keepIds).toContain('snap-21');
    });
  });

  describe('Day & Week Boundaries with 4am Cutoff', () => {
    it('applies the 4am study day rollover so a 1am snapshot belongs to the previous day', () => {
      // Reference: 2026-10-13 12:00
      const now = new Date('2026-10-13T12:00:00').getTime();

      // Three snapshots:
      // snap-1: 2026-10-12 15:00 (Day Oct 12)
      // snap-2: 2026-10-13 01:00 (1am -> belongs to study day Oct 12 under 4am cutoff)
      // snap-3: 2026-10-13 05:00 (5am -> belongs to study day Oct 13)
      const snapshots: SnapshotMeta[] = [
        { id: 'snap-1', createdAt: new Date('2026-10-12T15:00:00').getTime() },
        { id: 'snap-2', createdAt: new Date('2026-10-13T01:00:00').getTime() },
        { id: 'snap-3', createdAt: new Date('2026-10-13T05:00:00').getTime() },
      ];

      // Policy: keepLastN = 1 (only newest), keepDaysD = 14 (one per day)
      const plan = evaluateRetention(snapshots, {
        keepLastN: 1,
        keepDaysD: 14,
        now,
        cutoffHour: 4,
      });

      // snap-3 is kept (newest + day Oct 13 representative)
      // For study day Oct 12: between snap-1 and snap-2, snap-2 is newer for day Oct 12
      // snap-2 is kept as the daily representative for Oct 12
      // snap-1 is deleted
      expect(plan.keepIds).toContain('snap-3');
      expect(plan.keepIds).toContain('snap-2');
      expect(plan.deleteIds).toEqual(['snap-1']);
    });

    it('keeps one per week for the last W weeks beyond the daily window', () => {
      const now = new Date('2026-10-12T12:00:00').getTime();
      const DAY_MS = 86_400_000;

      // Create 2 snapshots per week for weeks 3, 4, 5 ago (beyond 14 days)
      const snapshots: SnapshotMeta[] = [
        // Today
        { id: 'snap-now', createdAt: now },
        // Week 3 ago (around day -21)
        { id: 'snap-w3-old', createdAt: now - 22 * DAY_MS },
        { id: 'snap-w3-new', createdAt: now - 21 * DAY_MS },
        // Week 4 ago (around day -28)
        { id: 'snap-w4-old', createdAt: now - 29 * DAY_MS },
        { id: 'snap-w4-new', createdAt: now - 28 * DAY_MS },
      ];

      const plan = evaluateRetention(snapshots, {
        keepLastN: 1, // only keep snap-now via N
        keepDaysD: 2, // daily window covers only recent 2 days
        keepWeeksW: 6, // weekly window covers weeks 3 and 4
        now,
        cutoffHour: 4,
      });

      expect(plan.keepIds).toContain('snap-now');
      // For week 3: keep newer (snap-w3-new), delete older (snap-w3-old)
      expect(plan.keepIds).toContain('snap-w3-new');
      expect(plan.deleteIds).toContain('snap-w3-old');
      // For week 4: keep newer (snap-w4-new), delete older (snap-w4-old)
      expect(plan.keepIds).toContain('snap-w4-new');
      expect(plan.deleteIds).toContain('snap-w4-old');
    });
  });

  describe('DST Days', () => {
    it('handles UK Autumn DST transition day (25 Oct 2026) accurately', () => {
      // 24 Oct, 25 Oct (DST change), 26 Oct
      const snapshots: SnapshotMeta[] = [
        { id: 'snap-oct24', createdAt: new Date('2026-10-24T12:00:00').getTime() },
        { id: 'snap-oct25-1', createdAt: new Date('2026-10-25T10:00:00').getTime() },
        { id: 'snap-oct25-2', createdAt: new Date('2026-10-25T20:00:00').getTime() },
        { id: 'snap-oct26', createdAt: new Date('2026-10-26T12:00:00').getTime() },
      ];

      const plan = evaluateRetention(snapshots, {
        keepLastN: 1, // keeps snap-oct26
        keepDaysD: 7, // one per day
        now: new Date('2026-10-26T12:00:00').getTime(),
        cutoffHour: 4,
      });

      // Oct 24: snap-oct24 kept
      expect(plan.keepIds).toContain('snap-oct24');
      // Oct 25: snap-oct25-2 kept (newer on that day), snap-oct25-1 deleted
      expect(plan.keepIds).toContain('snap-oct25-2');
      expect(plan.deleteIds).toContain('snap-oct25-1');
      // Oct 26: snap-oct26 kept
      expect(plan.keepIds).toContain('snap-oct26');
    });
  });

  describe('Edge Cases: Empty, Single, and Identical Timestamps', () => {
    it('returns empty lists for an empty snapshot array', () => {
      const plan = evaluateRetention([]);
      expect(plan.keep).toEqual([]);
      expect(plan.delete).toEqual([]);
      expect(plan.keepIds).toEqual([]);
      expect(plan.deleteIds).toEqual([]);
    });

    it('always keeps the only snapshot when array has length 1', () => {
      const single: SnapshotMeta = { id: 'only-one', createdAt: 1700000000000 };
      const plan = evaluateRetention([single], { keepLastN: 0, keepDaysD: 0, keepWeeksW: 0 });

      expect(plan.keep).toEqual([single]);
      expect(plan.delete).toEqual([]);
    });

    it('never deletes the newest snapshot even under zero retention policy', () => {
      const snapshots: SnapshotMeta[] = [
        { id: 'snap-old', createdAt: 1000 },
        { id: 'snap-new', createdAt: 2000 },
      ];

      const plan = evaluateRetention(snapshots, {
        keepLastN: 0,
        keepDaysD: 0,
        keepWeeksW: 0,
      });

      expect(plan.keepIds).toContain('snap-new');
      expect(plan.deleteIds).toContain('snap-old');
    });

    it('handles snapshots with identical timestamps without crashing or duplicating', () => {
      const sameTime = 1700000000000;
      const snapshots: SnapshotMeta[] = [
        { id: 'snap-a', createdAt: sameTime },
        { id: 'snap-b', createdAt: sameTime },
        { id: 'snap-c', createdAt: sameTime },
      ];

      const plan = evaluateRetention(snapshots, {
        keepLastN: 2,
        keepDaysD: 0,
        keepWeeksW: 0,
      });

      expect(plan.keep).toHaveLength(2);
      expect(plan.delete).toHaveLength(1);
      // All ids accounted for exactly once
      const totalIds = [...plan.keepIds, ...plan.deleteIds].sort();
      expect(totalIds).toEqual(['snap-a', 'snap-b', 'snap-c']);
    });

    it('correctly handles scrambled/unordered input arrays', () => {
      // 5 snapshots out of order
      const snapshots: SnapshotMeta[] = [
        { id: 'snap-3', createdAt: 3000 },
        { id: 'snap-1', createdAt: 1000 },
        { id: 'snap-5', createdAt: 5000 },
        { id: 'snap-2', createdAt: 2000 },
        { id: 'snap-4', createdAt: 4000 },
      ];

      const plan = evaluateRetention(snapshots, {
        keepLastN: 2,
        keepDaysD: 0,
        keepWeeksW: 0,
      });

      // Newest 2 are snap-5 and snap-4
      expect(plan.keepIds).toContain('snap-5');
      expect(plan.keepIds).toContain('snap-4');
      expect(plan.deleteIds).toEqual(expect.arrayContaining(['snap-1', 'snap-2', 'snap-3']));
      expect(plan.deleteIds).toHaveLength(3);
    });
  });
});
