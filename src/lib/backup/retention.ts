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

export const GOOGLE_DRIVE_RETENTION_DAYS = 10;

export const GOOGLE_DRIVE_RETENTION_POLICY: RetentionPolicy = {
  keepLastN: 1,
  keepDaysD: GOOGLE_DRIVE_RETENTION_DAYS,
  keepWeeksW: 0,
  cutoffHour: DEFAULT_CUTOFF_HOUR,
};

/**
 * Evaluates the 10-day rolling retention loop for Google Drive backups:
 * - Keeps exactly one snapshot (the newest) per study day.
 * - Keeps the 10 most recent backup days. Once an 11th day's backup is
 *   completed, the oldest day's backup is deleted (FIFO rotation).
 *
 * The window counts *backup days*, not calendar days, so a long break from
 * the app never wipes out every off-site backup: the 10 newest days survive.
 */
export function evaluateDriveRetention(
  snapshots: SnapshotMeta[],
  options?: { now?: number; cutoffHour?: number; maxDays?: number }
): RetentionPlan {
  const maxDays = Math.max(1, options?.maxDays ?? GOOGLE_DRIVE_RETENTION_DAYS);
  const cutoffHour = options?.cutoffHour ?? DEFAULT_CUTOFF_HOUR;

  if (snapshots.length === 0) {
    return { keep: [], delete: [], keepIds: [], deleteIds: [] };
  }

  const sorted = [...snapshots].sort((a, b) =>
    b.createdAt !== a.createdAt ? b.createdAt - a.createdAt : a.id.localeCompare(b.id)
  );
  const keepIdSet = new Set<string>();
  const keptDays = new Set<string>();
  for (const snap of sorted) {
    const day = srsToday(snap.createdAt, cutoffHour);
    if (keptDays.has(day)) continue; // superseded intra-day backup
    if (keptDays.size >= maxDays) continue; // beyond the rolling window
    keptDays.add(day);
    keepIdSet.add(snap.id);
  }

  const keep: SnapshotMeta[] = [];
  const toDelete: SnapshotMeta[] = [];
  for (const snap of snapshots) {
    (keepIdSet.has(snap.id) ? keep : toDelete).push(snap);
  }
  return {
    keep,
    delete: toDelete,
    keepIds: keep.map((s) => s.id),
    deleteIds: toDelete.map((s) => s.id),
  };
}

export interface DriveFileRecord {
  id: string;
  name: string;
  mimeType?: string;
  createdTime?: string;
  appProperties?: Record<string, string>;
}

/**
 * Builds the full Drive cleanup plan for the "Flashcard Backups" folder:
 * - JSON snapshots outside the 10-day rolling window are deleted.
 * - Every per-deck CSV tied to a deleted snapshot is deleted.
 * - Orphaned CSVs (no snapshot link, or linked to a snapshot that no longer
 *   exists) are deleted so the folder never grows unbounded.
 * Returns the Drive file ids to delete.
 */
export function planDriveFolderCleanup(
  files: DriveFileRecord[],
  options?: { now?: number; cutoffHour?: number; maxDays?: number }
): string[] {
  const isJson = (f: DriveFileRecord) =>
    f.mimeType === 'application/json' || f.name.toLowerCase().endsWith('.json');

  const jsonFiles = files.filter(isJson);
  const metas = jsonFiles.map((f) => {
    const props = f.appProperties ?? {};
    const created = props.createdAt ? Number(props.createdAt) : NaN;
    return {
      id: f.id,
      snapshotId: props.snapshotId,
      createdAt: Number.isFinite(created) ? created : new Date(f.createdTime ?? 0).getTime() || 0,
    };
  });

  const plan = evaluateDriveRetention(metas, options);
  const deleteIds = new Set(plan.deleteIds);

  const keptSnapshotIds = new Set<string>();
  for (const m of metas) {
    if (!deleteIds.has(m.id) && m.snapshotId) keptSnapshotIds.add(m.snapshotId);
  }

  for (const f of files) {
    if (isJson(f)) continue;
    const linked = f.appProperties?.snapshotId;
    // Only touch files this app produced (CSV exports); never unrelated files.
    const isCsv = f.mimeType === 'text/csv' || f.name.toLowerCase().endsWith('.csv');
    if (!isCsv) continue;
    if (!linked || !keptSnapshotIds.has(linked)) {
      deleteIds.add(f.id);
    }
  }

  return [...deleteIds];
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

