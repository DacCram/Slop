import { readSetting, writeSetting } from '../repo';
import { SPACE_META, type TodoTask } from './types';
import { loadTasks } from './taskStore';

export const TASKS_NOTIF_PROMPTED_KEY = 'recall.tasks.notif_prompted';
export const TASKS_NOTIFIED_MAP_KEY = 'recall.tasks.notified.v1';

export function hasPromptedTaskNotifications(): boolean {
  return readSetting(TASKS_NOTIF_PROMPTED_KEY) === 'true';
}

export function markTaskNotificationsPrompted(): void {
  writeSetting(TASKS_NOTIF_PROMPTED_KEY, 'true');
}

export function getTaskNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission;
}

export async function requestTaskNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  markTaskNotificationsPrompted();
  if (typeof Notification === 'undefined' || typeof Notification.requestPermission !== 'function') {
    return 'unsupported';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission ?? 'default';
  }
}

function loadNotifiedMap(): Record<string, number> {
  try {
    const raw = readSetting(TASKS_NOTIFIED_MAP_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function saveNotifiedMap(map: Record<string, number>): void {
  try {
    // Keep only recent 200 entries to stay compact
    const entries = Object.entries(map)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 200);
    writeSetting(TASKS_NOTIFIED_MAP_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore quota issues
  }
}

export function computeTaskReminderAtMs(task: TodoTask): number | null {
  if (!task.dueDate || task.reminderMinutesBefore === null || task.reminderMinutesBefore === undefined) {
    return null;
  }
  const [y, m, d] = task.dueDate.split('-').map(Number);
  if (!y || !m || !d) return null;
  const [hh, mm] = (task.dueTime || '09:00').split(':').map(Number);
  const dueMs = new Date(y, m - 1, d, hh || 0, mm || 0, 0, 0).getTime();
  return dueMs - task.reminderMinutesBefore * 60_000;
}

export function getDueTaskReminders(
  tasks: TodoTask[],
  nowMs: number = Date.now(),
  notifiedMap: Record<string, number> = loadNotifiedMap(),
): TodoTask[] {
  const MAX_STALE_MS = 24 * 60 * 60 * 1000;
  const due: TodoTask[] = [];
  for (const task of tasks) {
    if (task.done || task.deletedAt) continue;
    const triggerAt = computeTaskReminderAtMs(task);
    if (triggerAt === null) continue;
    if (nowMs < triggerAt || nowMs - triggerAt > MAX_STALE_MS) continue;
    const key = `${task.id}:${triggerAt}`;
    if (notifiedMap[key]) continue;
    due.push(task);
  }
  return due;
}

export async function fireTaskReminderNotification(
  task: TodoTask,
  swRegistration?: ServiceWorkerRegistration | null,
): Promise<boolean> {
  const spaceLabel = SPACE_META[task.space]?.label || task.space;
  const title = 'SlopCards Task Reminder';
  const timeNote = task.dueTime ? ` at ${task.dueTime}` : '';
  const prefix = spaceLabel ? `${spaceLabel}: ` : '';
  const body = `${prefix}${task.title}${task.dueDate ? ` (due ${task.dueDate}${timeNote})` : ''}`;

  const options: NotificationOptions = {
    body,
    tag: `task-reminder-${task.id}`,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: { url: '/#/todo', taskId: task.id },
  };

  let reg = swRegistration;
  if (reg === undefined && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      reg = (await navigator.serviceWorker.getRegistration()) ?? null;
    } catch {
      reg = null;
    }
  }

  if (reg && typeof reg.showNotification === 'function') {
    try {
      await reg.showNotification(title, options);
      return true;
    } catch {
      // fallback to Notification constructor
    }
  }

  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    try {
      new Notification(title, options);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export async function checkAndTriggerTaskReminders(nowMs: number = Date.now()): Promise<number> {
  if (typeof Notification !== 'undefined' && Notification.permission !== 'granted') {
    return 0;
  }
  const tasks = loadTasks();
  const notifiedMap = loadNotifiedMap();
  const due = getDueTaskReminders(tasks, nowMs, notifiedMap);
  if (due.length === 0) return 0;

  let fired = 0;
  for (const task of due) {
    const triggerAt = computeTaskReminderAtMs(task);
    const ok = await fireTaskReminderNotification(task);
    if (ok && triggerAt !== null) {
      notifiedMap[`${task.id}:${triggerAt}`] = nowMs;
      fired++;
    }
  }
  if (fired > 0) {
    saveNotifiedMap(notifiedMap);
  }
  return fired;
}

export function startTaskReminderScheduler(intervalMs: number = 30_000): () => void {
  const run = () => {
    void checkAndTriggerTaskReminders();
  };
  run();
  const timer = setInterval(run, intervalMs);
  const onVisible = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      run();
    }
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisible);
  }
  return () => {
    clearInterval(timer);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisible);
    }
  };
}
