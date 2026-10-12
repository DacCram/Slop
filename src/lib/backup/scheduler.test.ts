import { describe, it, expect } from 'vitest';
import { nextBackupDue, isBackupStale } from './scheduler';

describe('Backup Interval Scheduler (scheduler.ts)', () => {
  const HOUR_MS = 3_600_000;
  const DAY_MS = 86_400_000;

  describe('Hourly Mode', () => {
    it('schedules next backup 1 hour after the last backup', () => {
      const lastBackupAt = 10_000_000;
      const now = lastBackupAt + 1_800_000; // 30 minutes later

      const result = nextBackupDue(lastBackupAt, null, 'hourly', now);

      expect(result.dueAt).toBe(lastBackupAt + HOUR_MS);
      expect(result.isDue).toBe(false);
      expect(result.isStale).toBe(false);
      expect(result.delayMs).toBe(1_800_000);
    });

    it('marks backup as due when current time passes 1 hour', () => {
      const lastBackupAt = 10_000_000;
      const now = lastBackupAt + HOUR_MS + 60_000; // 1 hour and 1 minute later

      const result = nextBackupDue(lastBackupAt, null, 'hourly', now);

      expect(result.dueAt).toBe(lastBackupAt + HOUR_MS);
      expect(result.isDue).toBe(true);
      expect(result.isStale).toBe(false); // Not yet older than 2x (2 hours)
      expect(result.delayMs).toBe(0);
    });

    it('flags staleness when last backup is older than twice the interval (> 2 hours)', () => {
      const lastBackupAt = 10_000_000;
      const now = lastBackupAt + 2 * HOUR_MS + 1; // 2 hours + 1 ms

      const result = nextBackupDue(lastBackupAt, null, 'hourly', now);

      expect(result.isDue).toBe(true);
      expect(result.isStale).toBe(true);
    });

    it('does not flag staleness at exactly twice the interval boundary', () => {
      const lastBackupAt = 10_000_000;
      const now = lastBackupAt + 2 * HOUR_MS; // Exactly 2 hours

      const result = nextBackupDue(lastBackupAt, null, 'hourly', now);

      expect(result.isDue).toBe(true);
      expect(result.isStale).toBe(false);
    });
  });

  describe('Daily Mode', () => {
    it('schedules next backup 24 hours after the last backup', () => {
      const lastBackupAt = 100_000_000;
      const now = lastBackupAt + 12 * HOUR_MS; // 12 hours later

      const result = nextBackupDue(lastBackupAt, null, 'daily', now);

      expect(result.dueAt).toBe(lastBackupAt + DAY_MS);
      expect(result.isDue).toBe(false);
      expect(result.isStale).toBe(false);
    });

    it('marks daily backup as due after 24 hours and stale after 48 hours', () => {
      const lastBackupAt = 100_000_000;

      // At 25 hours: due, but not stale
      const res25h = nextBackupDue(lastBackupAt, null, 'daily', lastBackupAt + 25 * HOUR_MS);
      expect(res25h.isDue).toBe(true);
      expect(res25h.isStale).toBe(false);

      // At 49 hours: due and stale (> 2x daily interval)
      const res49h = nextBackupDue(lastBackupAt, null, 'daily', lastBackupAt + 49 * HOUR_MS);
      expect(res49h.isDue).toBe(true);
      expect(res49h.isStale).toBe(true);
    });
  });

  describe('After Changes Mode', () => {
    it('is not due when no changes have occurred since the last backup', () => {
      const lastBackupAt = 50_000_000;
      const lastChangeAt = 40_000_000; // change occurred before backup
      const now = 60_000_000;

      const result = nextBackupDue(lastBackupAt, lastChangeAt, 'after-changes', now);

      expect(result.dueAt).toBeNull();
      expect(result.isDue).toBe(false);
      expect(result.isStale).toBe(false);
      expect(result.delayMs).toBeNull();
    });

    it('is not due when lastChangeAt is null/undefined and backup already exists', () => {
      const lastBackupAt = 50_000_000;
      const now = 60_000_000;

      const result = nextBackupDue(lastBackupAt, null, 'after-changes', now);

      expect(result.isDue).toBe(false);
      expect(result.dueAt).toBeNull();
    });

    it('is immediately due when changes occur after the last backup', () => {
      const lastBackupAt = 50_000_000;
      const lastChangeAt = 55_000_000; // change occurred after backup
      const now = 55_001_000;

      const result = nextBackupDue(lastBackupAt, lastChangeAt, 'after-changes', now);

      expect(result.dueAt).toBe(lastChangeAt);
      expect(result.isDue).toBe(true);
    });

    it('supports custom debounce window in after-changes mode', () => {
      const lastBackupAt = 50_000_000;
      const lastChangeAt = 55_000_000;
      const debounceMs = 5_000; // 5 second quiet period

      // 2 seconds after change: pending debounce
      const resPending = nextBackupDue(lastBackupAt, lastChangeAt, { mode: 'after-changes', debounceMs }, 55_002_000);
      expect(resPending.dueAt).toBe(55_005_000);
      expect(resPending.isDue).toBe(false);
      expect(resPending.delayMs).toBe(3_000);

      // 6 seconds after change: due
      const resDue = nextBackupDue(lastBackupAt, lastChangeAt, { mode: 'after-changes', debounceMs }, 55_006_000);
      expect(resDue.isDue).toBe(true);
      expect(resDue.delayMs).toBe(0);
    });
  });

  describe('Initial State (Never Backed Up)', () => {
    it('marks backup as immediately due when lastBackupAt is null', () => {
      const now = 10_000_000;
      const result = nextBackupDue(null, 5_000_000, 'hourly', now);

      expect(result.isDue).toBe(true);
      expect(result.dueAt).toBe(now);
    });

    it('marks as stale when never backed up and changes occurred more than 2x interval ago', () => {
      const now = 10_000_000;
      const oldChangeAt = now - 3 * HOUR_MS; // 3 hours ago

      const result = nextBackupDue(null, oldChangeAt, 'hourly', now);

      expect(result.isDue).toBe(true);
      expect(result.isStale).toBe(true);
    });
  });

  describe('Numeric / Custom Millisecond Intervals', () => {
    it('supports numeric interval in milliseconds', () => {
      const intervalMs = 15 * 60_000; // 15 minutes
      const lastBackupAt = 10_000_000;
      const now = lastBackupAt + 10 * 60_000; // 10 minutes later

      const result = nextBackupDue(lastBackupAt, null, intervalMs, now);

      expect(result.dueAt).toBe(lastBackupAt + intervalMs);
      expect(result.isDue).toBe(false);
    });
  });

  describe('Standalone isBackupStale Helper', () => {
    it('correctly evaluates staleness across all modes', () => {
      const now = 10_000_000;

      // Hourly: stale if > 2 hours (7,200,000 ms)
      expect(isBackupStale(now - 7_200_001, 'hourly', now)).toBe(true);
      expect(isBackupStale(now - 7_200_000, 'hourly', now)).toBe(false);
      expect(isBackupStale(now - 3_600_000, 'hourly', now)).toBe(false);

      // Daily: stale if > 48 hours
      expect(isBackupStale(now - (48 * HOUR_MS + 1), 'daily', now)).toBe(true);
      expect(isBackupStale(now - 48 * HOUR_MS, 'daily', now)).toBe(false);

      // Null lastBackupAt with no reference defaults to stale
      expect(isBackupStale(null, 'hourly', now)).toBe(true);
    });

    it('handles clock skew gracefully when lastBackupAt is in the future', () => {
      const now = 10_000_000;
      const futureBackupAt = now + 1_000_000;

      const result = nextBackupDue(futureBackupAt, null, 'hourly', now);
      expect(result.isDue).toBe(false);
      expect(result.isStale).toBe(false);
      expect(result.delayMs).toBe(futureBackupAt + HOUR_MS - now);
    });

    it('handles legitimate 0 timestamps for lastChangeAt and lastBackupAt', () => {
      // 0 = 1970-01-01T00:00:00.000Z
      const result = nextBackupDue(0, 0, 'hourly', 1_000);
      expect(result.dueAt).toBe(HOUR_MS);
      expect(result.isDue).toBe(false);
      expect(result.isStale).toBe(false);
    });
  });
});

