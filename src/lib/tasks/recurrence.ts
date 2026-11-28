import { addDays, srsToday, toDateStr } from '../date';
import type { TaskRecurrence, TodoTask, WorkShift } from './types';

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function parseDateParts(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function computeNextDueDate(
  currentDueDate: string | undefined,
  recurrence: TaskRecurrence,
  todayStr: string = srsToday(),
): string {
  const base = currentDueDate && currentDueDate >= todayStr ? currentDueDate : todayStr;
  const interval = Math.max(1, recurrence.interval ?? 1);

  switch (recurrence.frequency) {
    case 'daily':
      return addDays(base, interval);
    case 'weekdays': {
      let next = addDays(base, 1);
      while (true) {
        const day = parseDateParts(next).getDay();
        if (day !== 0 && day !== 6) return next;
        next = addDays(next, 1);
      }
    }
    case 'weekly': {
      const days = recurrence.daysOfWeek?.filter((d) => d >= 0 && d <= 6) ?? [];
      if (days.length > 0) {
        const daySet = new Set(days);
        const startOffset = interval > 1 ? 7 * (interval - 1) + 1 : 1;
        for (let offset = startOffset; offset <= startOffset + 14; offset++) {
          const candidate = addDays(base, offset);
          if (daySet.has(parseDateParts(candidate).getDay())) {
            return candidate;
          }
        }
      }
      return addDays(base, 7 * interval);
    }
    case 'biweekly':
      return addDays(base, 14 * interval);
    case 'monthly': {
      const dt = parseDateParts(base);
      const targetDay = dt.getDate();
      const nextMonth = new Date(dt.getFullYear(), dt.getMonth() + interval, 1);
      const lastDay = new Date(nextMonth.getFullYear(), nextMonth.getMonth() + 1, 0).getDate();
      nextMonth.setDate(Math.min(targetDay, lastDay));
      return toDateStr(nextMonth);
    }
  }
}

export function getCurrentOrNextOccurrence(
  recurrence: TaskRecurrence,
  todayStr: string = srsToday(),
): string {
  if (recurrence.frequency === 'weekly' && recurrence.daysOfWeek?.length) {
    const daySet = new Set(recurrence.daysOfWeek);
    for (let offset = 0; offset <= 7; offset++) {
      const candidate = addDays(todayStr, offset);
      if (daySet.has(parseDateParts(candidate).getDay())) {
        return candidate;
      }
    }
  }
  if (recurrence.frequency === 'weekdays') {
    for (let offset = 0; offset <= 3; offset++) {
      const candidate = addDays(todayStr, offset);
      const dow = parseDateParts(candidate).getDay();
      if (dow !== 0 && dow !== 6) return candidate;
    }
  }
  return todayStr;
}

export function formatRecurrenceLabel(recurrence?: TaskRecurrence | null): string {
  if (!recurrence) return 'Once';
  if (recurrence.frequency === 'weekly' && recurrence.daysOfWeek?.length) {
    const sorted = Array.from(new Set(recurrence.daysOfWeek)).sort((a, b) => a - b);
    if (sorted.length === 1) return `Every ${SHORT_WEEKDAYS[sorted[0]]}`;
    return sorted.map((d) => SHORT_WEEKDAYS[d]).join(', ');
  }
  switch (recurrence.frequency) {
    case 'daily':
      return 'Daily';
    case 'weekdays':
      return 'Weekdays';
    case 'weekly':
      return 'Weekly';
    case 'biweekly':
      return 'Every 2w';
    case 'monthly':
      return 'Monthly';
  }
}

/**
 * Non-stacking rollover:
 * - Done recurring tasks reset in-place once their completed/due cycle has passed.
 * - Missed open recurring tasks advance in-place once the next cycle arrives.
 */
export function rolloverRecurringTask(
  task: TodoTask,
  todayStr: string = srsToday(),
): TodoTask | null {
  if (task.deletedAt || !task.recurrence) return null;
  const now = Date.now();

  if (task.done) {
    const anchor =
      task.dueDate && task.completedDay
        ? task.dueDate > task.completedDay
          ? task.dueDate
          : task.completedDay
        : task.dueDate || task.completedDay;
    if (!anchor || todayStr <= anchor) return null;

    let nextDue = computeNextDueDate(anchor, task.recurrence, anchor);
    while (nextDue < todayStr) {
      nextDue = computeNextDueDate(nextDue, task.recurrence, nextDue);
    }

    return {
      ...task,
      done: false,
      completedAt: undefined,
      completedDay: undefined,
      dueDate: nextDue,
      notifiedAt: undefined,
      subtasks: task.subtasks.map((s) => ({ ...s, done: false })),
      updatedAt: now,
    };
  }

  if (!task.dueDate) {
    return {
      ...task,
      dueDate: getCurrentOrNextOccurrence(task.recurrence, todayStr),
      updatedAt: now,
    };
  }

  if (task.dueDate < todayStr) {
    const nextAfterDue = computeNextDueDate(task.dueDate, task.recurrence, task.dueDate);
    if (todayStr >= nextAfterDue) {
      return {
        ...task,
        dueDate: getCurrentOrNextOccurrence(task.recurrence, todayStr),
        notifiedAt: undefined,
        updatedAt: now,
      };
    }
  }

  return null;
}

export function getLocalHHMM(now: Date = new Date()): string {
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

export function isTaskOverdue(task: TodoTask, now: Date = new Date()): boolean {
  if (task.done || task.deletedAt) return false;
  if (!task.dueDate) return false;
  const todayStr = toDateStr(now);
  if (task.dueDate < todayStr) return true;
  if (task.dueDate === todayStr && task.dueTime) {
    return task.dueTime < getLocalHHMM(now);
  }
  return false;
}

export function formatDueLabel(dueDate?: string, dueTime?: string, todayStr: string = srsToday()): string {
  if (!dueDate) return '';
  let dateLabel: string;
  if (dueDate === todayStr) {
    dateLabel = 'Today';
  } else if (dueDate === addDays(todayStr, 1)) {
    dateLabel = 'Tomorrow';
  } else if (dueDate === addDays(todayStr, -1)) {
    dateLabel = 'Yesterday';
  } else {
    const dt = parseDateParts(dueDate);
    dateLabel = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  return dueTime ? `${dateLabel} · ${dueTime}` : dateLabel;
}

export interface ResolvedWorkShift extends WorkShift {
  resolvedDate: string;
}

export function getShiftsForDate(shifts: WorkShift[], dateStr: string): ResolvedWorkShift[] {
  const dayOfWeek = parseDateParts(dateStr).getDay();
  return shifts
    .filter((s) => !s.deletedAt)
    .filter((s) => {
      if (s.date) return s.date === dateStr;
      if (Array.isArray(s.daysOfWeek) && s.daysOfWeek.length > 0) {
        return s.daysOfWeek.includes(dayOfWeek);
      }
      return false;
    })
    .map((s) => ({ ...s, resolvedDate: dateStr }))
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
}
