import { useCallback, useEffect, useState } from 'react';
import { srsToday } from '../date';
import { readSetting, writeSetting } from '../repo';
import { getApiEndpoint, getSyncAdapter } from '../sync/index';
import { uid } from '../util';
import { getCurrentOrNextOccurrence, rolloverRecurringTask } from './recurrence';
import {
  DEFAULT_TASK_LABELS,
  type LabelColorKey,
  type TaskEffort,
  type TaskLabel,
  type TaskPriority,
  type TaskRecurrence,
  type TaskSource,
  type TaskSpace,
  type TodoTask,
  type WorkShift,
} from './types';

export const TASKS_KEY = 'recall.tasks.v1';
export const SHIFTS_KEY = 'recall.tasks.shifts.v1';
export const LABELS_KEY = 'recall.tasks.labels.v1';
export const TASKS_SYNC_META_KEY = 'recall.tasks.sync_meta.v1';

export type TaskSyncStatus = 'idle' | 'syncing' | 'synced' | 'unauthenticated' | 'offline' | 'error';

export interface TaskSyncResult {
  ok: boolean;
  status: 'synced' | 'unauthenticated' | 'offline' | 'error';
  error?: string;
}

export function emitTasksChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('recall:tasks-changed'));
  }
}

export function loadAllTaskRecords(): TodoTask[] {
  try {
    const raw = readSetting(TASKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TodoTask[]) : [];
  } catch {
    return [];
  }
}

export function loadTasks(): TodoTask[] {
  return loadAllTaskRecords().filter((t) => !t.deletedAt);
}

export function saveAllTaskRecords(tasks: TodoTask[], opts?: { skipSync?: boolean }): void {
  writeSetting(TASKS_KEY, JSON.stringify(tasks));
  emitTasksChanged();
  if (!opts?.skipSync) {
    scheduleTasksCloudSync();
  }
}

export function loadAllShiftRecords(): WorkShift[] {
  try {
    const raw = readSetting(SHIFTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as WorkShift[]) : [];
  } catch {
    return [];
  }
}

export function loadShifts(): WorkShift[] {
  return loadAllShiftRecords().filter((s) => !s.deletedAt);
}

export function saveAllShiftRecords(shifts: WorkShift[], opts?: { skipSync?: boolean }): void {
  writeSetting(SHIFTS_KEY, JSON.stringify(shifts));
  emitTasksChanged();
  if (!opts?.skipSync) {
    scheduleTasksCloudSync();
  }
}

export function loadAllLabelRecords(): TaskLabel[] {
  try {
    const raw = readSetting(LABELS_KEY);
    if (!raw) return DEFAULT_TASK_LABELS.map((l) => ({ ...l }));
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TaskLabel[]) : DEFAULT_TASK_LABELS.map((l) => ({ ...l }));
  } catch {
    return DEFAULT_TASK_LABELS.map((l) => ({ ...l }));
  }
}

export function loadLabels(): TaskLabel[] {
  return loadAllLabelRecords()
    .filter((l) => !l.deletedAt)
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
}

export function saveAllLabelRecords(labels: TaskLabel[], opts?: { skipSync?: boolean }): void {
  writeSetting(LABELS_KEY, JSON.stringify(labels));
  emitTasksChanged();
  if (!opts?.skipSync) {
    scheduleTasksCloudSync();
  }
}

export function addLabel(input: { name: string; color: LabelColorKey }): TaskLabel {
  const now = Date.now();
  const all = loadAllLabelRecords();
  const cleanName = input.name.trim() || 'Label';
  const maxOrder = all.reduce((m, l) => Math.max(m, l.sortOrder ?? 0), -1);
  const slugBase = cleanName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24);
  const id = slugBase && !all.some((l) => l.id === slugBase) ? slugBase : `lbl-${uid().slice(0, 8)}`;

  const label: TaskLabel = {
    id,
    name: cleanName,
    color: input.color,
    sortOrder: maxOrder + 1,
    updatedAt: now,
    deletedAt: null,
  };
  saveAllLabelRecords([...all, label]);
  return label;
}

export function updateLabel(
  id: string,
  patch: Partial<Pick<TaskLabel, 'name' | 'color' | 'sortOrder'>>,
): TaskLabel | null {
  const now = Date.now();
  const all = loadAllLabelRecords();
  let updated: TaskLabel | null = null;
  const next = all.map((l) => {
    if (l.id !== id) return l;
    updated = {
      ...l,
      ...patch,
      name: patch.name !== undefined ? patch.name.trim() || l.name : l.name,
      updatedAt: now,
    };
    return updated;
  });
  if (updated) {
    saveAllLabelRecords(next);
  }
  return updated;
}

export function deleteLabel(id: string): void {
  const now = Date.now();
  const allLabels = loadAllLabelRecords();
  const nextLabels = allLabels.map((l) =>
    l.id === id ? { ...l, deletedAt: now, updatedAt: now } : l,
  );
  saveAllLabelRecords(nextLabels, { skipSync: true });

  // Move any tasks using the deleted label safely back to unlabeled ('')
  const allTasks = loadAllTaskRecords();
  let tasksChanged = false;
  const nextTasks = allTasks.map((t) => {
    if (t.space === id) {
      tasksChanged = true;
      return { ...t, space: '', updatedAt: now };
    }
    return t;
  });
  if (tasksChanged) {
    saveAllTaskRecords(nextTasks, { skipSync: true });
  }
  scheduleTasksCloudSync();
}

export interface AddTaskInput {
  title: string;
  details?: string;
  space?: TaskSpace;
  dueDate?: string;
  dueTime?: string;
  reminderMinutesBefore?: number | null;
  recurrence?: TaskRecurrence | null;
  priority?: TaskPriority;
  effort?: TaskEffort;
  estimatedMinutes?: number;
  subtasks?: Array<{ id?: string; title: string; done?: boolean }>;
  linkedDeckId?: string | null;
  source?: TaskSource;
  sourceId?: string | null;
}

export function addTask(input: AddTaskInput): TodoTask {
  const now = Date.now();
  const all = loadAllTaskRecords();
  const minOrder = all.reduce((m, t) => Math.min(m, t.sortOrder ?? 0), 0);
  const recurrence = input.recurrence ?? null;
  const dueDate =
    input.dueDate || (recurrence ? getCurrentOrNextOccurrence(recurrence, srsToday(now)) : undefined);

  const task: TodoTask = {
    id: uid(),
    title: input.title.trim(),
    details: input.details?.trim() || undefined,
    space: input.space ?? '',
    done: false,
    dueDate,
    dueTime: dueDate ? input.dueTime || undefined : undefined,
    reminderMinutesBefore: dueDate ? (input.reminderMinutesBefore ?? null) : null,
    recurrence,
    priority: input.priority ?? 'medium',
    effort: input.effort,
    estimatedMinutes: input.estimatedMinutes,
    subtasks: (input.subtasks ?? []).map((s) => ({
      id: s.id || uid(),
      title: s.title,
      done: Boolean(s.done),
    })),
    linkedDeckId: input.linkedDeckId ?? null,
    source: input.source ?? 'manual',
    sourceId: input.sourceId ?? null,
    sortOrder: minOrder - 10,
    focusedMinutes: 0,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };

  saveAllTaskRecords([task, ...all]);
  return task;
}

export function insertPrebuiltTask(task: TodoTask): TodoTask {
  const all = loadAllTaskRecords();
  saveAllTaskRecords([task, ...all]);
  return task;
}

export function updateTask(id: string, patch: Partial<TodoTask>): TodoTask | null {
  const now = Date.now();
  const all = loadAllTaskRecords();
  let updated: TodoTask | null = null;
  const next = all.map((t) => {
    if (t.id !== id) return t;
    const merged: TodoTask = { ...t, ...patch, updatedAt: now };
    if (patch.recurrence && !merged.dueDate) {
      merged.dueDate = getCurrentOrNextOccurrence(patch.recurrence, srsToday(now));
    }
    if (!merged.dueDate) {
      merged.dueDate = undefined;
      merged.dueTime = undefined;
      merged.reminderMinutesBefore = null;
    }
    updated = merged;
    return updated;
  });
  if (updated) {
    saveAllTaskRecords(next);
  }
  return updated;
}

export function clearCompletedTasks(space?: TaskSpace): TodoTask[] {
  const now = Date.now();
  const all = loadAllTaskRecords();
  const previousSnapshot = all.map((t) => ({ ...t, subtasks: t.subtasks.map((s) => ({ ...s })) }));
  let changed = false;
  const next = all.map((t) => {
    if (t.deletedAt || !t.done) return t;
    if (space !== undefined && t.space !== space) return t;
    changed = true;
    return { ...t, deletedAt: now, updatedAt: now };
  });
  if (changed) {
    saveAllTaskRecords(next);
  }
  return previousSnapshot;
}

export function deleteTask(id: string): TodoTask | null {
  const now = Date.now();
  const all = loadAllTaskRecords();
  let removed: TodoTask | null = null;
  const next = all.map((t) => {
    if (t.id !== id) return t;
    removed = { ...t, deletedAt: now, updatedAt: now };
    return removed;
  });
  if (removed) {
    saveAllTaskRecords(next);
  }
  return removed;
}

export interface ToggleTaskDoneResult {
  task: TodoTask;
  spawnedTask: TodoTask | null;
  previousSnapshot: TodoTask[];
}

export function toggleTaskDone(id: string, forceDone?: boolean): ToggleTaskDoneResult | null {
  const all = loadAllTaskRecords();
  const target = all.find((t) => t.id === id && !t.deletedAt);
  if (!target) return null;

  const previousSnapshot = all.map((t) => ({ ...t, subtasks: t.subtasks.map((s) => ({ ...s })) }));
  const now = Date.now();
  const todayStr = srsToday(now);
  const nextDone = forceDone !== undefined ? forceDone : !target.done;

  const updatedTarget: TodoTask = {
    ...target,
    done: nextDone,
    completedAt: nextDone ? now : undefined,
    completedDay: nextDone ? todayStr : undefined,
    updatedAt: now,
  };

  // Non-stacking: recurring tasks stay as a single record and roll over when the next cycle arrives.
  const next = all.map((t) => (t.id === id ? updatedTarget : t));
  saveAllTaskRecords(next);
  return { task: updatedTarget, spawnedTask: null, previousSnapshot };
}

export function rolloverRecurringTasks(todayStr: string = srsToday()): boolean {
  const all = loadAllTaskRecords();
  let changed = false;
  const next = all.map((t) => {
    const rolled = rolloverRecurringTask(t, todayStr);
    if (rolled) {
      changed = true;
      return rolled;
    }
    return t;
  });
  if (changed) {
    saveAllTaskRecords(next);
  }
  return changed;
}

export function restoreTaskSnapshot(snapshot: TodoTask[]): void {
  const now = Date.now();
  const stamped = snapshot.map((t) => ({ ...t, updatedAt: now }));
  saveAllTaskRecords(stamped);
}

export function reorderTasks(orderedIds: string[]): void {
  const now = Date.now();
  const all = loadAllTaskRecords();
  const orderMap = new Map<string, number>();
  orderedIds.forEach((id, idx) => orderMap.set(id, idx * 10));

  const next = all.map((t) => {
    const newOrder = orderMap.get(t.id);
    if (newOrder === undefined || newOrder === t.sortOrder) return t;
    return { ...t, sortOrder: newOrder, updatedAt: now };
  });
  saveAllTaskRecords(next);
}

export function addSubtask(taskId: string, title: string): TodoTask | null {
  const clean = title.trim();
  if (!clean) return null;
  const all = loadAllTaskRecords();
  const target = all.find((t) => t.id === taskId);
  if (!target) return null;
  return updateTask(taskId, {
    subtasks: [...target.subtasks, { id: uid(), title: clean, done: false }],
  });
}

export function updateSubtask(taskId: string, subtaskId: string, title: string): TodoTask | null {
  const clean = title.trim();
  if (!clean) return null;
  const all = loadAllTaskRecords();
  const target = all.find((t) => t.id === taskId);
  if (!target) return null;
  return updateTask(taskId, {
    subtasks: target.subtasks.map((s) => (s.id === subtaskId ? { ...s, title: clean } : s)),
  });
}

export function toggleSubtask(taskId: string, subtaskId: string): TodoTask | null {
  const all = loadAllTaskRecords();
  const target = all.find((t) => t.id === taskId);
  if (!target) return null;
  return updateTask(taskId, {
    subtasks: target.subtasks.map((s) => (s.id === subtaskId ? { ...s, done: !s.done } : s)),
  });
}

export function deleteSubtask(taskId: string, subtaskId: string): TodoTask | null {
  const all = loadAllTaskRecords();
  const target = all.find((t) => t.id === taskId);
  if (!target) return null;
  return updateTask(taskId, {
    subtasks: target.subtasks.filter((s) => s.id !== subtaskId),
  });
}

export function logTaskFocusMinutes(taskId: string, minutes: number): TodoTask | null {
  if (!Number.isFinite(minutes) || minutes <= 0) return null;
  const all = loadAllTaskRecords();
  const target = all.find((t) => t.id === taskId);
  if (!target) return null;
  return updateTask(taskId, {
    focusedMinutes: (target.focusedMinutes ?? 0) + Math.round(minutes),
  });
}

export function upsertShift(input: Omit<WorkShift, 'id' | 'updatedAt'> & { id?: string }): WorkShift {
  const now = Date.now();
  const all = loadAllShiftRecords();
  const id = input.id || uid();
  const existing = all.find((s) => s.id === id);
  const record: WorkShift = {
    id,
    title: input.title.trim() || 'Code Ninjas',
    date: input.date || undefined,
    daysOfWeek: input.daysOfWeek && input.daysOfWeek.length > 0 ? input.daysOfWeek : undefined,
    startTime: input.startTime,
    endTime: input.endTime,
    notes: input.notes?.trim() || undefined,
    updatedAt: now,
    deletedAt: null,
  };
  const next = existing
    ? all.map((s) => (s.id === id ? record : s))
    : [...all, record];
  saveAllShiftRecords(next);
  return record;
}

export function deleteShift(id: string): void {
  const now = Date.now();
  const all = loadAllShiftRecords();
  saveAllShiftRecords(
    all.map((s) => (s.id === id ? { ...s, deletedAt: now, updatedAt: now } : s)),
  );
}

/**
 * Merges two lists of tasks by id (and sourceId for imported tasks) using LWW on updatedAt.
 */
export function mergeTaskLists(local: TodoTask[], remote: TodoTask[]): TodoTask[] {
  const byId = new Map<string, TodoTask>();
  const idBySourceId = new Map<string, string>();

  const ingest = (item: TodoTask) => {
    let key = item.id;
    if (item.sourceId) {
      const mappedId = idBySourceId.get(item.sourceId);
      if (mappedId) key = mappedId;
      else idBySourceId.set(item.sourceId, item.id);
    }
    const existing = byId.get(key);
    if (!existing || item.updatedAt > existing.updatedAt) {
      byId.set(key, { ...item, id: key });
    }
  };

  for (const t of local) ingest(t);
  for (const t of remote) ingest(t);
  return Array.from(byId.values());
}

export function mergeShiftLists(local: WorkShift[], remote: WorkShift[]): WorkShift[] {
  const byId = new Map<string, WorkShift>();
  for (const s of [...local, ...remote]) {
    const existing = byId.get(s.id);
    if (!existing || s.updatedAt > existing.updatedAt) {
      byId.set(s.id, s);
    }
  }
  return Array.from(byId.values());
}

export function mergeLabelLists(local: TaskLabel[], remote: TaskLabel[]): TaskLabel[] {
  const byId = new Map<string, TaskLabel>();
  for (const l of [...local, ...remote]) {
    const existing = byId.get(l.id);
    if (!existing || l.updatedAt > existing.updatedAt) {
      byId.set(l.id, l);
    }
  }
  return Array.from(byId.values());
}

let syncTimer: ReturnType<typeof setTimeout> | null = null;
let syncInFlight: Promise<TaskSyncResult> | null = null;
let lastAutoTaskPullAt = 0;

export function resetTasksSyncStateForTests(): void {
  lastAutoTaskPullAt = 0;
}

export function scheduleTasksCloudSync(delayMs: number = 1200): void {
  if (typeof window === 'undefined') return;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    void syncTasksWithCloudDetailed();
  }, delayMs);
}

export async function syncTasksWithCloudDetailed(options?: {
  fetchFn?: typeof fetch;
}): Promise<TaskSyncResult> {
  if (syncInFlight) return syncInFlight;
  const token = getSyncAdapter().getAuthToken();
  if (!token) {
    return { ok: false, status: 'unauthenticated', error: 'Sign in to Cloud Sync in Settings first' };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, status: 'offline', error: 'Device is offline' };
  }

  const fetchImpl = options?.fetchFn ?? (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchImpl) {
    return { ok: false, status: 'error', error: 'Fetch unavailable' };
  }

  syncInFlight = (async () => {
    try {
      const localTasks = loadAllTaskRecords();
      const localShifts = loadAllShiftRecords();
      const localLabels = loadAllLabelRecords();
      const rawLastSync = readSetting(TASKS_SYNC_META_KEY);
      const parsedLastSync = rawLastSync ? Number(rawLastSync) : 0;
      const lastSyncedAt = Number.isFinite(parsedLastSync) && parsedLastSync > 0 ? parsedLastSync : 0;
      const outgoingTasks =
        lastSyncedAt > 0
          ? localTasks.filter((t) => (t.updatedAt ?? 0) > lastSyncedAt)
          : localTasks;
      const outgoingShifts =
        lastSyncedAt > 0
          ? localShifts.filter((s) => (s.updatedAt ?? 0) > lastSyncedAt)
          : localShifts;
      const outgoingLabels =
        lastSyncedAt > 0
          ? localLabels.filter((l) => (l.updatedAt ?? 0) > lastSyncedAt)
          : localLabels;

      const res = await fetchImpl(getApiEndpoint('/api/tasks/sync'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          tasks: outgoingTasks,
          shifts: outgoingShifts,
          labels: outgoingLabels,
          ...(lastSyncedAt > 0 ? { lastSyncedAt } : {}),
        }),
      });
      if (res.status === 401) {
        return { ok: false, status: 'unauthenticated' as const, error: 'Cloud session expired; reconnect in Settings' };
      }
      if (!res.ok) {
        return { ok: false, status: 'error' as const, error: `Sync failed (HTTP ${res.status})` };
      }
      const data = (await res.json()) as {
        ok?: boolean;
        unchanged?: boolean;
        tasks?: TodoTask[];
        shifts?: WorkShift[];
        labels?: TaskLabel[];
        syncedAt?: number;
      };
      lastAutoTaskPullAt = Date.now();
      if (data.unchanged) {
        if (typeof data.syncedAt === 'number' && Number.isFinite(data.syncedAt) && data.syncedAt > 0) {
          writeSetting(TASKS_SYNC_META_KEY, String(data.syncedAt));
        }
        return { ok: true, status: 'synced' as const };
      }
      if (Array.isArray(data.tasks)) {
        const mergedTasks = mergeTaskLists(loadAllTaskRecords(), data.tasks);
        saveAllTaskRecords(mergedTasks, { skipSync: true });
      }
      if (Array.isArray(data.shifts)) {
        const mergedShifts = mergeShiftLists(loadAllShiftRecords(), data.shifts);
        saveAllShiftRecords(mergedShifts, { skipSync: true });
      }
      if (Array.isArray(data.labels)) {
        const mergedLabels = mergeLabelLists(loadAllLabelRecords(), data.labels);
        saveAllLabelRecords(mergedLabels, { skipSync: true });
      }
      writeSetting(TASKS_SYNC_META_KEY, String(data.syncedAt ?? Date.now()));
      return { ok: true, status: 'synced' as const };
    } catch (err) {
      return {
        ok: false,
        status: 'error' as const,
        error: err instanceof Error ? err.message : 'Network error',
      };
    } finally {
      syncInFlight = null;
    }
  })();

  return syncInFlight;
}

export async function syncTasksWithCloud(options?: { fetchFn?: typeof fetch }): Promise<boolean> {
  const res = await syncTasksWithCloudDetailed(options);
  return res.ok;
}

export function useTasks() {
  const [tasks, setTasks] = useState<TodoTask[]>(() => loadTasks());
  const [shifts, setShifts] = useState<WorkShift[]>(() => loadShifts());
  const [labels, setLabels] = useState<TaskLabel[]>(() => loadLabels());
  const [syncStatus, setSyncStatus] = useState<TaskSyncStatus>(() =>
    typeof navigator !== 'undefined' && navigator.onLine === false
      ? 'offline'
      : getSyncAdapter().getAuthToken()
        ? 'idle'
        : 'unauthenticated',
  );

  const refresh = useCallback(() => {
    setTasks(loadTasks());
    setShifts(loadShifts());
    setLabels(loadLabels());
  }, []);

  const runSync = useCallback(async (): Promise<TaskSyncResult> => {
    setSyncStatus('syncing');
    const res = await syncTasksWithCloudDetailed();
    setSyncStatus(res.status);
    return res;
  }, []);

  useEffect(() => {
    rolloverRecurringTasks();

    const onChanged = () => refresh();
    window.addEventListener('recall:tasks-changed', onChanged);

    const onOnline = () => {
      void runSync();
    };
    window.addEventListener('online', onOnline);

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        rolloverRecurringTasks();
        const now = Date.now();
        if (
          now - lastAutoTaskPullAt >= 60_000 &&
          getSyncAdapter().getAuthToken() &&
          navigator.onLine !== false
        ) {
          void runSync();
        }
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    if (
      Date.now() - lastAutoTaskPullAt >= 60_000 &&
      getSyncAdapter().getAuthToken() &&
      navigator.onLine !== false
    ) {
      void runSync();
    }

    return () => {
      window.removeEventListener('recall:tasks-changed', onChanged);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh, runSync]);

  return {
    tasks,
    shifts,
    labels,
    syncStatus,
    syncNow: runSync,
    refresh,
  };
}
