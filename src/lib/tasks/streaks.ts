import { addDays, srsToday } from '../date';
import type { TodoTask } from './types';

export interface TaskStreakDay {
  dateStr: string;
  dayLabel: string;
  formattedDate: string;
  cleared: boolean;
  dueCount: number;
  completedCount: number;
  isToday: boolean;
}

export interface TaskStreakResult {
  streak: number;
  todayCleared: boolean;
  todayDueTotal: number;
  todayDueDone: number;
  todayCompletedCount: number;
  weekDays: TaskStreakDay[];
}

/**
 * Counts consecutive days where all tasks due on that day were completed
 * (and at least one task was due or completed on that day).
 * Today stays in-progress until cleared, matching the app's SRS streak behavior.
 */
export function calculateTaskStreak(
  tasks: TodoTask[],
  todayStr: string = srsToday(),
): TaskStreakResult {
  const liveTasks = tasks.filter((t) => !t.deletedAt);
  const dueByDay = new Map<string, TodoTask[]>();
  const completedCountByDay = new Map<string, number>();

  for (const t of liveTasks) {
    if (t.dueDate) {
      const list = dueByDay.get(t.dueDate) ?? [];
      list.push(t);
      dueByDay.set(t.dueDate, list);
    }
    if (t.done && t.completedDay) {
      completedCountByDay.set(
        t.completedDay,
        (completedCountByDay.get(t.completedDay) ?? 0) + 1,
      );
    }
  }

  const isDayCleared = (day: string): boolean => {
    const due = dueByDay.get(day) ?? [];
    const completedCount = completedCountByDay.get(day) ?? 0;
    if (due.length === 0) return completedCount > 0;
    return due.every((t) => t.done);
  };

  const todayDue = dueByDay.get(todayStr) ?? [];
  const todayDueTotal = todayDue.length;
  const todayDueDone = todayDue.filter((t) => t.done).length;
  const todayCompletedCount = completedCountByDay.get(todayStr) ?? 0;
  const todayCleared = isDayCleared(todayStr);

  let cursor = todayCleared ? todayStr : addDays(todayStr, -1);
  let streak = 0;
  for (let guard = 0; guard < 365; guard++) {
    if (!isDayCleared(cursor)) break;
    streak++;
    cursor = addDays(cursor, -1);
  }

  const weekDays: TaskStreakDay[] = [];
  for (let i = 6; i >= 0; i--) {
    const dateStr = addDays(todayStr, -i);
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(y, (m || 1) - 1, d || 1);
    weekDays.push({
      dateStr,
      dayLabel: dt.toLocaleDateString('en-US', { weekday: 'narrow' }),
      formattedDate: dt.toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      }),
      cleared: isDayCleared(dateStr),
      dueCount: (dueByDay.get(dateStr) ?? []).length,
      completedCount: completedCountByDay.get(dateStr) ?? 0,
      isToday: i === 0,
    });
  }

  return {
    streak,
    todayCleared,
    todayDueTotal,
    todayDueDone,
    todayCompletedCount,
    weekDays,
  };
}
