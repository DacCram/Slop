import { addDays, toDateStr } from '../date';
import { formatDueLabel, getShiftsForDate, isTaskOverdue } from './recurrence';
import { calculateTaskStreak } from './streaks';
import { SPACE_META, type TaskSpace, type TodoTask, type WorkShift } from './types';

export interface WeeklyReviewSummary {
  weekStart: string;
  weekEnd: string;
  upcomingEnd: string;
  doneTasks: TodoTask[];
  overdueTasks: TodoTask[];
  upcomingTasks: TodoTask[];
  upcomingShifts: Array<{ date: string; title: string; startTime: string; endTime: string }>;
  doneBySpace: Record<TaskSpace, TodoTask[]>;
  upcomingBySpace: Record<TaskSpace, TodoTask[]>;
  totalFocusedMinutes: number;
  completionRatePct: number;
  streak: number;
}

export function buildWeeklyReview(
  tasks: TodoTask[],
  shifts: WorkShift[],
  now: Date = new Date(),
): WeeklyReviewSummary {
  const todayStr = toDateStr(now);
  const weekStart = addDays(todayStr, -6);
  const upcomingEnd = addDays(todayStr, 7);

  const live = tasks.filter((t) => !t.deletedAt);

  const doneTasks = live
    .filter((t) => t.done && t.completedDay && t.completedDay >= weekStart && t.completedDay <= todayStr)
    .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));

  const overdueTasks = live
    .filter((t) => isTaskOverdue(t, now))
    .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''));

  const upcomingTasks = live
    .filter((t) => !t.done && !isTaskOverdue(t, now) && t.dueDate && t.dueDate >= todayStr && t.dueDate <= upcomingEnd)
    .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''));

  const upcomingShifts: Array<{ date: string; title: string; startTime: string; endTime: string }> = [];
  for (let i = 0; i <= 7; i++) {
    const d = addDays(todayStr, i);
    for (const s of getShiftsForDate(shifts, d)) {
      upcomingShifts.push({
        date: d,
        title: s.title,
        startTime: s.startTime,
        endTime: s.endTime,
      });
    }
  }

  const doneBySpace: Record<TaskSpace, TodoTask[]> = { uni: [], work: [], personal: [] };
  for (const t of doneTasks) {
    const key = t.space || 'unlabeled';
    (doneBySpace[key] ??= []).push(t);
  }

  const upcomingBySpace: Record<TaskSpace, TodoTask[]> = { uni: [], work: [], personal: [] };
  for (const t of upcomingTasks) {
    const key = t.space || 'unlabeled';
    (upcomingBySpace[key] ??= []).push(t);
  }

  const totalFocusedMinutes = doneTasks.reduce((acc, t) => acc + (t.focusedMinutes ?? 0), 0);
  const denom = doneTasks.length + overdueTasks.length;
  const completionRatePct = denom > 0 ? Math.round((doneTasks.length / denom) * 100) : 100;
  const streak = calculateTaskStreak(live, todayStr).streak;

  return {
    weekStart,
    weekEnd: todayStr,
    upcomingEnd,
    doneTasks,
    overdueTasks,
    upcomingTasks,
    upcomingShifts,
    doneBySpace,
    upcomingBySpace,
    totalFocusedMinutes,
    completionRatePct,
    streak,
  };
}

export function toWeeklyReviewMarkdown(summary: WeeklyReviewSummary): string {
  const lines: string[] = [];
  lines.push(`# Weekly Roundup (${summary.weekStart} to ${summary.weekEnd})`);
  lines.push('');
  lines.push(
    `- Completed: **${summary.doneTasks.length}** · Overdue: **${summary.overdueTasks.length}** · Upcoming (7d): **${summary.upcomingTasks.length}** · Streak: **${summary.streak}d** · Focus: **${summary.totalFocusedMinutes}m**`,
  );
  lines.push('');

  lines.push('## Done This Week');
  if (summary.doneTasks.length === 0) {
    lines.push('- No completed tasks logged this week yet.');
  } else {
    (['uni', 'work', 'personal'] as TaskSpace[]).forEach((space) => {
      const items = summary.doneBySpace[space];
      if (items.length === 0) return;
      lines.push(`### ${SPACE_META[space]?.label ?? (space === 'unlabeled' ? 'Notes' : space)}`);
      for (const t of items) {
        lines.push(`- [x] ${t.title}${t.completedDay ? ` (${t.completedDay})` : ''}`);
      }
    });
  }
  lines.push('');

  lines.push('## Overdue & Needs Attention');
  if (summary.overdueTasks.length === 0) {
    lines.push('- All caught up! Zero overdue tasks.');
  } else {
    for (const t of summary.overdueTasks) {
      lines.push(
        `- [ ] [${SPACE_META[t.space]?.label ?? (t.space || 'Note')}] ${t.title} (due ${formatDueLabel(t.dueDate, t.dueTime, summary.weekEnd)})`,
      );
    }
  }
  lines.push('');

  lines.push('## Upcoming Next 7 Days');
  if (summary.upcomingTasks.length === 0) {
    lines.push('- No upcoming dated tasks in the next 7 days.');
  } else {
    for (const t of summary.upcomingTasks) {
      lines.push(
        `- [ ] [${SPACE_META[t.space]?.label ?? (t.space || 'Note')}] ${t.title} (${formatDueLabel(t.dueDate, t.dueTime, summary.weekEnd)})`,
      );
    }
  }

  if (summary.upcomingShifts.length > 0) {
    lines.push('');
    lines.push('## Scheduled Shifts');
    for (const s of summary.upcomingShifts) {
      lines.push(`- ${s.date}: ${s.title} (${s.startTime} - ${s.endTime})`);
    }
  }

  return lines.join('\n');
}
