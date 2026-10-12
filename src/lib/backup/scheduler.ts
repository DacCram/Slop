/**
 * src/lib/backup/scheduler.ts
 * Pure interval scheduler and staleness checker for automated backups.
 * Supports "after-changes", hourly, daily, and custom numeric millisecond intervals.
 */

export type BackupIntervalMode = 'after-changes' | 'hourly' | 'daily';

export type BackupInterval =
  | BackupIntervalMode
  | number
  | { mode: BackupIntervalMode; debounceMs?: number; intervalMs?: number };

export interface BackupScheduleResult {
  /** Timestamp (ms) when next backup is due, or null if no backup is scheduled */
  dueAt: number | null;
  /** Whether the backup is due right now (dueAt <= now) */
  isDue: boolean;
  /** Whether the backup is stale (last backup older than twice the interval) */
  isStale: boolean;
  /** Milliseconds until due (0 if already due, null if not scheduled) */
  delayMs: number | null;
  /** Allows arithmetic or timestamp comparisons against the result object */
  valueOf(): number | null;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const DEFAULT_CHANGE_INTERVAL_MS = 60_000;

interface ParsedInterval {
  mode: BackupIntervalMode;
  intervalMs: number;
  debounceMs: number;
}

function parseInterval(interval: BackupInterval): ParsedInterval {
  if (typeof interval === 'number') {
    return {
      mode: 'hourly',
      intervalMs: Math.max(0, interval),
      debounceMs: 0,
    };
  }

  if (typeof interval === 'string') {
    if (interval === 'hourly') {
      return { mode: 'hourly', intervalMs: HOUR_MS, debounceMs: 0 };
    }
    if (interval === 'daily') {
      return { mode: 'daily', intervalMs: DAY_MS, debounceMs: 0 };
    }
    if (interval === 'after-changes') {
      return { mode: 'after-changes', intervalMs: DEFAULT_CHANGE_INTERVAL_MS, debounceMs: 0 };
    }
  }

  if (typeof interval === 'object' && interval !== null) {
    const mode = interval.mode;
    let baseMs = DEFAULT_CHANGE_INTERVAL_MS;
    if (mode === 'hourly') baseMs = HOUR_MS;
    if (mode === 'daily') baseMs = DAY_MS;

    return {
      mode,
      intervalMs: interval.intervalMs ?? baseMs,
      debounceMs: interval.debounceMs ?? 0,
    };
  }

  return { mode: 'daily', intervalMs: DAY_MS, debounceMs: 0 };
}

/**
 * Evaluates whether a backup is stale (older than twice the interval).
 */
export function isBackupStale(
  lastBackupAt: number | null | undefined,
  interval: BackupInterval,
  now: number
): boolean {
  if (lastBackupAt === null || lastBackupAt === undefined) {
    return true;
  }
  const { intervalMs } = parseInterval(interval);
  if (intervalMs <= 0) return false;
  return (now - lastBackupAt) > 2 * intervalMs;
}

/**
 * Computes when the next backup is due and whether it is currently due or stale.
 *
 * @param lastBackupAt Timestamp (ms) of the last successful backup, or null/undefined
 * @param lastChangeAt Timestamp (ms) of the last data modification, or null/undefined
 * @param interval Backup schedule ('after-changes' | 'hourly' | 'daily' | number | config object)
 * @param now Current timestamp (ms)
 */
export function nextBackupDue(
  lastBackupAt: number | null | undefined,
  lastChangeAt: number | null | undefined,
  interval: BackupInterval,
  now: number
): BackupScheduleResult {
  const { mode, intervalMs, debounceMs } = parseInterval(interval);

  // Case 1: Initial state (never backed up)
  if (lastBackupAt === null || lastBackupAt === undefined) {
    const isStale = lastChangeAt != null
      ? (now - lastChangeAt) > 2 * intervalMs
      : true;

    return {
      dueAt: now,
      isDue: true,
      isStale,
      delayMs: 0,
      valueOf() {
        return this.dueAt;
      },
    };
  }

  // Case 2: After changes mode
  if (mode === 'after-changes') {
    // If no changes have occurred or changes occurred before/at the last backup
    if (lastChangeAt === null || lastChangeAt === undefined || lastChangeAt <= lastBackupAt) {
      return {
        dueAt: null,
        isDue: false,
        isStale: false,
        delayMs: null,
        valueOf() {
          return this.dueAt;
        },
      };
    }

    // Changes occurred after last backup
    const dueAt = lastChangeAt + debounceMs;
    const isDue = now >= dueAt;
    const delayMs = isDue ? 0 : Math.max(0, dueAt - now);
    const isStale = (now - lastBackupAt) > 2 * intervalMs;

    return {
      dueAt,
      isDue,
      isStale,
      delayMs,
      valueOf() {
        return this.dueAt;
      },
    };
  }

  // Case 3: Periodic modes (hourly, daily, or custom ms)
  const dueAt = lastBackupAt + intervalMs;
  const isDue = now >= dueAt;
  const isStale = (now - lastBackupAt) > 2 * intervalMs;
  const delayMs = isDue ? 0 : Math.max(0, dueAt - now);

  return {
    dueAt,
    isDue,
    isStale,
    delayMs,
    valueOf() {
      return this.dueAt;
    },
  };
}
