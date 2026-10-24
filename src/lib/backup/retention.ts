import { diffDays, srsToday } from '../date';

export interface SnapshotMeta {
  id: string;
  createdAt: number;
}

export interface RetentionPolicy {
  /** Keep the most recent N snapshots (default: 20) */
  keepLastN?: number;
  /** Keep one snapshot per day for the last D days (default: 14) */
  keepDaysD?: number;
  /** Keep one snapshot per week for the last W weeks (default: 8) */
  keepWeeksW?: number;
  /** Cutoff hour for study day rollover (default: 4) */
  cutoffHour?: number;
  /** Optional reference timestamp (defaults to newest snapshot createdAt or Date.now()) */
  now?: number;
}

export interface RetentionPlan {
  keep: SnapshotMeta[];
  delete: SnapshotMeta[];
  keepIds: string[];
  deleteIds: string[];
}

const DEFAULT_KEEP_LAST_N = 20;
const DEFAULT_KEEP_DAYS_D = 14;
const DEFAULT_KEEP_WEEKS_W = 8;
const DEFAULT_CUTOFF_HOUR = 4;

export const GOOGLE_DRIVE_RETENTION_DAYS = 7;

export const GOOGLE_DRIVE_RETENTION_POLICY: RetentionPolicy = {
  keepLastN: 1,
  keepDaysD: GOOGLE_DRIVE_RETENTION_DAYS,
  keepWeeksW: 0,
  cutoffHour: DEFAULT_CUTOFF_HOUR,
};

/**
 * Evaluates 7-day rolling retention for Google Drive backups:
 * - Keeps at most one daily snapshot per day for the last 7 days.
 * - Once a new backup is completed, backups older than 7 days (or day 1's backup when day 8 is added)
 *   are replaced/deleted in a continuous rolling loop.
 */
export function evaluateDriveRetention(
  snapshots: SnapshotMeta[],
  options?: { now?: number; cutoffHour?: number; maxDays?: number }
): RetentionPlan {
  const maxDays = options?.maxDays ?? GOOGLE_DRIVE_RETENTION_DAYS;
  const cutoffHour = options?.cutoffHour ?? DEFAULT_CUTOFF_HOUR;
  return evaluateRetention(snapshots, {
    keepLastN: 1,
    keepDaysD: maxDays,
    keepWeeksW: 0,
    cutoffHour,
    now: options?.now,
  });
}

export function evaluateRetention(
  snapshots: SnapshotMeta[],
  policy?: RetentionPolicy
): RetentionPlan {
  if (snapshots.length === 0) {
    return {
      keep: [],
      delete: [],
      keepIds: [],
      deleteIds: [],
    };
  }

  const keepLastN = policy?.keepLastN ?? DEFAULT_KEEP_LAST_N;
  const keepDaysD = policy?.keepDaysD ?? DEFAULT_KEEP_DAYS_D;
  const keepWeeksW = policy?.keepWeeksW ?? DEFAULT_KEEP_WEEKS_W;
  const cutoffHour = policy?.cutoffHour ?? DEFAULT_CUTOFF_HOUR;

  // Sort descending by createdAt, breaking ties stably by id
  const sorted = [...snapshots].sort((a, b) => {
    if (b.createdAt !== a.createdAt) {
      return b.createdAt - a.createdAt;
    }
    return a.id.localeCompare(b.id);
  });

  const newest = sorted[0];
  const refTime = policy?.now ?? newest.createdAt;
  const currentDay = srsToday(refTime, cutoffHour);

  const keepIdSet = new Set<string>();

  // Rule 0: Never delete the newest snapshot
  keepIdSet.add(newest.id);

  // Rule 1: Keep the last N snapshots
  for (let i = 0; i < Math.min(keepLastN, sorted.length); i++) {
    keepIdSet.add(sorted[i].id);
  }

  // Rule 2: Keep one snapshot per day for the last D days
  if (keepDaysD > 0) {
    const dailyRep = new Set<string>();
    for (const snap of sorted) {
      const snapDay = srsToday(snap.createdAt, cutoffHour);
      const diff = diffDays(snapDay, currentDay);
      if (diff >= 0 && diff < keepDaysD) {
        if (!dailyRep.has(snapDay)) {
          dailyRep.add(snapDay);
          keepIdSet.add(snap.id);
        }
      }
    }
  }

  // Rule 3: Keep one snapshot per week for the last W weeks
  if (keepWeeksW > 0) {
    const weeklyRep = new Set<number>();
    for (const snap of sorted) {
      const snapDay = srsToday(snap.createdAt, cutoffHour);
      const diff = diffDays(snapDay, currentDay);
      if (diff >= 0) {
        const weekIndex = Math.floor(diff / 7);
        if (weekIndex < keepWeeksW) {
          if (!weeklyRep.has(weekIndex)) {
            weeklyRep.add(weekIndex);
            keepIdSet.add(snap.id);
          }
        }
      }
    }
  }

  const keep: SnapshotMeta[] = [];
  const toDelete: SnapshotMeta[] = [];
  const keepIds: string[] = [];
  const deleteIds: string[] = [];

  for (const snap of snapshots) {
    if (keepIdSet.has(snap.id)) {
      keep.push(snap);
      keepIds.push(snap.id);
    } else {
      toDelete.push(snap);
      deleteIds.push(snap.id);
    }
  }

  return {
    keep,
    delete: toDelete,
    keepIds,
    deleteIds,
  };
}

